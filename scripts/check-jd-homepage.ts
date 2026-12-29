import type { Frame } from 'puppeteer-core';

// This is an observation, not a task's checkLogin(page) identity assertion.
// The caller owns the already selected page. This module never opens or activates a tab.
type Signal =
  | 'account-and-logout'
  | 'background-account-and-logout'
  | 'sign-in'
  | 'challenge'
  | 'outside-homepage'
  | 'inconclusive';

export type JdHomepageStatus =
  | { status: 'verified'; reason: 'account-and-logout' | 'background-account-and-logout' }
  | { status: 'expired'; reason: 'sign-in' }
  | { status: 'verification'; reason: 'challenge' }
  | {
      status: 'unknown';
      reason: 'outside-homepage' | 'inconclusive' | 'unstable' | 'page-changed' | 'read-failed';
    };

// Self-contained for page.evaluate(). Never return DOM text, links or identifiers.
export function sampleJdHomepage(): Signal {
  if (
    window !== window.top ||
    location.origin !== 'https://www.jd.com' ||
    location.pathname !== '/'
  ) {
    return 'outside-homepage';
  }
  if (document.readyState === 'loading') return 'inconclusive';
  const background = innerWidth === 0 || innerHeight === 0;

  function visible(element: Element, rect: DOMRect): boolean {
    if (rect.width <= 1 || rect.height <= 1 || rect.right <= 0 || rect.bottom <= 0) return false;
    if (
      element.closest('[hidden],[aria-hidden="true"],[inert]') ||
      !element.checkVisibility({
        opacityProperty: true,
        visibilityProperty: true,
        contentVisibilityAuto: true,
      })
    )
      return false;
    // An inactive BES WebContentsView can have layout boxes but no hit-testable viewport.
    if (background) {
      // With no viewport, explicitly reject text clipped by collapsed containers.
      for (
        let box: Element | null = element;
        box && box !== document.body;
        box = box.parentElement
      ) {
        const style = getComputedStyle(box);
        const bounds = box.getBoundingClientRect();
        if (
          style.overflowX !== 'visible' &&
          Math.min(bounds.right, rect.right) - Math.max(bounds.left, rect.left) <= 1
        )
          return false;
        if (
          style.overflowY !== 'visible' &&
          Math.min(bounds.bottom, rect.bottom) - Math.max(bounds.top, rect.top) <= 1
        )
          return false;
      }
      return true;
    }
    if (rect.left >= innerWidth || rect.top >= innerHeight) return false;
    const x = (Math.max(0, rect.left) + Math.min(innerWidth, rect.right)) / 2;
    const y = (Math.max(0, rect.top) + Math.min(innerHeight, rect.bottom)) / 2;
    return element.contains(document.elementFromPoint(x, y));
  }

  // A visible wrapper can contain hidden login prompts. Inspect rendered text runs only.
  function textOf(element: Element): string {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let text = '';
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const value = node.nodeValue?.replace(/\s+/g, '');
      if (!value || !node.parentElement) continue;
      range.selectNodeContents(node);
      if ([...range.getClientRects()].some((rect) => visible(node.parentElement!, rect)))
        text += value;
    }
    return text;
  }

  const challenge = /(?:安全|访问|滑块|身份)验证|请(?:先)?完成验证|请(?:按住|拖动)滑块/;
  const prompts = document.querySelectorAll(
    'dialog,[role="dialog"],h1,h2,.JDJRV-wrap,[id*="captcha" i],[class*="captcha" i],[id*="verify" i],[class*="verify" i],iframe[title]',
  );
  for (const prompt of prompts) {
    if (
      prompt instanceof HTMLIFrameElement
        ? challenge.test(prompt.title) && visible(prompt, prompt.getBoundingClientRect())
        : challenge.test(textOf(prompt))
    ) {
      return background ? 'inconclusive' : 'challenge';
    }
  }

  const login = /^(?:您好|你好)?[，,！!]?请?(?:立即)?登录(?:[\/|或]注册)?$/;
  const names = [...document.querySelectorAll('li.shortcut_btn a.nickname')].map(textOf);
  const account = names.some(
    (name) => name && !login.test(name) && !/^(?:你好|您好|加载中|[-.…]+)[！!，,.…]*$/.test(name),
  );
  const logout = [...document.querySelectorAll('p.login_area a.user_logout')].some((node) =>
    /^(退出|退出登录)$/.test(textOf(node)),
  );
  const signIn = [
    ...document.querySelectorAll('li.shortcut_btn a,p.login_area a,#ttbar-login a,#loginbar a'),
  ].some((node) => login.test(textOf(node)));
  if (account && logout && !signIn)
    return background ? 'background-account-and-logout' : 'account-and-logout';
  if (!background && document.readyState === 'complete' && signIn && !account && !logout)
    return 'sign-in';
  return 'inconclusive';
}

type NavigationListener = (frame: Frame) => void;
interface HomepagePage {
  url(): string;
  evaluate(read: typeof sampleJdHomepage): Promise<unknown>;
  on(event: 'framenavigated', listener: NavigationListener): unknown;
  off(event: 'framenavigated', listener: NavigationListener): unknown;
}

/** Call with an already identified Puppeteer Page. Nothing is persisted. */
export async function checkJdHomepage(page: HomepagePage): Promise<JdHomepageStatus> {
  let changed = false;
  const navigated = (frame: Frame) => {
    if (!frame.parentFrame()) changed = true;
  };
  page.on('framenavigated', navigated);
  try {
    const original = page.url();
    const url = new URL(original);
    if (url.origin !== 'https://www.jd.com' || url.pathname !== '/' || url.username || url.password)
      return { status: 'unknown', reason: 'outside-homepage' };
    // Observe the full four seconds, including the initial signed-out placeholder.
    // Require the final five consecutive samples (two seconds) to agree.
    let last: unknown;
    let streak = 0;
    for (let i = 0; i < 9; i++) {
      if (i) await new Promise((resolve) => setTimeout(resolve, 500));
      if (changed || page.url() !== original) return { status: 'unknown', reason: 'page-changed' };
      const current = await page.evaluate(sampleJdHomepage);
      if (changed || page.url() !== original) return { status: 'unknown', reason: 'page-changed' };
      streak = last === current ? streak + 1 : 1;
      last = current;
    }
    if (streak < 5) return { status: 'unknown', reason: 'unstable' };
    switch (last) {
      case 'account-and-logout':
      case 'background-account-and-logout':
        return { status: 'verified', reason: last };
      case 'sign-in':
        return { status: 'expired', reason: last };
      case 'challenge':
        return { status: 'verification', reason: last };
      default:
        return { status: 'unknown', reason: 'inconclusive' };
    }
  } catch {
    return { status: 'unknown', reason: 'read-failed' };
  } finally {
    page.off('framenavigated', navigated);
  }
}
