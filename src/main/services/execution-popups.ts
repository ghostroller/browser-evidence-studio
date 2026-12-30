import type { ProtocolCommand } from '../../runner/gate';
import type { TaskAuthorization } from './task-authorization';

type Root = { pageId: string; targetId: string };
type Admission = {
  opener: string;
  current: () => boolean;
  location: () => string | undefined;
  attached: boolean;
  registered?: { pageId: string; live: () => boolean };
  initialized: boolean;
  authorization?: { ready: Promise<void>; finish: () => void };
};

export function permittedDestination(url: unknown, origins: readonly string[]) {
  if (typeof url !== 'string') return false;
  const parsed = URL.parse(url);
  return (
    !!parsed &&
    (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
    !parsed.username &&
    !parsed.password &&
    origins.includes(parsed.origin)
  );
}

/** Exists for one Electron execution only. A matching opener, URL or tab title alone
 * cannot establish that a target was created by this execution. */
export class ExecutionPopups {
  private readonly children = new Map<string, Admission>();
  private readonly registrations = new Set<Promise<void>>();

  constructor(
    private readonly root: Root,
    private readonly live: (returning?: boolean) => TaskAuthorization | undefined,
  ) {}

  private grant() {
    const grant = this.live();
    return grant?.status === 'active' &&
      grant.capabilities.includes('execute') &&
      grant.capabilities.includes('page-create') &&
      grant.pages.some((p) => p.pageId === this.root.pageId && p.targetId === this.root.targetId)
      ? grant
      : undefined;
  }

  canOpen(opener: string, url: string) {
    const grant = this.grant();
    if (!grant || !permittedDestination(url, grant.origins)) return false;
    if (opener !== this.root.targetId) {
      const parent = this.children.get(opener);
      if (
        !parent?.registered ||
        !parent.attached ||
        !parent.registered.live() ||
        !grant.pages.some(
          (page) => page.pageId === parent.registered?.pageId && page.targetId === opener,
        ) ||
        !permittedDestination(parent.location(), grant.origins)
      )
        return false;
    }
    // Include tabs currently between Electron creation and task registration.
    const pending = [...this.children.values()].filter((c) => !c.registered).length;
    return grant.pages.length + pending < 32;
  }

  register(
    opener: string,
    url: string,
    id: string,
    current: () => boolean,
    location: () => string | undefined,
  ) {
    if (
      !id ||
      id === this.root.targetId ||
      this.children.has(id) ||
      !this.canOpen(opener, url) ||
      !current()
    )
      return false;
    let finish!: () => void;
    const ready = new Promise<void>((resolve) => {
      finish = resolve;
    });
    this.children.set(id, {
      authorization: { ready, finish },
      opener,
      current,
      location,
      attached: false,
      initialized: false,
    });
    return true;
  }

  track(registration: Promise<void>) {
    this.registrations.add(registration);
    const remove = () => {
      this.registrations.delete(registration);
    };
    void registration.then(remove, remove);
  }

  /** The worker may return as soon as Puppeteer emits popup, before capture
   * has finished. Once finalizing, no more windows can enter this scope. */
  async finishRegistrations() {
    await Promise.allSettled([...this.registrations]);
  }

  // The creation lease protects registration and initial CDP admission. Once both
  // have completed, closing a selected sibling advances the lease without changing
  // the remaining page's identity. Recheck that page and the live grant on every open.
  committed(id: string, pageId: string, live: () => boolean) {
    const child = this.children.get(id);
    if (!child || child.registered || !child.current()) return false;
    child.registered = { pageId, live };
    return true;
  }

  // CDP may attach while capture is still starting. Do not expose a usable page
  // until the exact target has also joined the execution grant.
  popupBarrier(id: string) {
    const child = this.children.get(id);
    if (!child) return;
    return {
      get ready() {
        return child.authorization?.ready;
      },
      valid: () => {
        const parent = child.registered;
        return (
          this.children.get(id) === child &&
          !child.authorization &&
          child.attached &&
          !!parent &&
          parent.live() &&
          !!this.grant()?.pages.some((p) => p.targetId === id && p.pageId === parent.pageId)
        );
      },
    };
  }

  authorized(id: string) {
    const child = this.children.get(id);
    if (!child?.authorization || !child.registered) throw Error('Missing popup registration');
    child.authorization.finish();
    child.authorization = undefined;
  }

  forget(id: string) {
    this.children.get(id)?.authorization?.finish();
    this.children.delete(id);
  }

  /** Chromium can attach before the first navigation. Only Electron's receipt
   * for the exact target permits an empty initial URL during that transition. */
  admit(info: unknown) {
    if (
      !info ||
      typeof info !== 'object' ||
      !('type' in info) ||
      info.type !== 'page' ||
      !('targetId' in info) ||
      typeof info.targetId !== 'string' ||
      !('openerId' in info) ||
      !('url' in info)
    )
      return;
    const child = this.children.get(info.targetId);
    if (!child || child.attached || child.opener !== info.openerId) return;
    const grant = this.grant();
    if (
      !grant ||
      !child.current() ||
      (info.url !== '' &&
        info.url !== 'about:blank' &&
        !permittedDestination(info.url, grant.origins))
    ) {
      this.forget(info.targetId);
      return;
    }
    child.attached = true;
    return info.targetId;
  }

  checkScope(returning = false) {
    const grant = this.live(returning);
    if (
      grant?.status !== 'active' ||
      !grant.capabilities.includes('execute') ||
      !grant.pages.some((p) => p.pageId === this.root.pageId && p.targetId === this.root.targetId)
    )
      throw Error('Execution target or controller is no longer authorized');
    for (const child of this.children.values()) {
      if (!child.attached) continue;
      const url = child.location();
      if (!returning && !child.initialized && (url === '' || url === 'about:blank')) continue;
      if (!grant.capabilities.includes('page-create') || !permittedDestination(url, grant.origins))
        throw Error('Execution popup left its authorized origin');
      child.initialized = true;
    }
    return grant;
  }

  guard(command: Readonly<ProtocolCommand>) {
    const grant = this.checkScope();
    const { method, params } = command;
    // Electron's session navigation policy also covers links and redirects.
    if (
      method === 'Page.navigate' ||
      method === 'Target.createTarget' ||
      method === 'Target.attachToTarget' ||
      method === 'Target.closeTarget' ||
      method === 'Target.activateTarget'
    ) {
      if (
        method === 'Target.createTarget' ||
        (method === 'Page.navigate' && !permittedDestination(params?.url, grant.origins)) ||
        (method.startsWith('Target.') &&
          params?.targetId !== this.root.targetId &&
          !(
            typeof params?.targetId === 'string' &&
            this.children.get(params.targetId)?.attached &&
            this.grant()
          ))
      )
        throw Error('Browser command is outside the active execution scope');
    }
  }
}
