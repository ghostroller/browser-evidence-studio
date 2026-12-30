import puppeteer, { type Browser, type Page, type Target } from 'puppeteer-core';
import type { ProtocolTransport } from './gate';

/** The sole version-pinned Puppeteer CDP target adapter. Never selects by URL. */
export function hasTargetIdentity(target: Target, targetId: string): boolean {
  return (target as Target & { _targetId?: string })._targetId === targetId;
}

export function directChild(target: Target, parent?: Target) {
  return (
    !!parent &&
    target.type() === 'page' &&
    target.opener() === parent &&
    target.browserContext() === parent.browserContext()
  );
}

export function consumePopup(target: Target, parent: Target | undefined, admitted: Set<string>) {
  const id = (target as Target & { _targetId?: string })._targetId;
  if (!id || !admitted.delete(id) || !parent || !directChild(target, parent)) return false;
  type RawTarget = Target & { _getTargetInfo(): { browserContextId?: string } };
  return (
    (target as RawTarget)._getTargetInfo().browserContextId ===
    (parent as RawTarget)._getTargetInfo().browserContextId
  );
}

export async function connectManagedPage(
  transport: ProtocolTransport,
  targetId: string,
  directPopups = false,
  admitted?: Set<string>,
): Promise<{ browser: Browser; page: Page }> {
  if (!targetId) throw new Error('An explicit registered CDP targetId is required');
  let parent: Target | undefined;
  const managed = new WeakSet<Target>();
  const browser = await puppeteer.connect({
    transport,
    defaultViewport: null,
    protocolTimeout: 30_000,
    // Chromium 152 exposes page targets below structural tab targets. Rejecting
    // the tab prevents Puppeteer from ever discovering its child page.
    // The owner trial opts in separately. Task workers need a one-use host admission.
    targetFilter: (target) => {
      if (
        String(target.type()) === 'tab' ||
        target.type() === 'browser' ||
        hasTargetIdentity(target, targetId)
      )
        return true;
      if (directPopups) return directChild(target, parent);
      const opener = target.opener();
      if (!admitted || !opener || !managed.has(opener) || !consumePopup(target, opener, admitted))
        return false;
      managed.add(target);
      return true;
    },
  });
  try {
    const target = await browser.waitForTarget(
      (candidate) => hasTargetIdentity(candidate, targetId),
      { timeout: 10_000 },
    );
    const page = await target.page();
    if (!page) throw new Error('Registered target is not a Puppeteer page');
    // Recheck using the documented CDP identity, independently of URL/title.
    const session = await page.createCDPSession();
    try {
      const { targetInfo } = await session.send('Target.getTargetInfo');
      if (targetInfo.targetId !== targetId)
        throw new Error('Managed page target identity mismatch');
    } finally {
      await session.detach();
    }
    if (directPopups || admitted) parent = target;
    managed.add(target);
    return { browser, page };
  } catch (error) {
    await browser.disconnect();
    throw error;
  }
}
