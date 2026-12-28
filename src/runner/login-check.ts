import type { LoginBinding } from '@/shared/login-binding';

const recovery = '请本人在绑定环境的官方页面重新登录或完成验证，再从业务入口新开页面重跑。';
const notices = {
  origin: '页面来源不符或登录已跳转。' + recovery,
  missing: '无法确认账号，绑定脚本须导出 checkLogin(page)',
  timeout: '登录核对超时。' + recovery,
  unknown: '登录状态未知，已停止',
  expired: '登录已过期。' + recovery,
  verification: '需要人工验证。' + recovery,
  identity: '账号身份不明，已停止',
  mismatch: '账号不符，已停止。' + recovery,
};
export function loginNotice(error?: string) {
  return Object.values(notices).find((message) => error === 'Error: ' + message);
}
export async function checkTaskLogin(
  binding: LoginBinding | undefined,
  page: { url(): string },
  check: unknown,
  previous?: string,
) {
  if (!binding) return;
  const origin = new URL(binding.entry).origin;
  function verifyOrigin() {
    if (new URL(page.url()).origin !== origin) throw Error(notices.origin);
  }
  verifyOrigin();
  if (typeof check !== 'function') throw Error(notices.missing);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let result: unknown;
  try {
    result = await Promise.race([
      check(page),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error(notices.timeout)), 15000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
  verifyOrigin();
  if (!result || typeof result !== 'object' || !('status' in result)) throw Error(notices.unknown);
  if (result.status === 'expired' || result.status === 'verification')
    throw Error(notices[result.status]);
  if (
    result.status !== 'verified' ||
    !('account' in result) ||
    typeof result.account !== 'string' ||
    !result.account.trim()
  )
    throw Error(notices.identity);
  if (
    (binding.account && result.account !== binding.account) ||
    (previous && previous !== result.account)
  )
    throw Error(notices.mismatch);
  return result.account;
}
