import { ensure } from './errors';
import type { Profile, Project } from '@/main/services/workspace-management';

export interface LoginChoice {
  profileId: string;
  entry: string;
  account?: string;
}
export interface LoginBinding extends LoginChoice {
  directory: string;
  configRevision: number;
}

export function bindLogin(project: Project, profiles: Profile[], choice: unknown): LoginBinding {
  ensure(project.scriptDirectory, '请先登记脚本目录');
  ensure(
    choice &&
      typeof choice === 'object' &&
      'profileId' in choice &&
      'entry' in choice &&
      typeof choice.entry === 'string',
    '登录绑定无效',
  );
  const profile = profiles.find((p) => p.id === choice.profileId && p.projectId === project.id);
  ensure(profile && profile.lifecycle !== 'disabled', '绑定环境不可用，请重新选择', 409);
  const entry = new URL(choice.entry);
  ensure(
    ['http:', 'https:'].includes(entry.protocol) &&
      !entry.username &&
      !entry.password &&
      !entry.search &&
      !entry.hash,
    '请填写不含凭据、查询参数和片段的业务入口',
  );
  ensure(
    !profile.expectedOrigin || profile.expectedOrigin === entry.origin,
    '业务入口与环境预期来源不符',
    409,
  );
  const account = 'account' in choice ? choice.account : undefined;
  ensure(
    account === undefined ||
      (typeof account === 'string' && account.trim().length > 0 && account.length <= 128),
    '账号提示无效',
  );
  return {
    profileId: profile.id,
    entry: entry.href,
    directory: project.scriptDirectory,
    configRevision: profile.configRevision ?? 0,
    ...(account ? { account: account.trim() } : {}),
  };
}

export function loginForRun(
  project: Project,
  profiles: Profile[],
  profileId: string,
  directory: string,
  mode: string,
  startUrl?: string,
) {
  const delivery = project.delivery;
  if (delivery) {
    const profile = profiles.find((p) => p.projectId === project.id && p.id === profileId);
    ensure(
      profile &&
        profile.lifecycle !== 'disabled' &&
        delivery.profileId === profileId &&
        (profile.configRevision ?? 0) === delivery.configRevision &&
        directory === project.scriptDirectory,
      '交付脚本的环境不符或配置已变化，请核对环境或重新绑定',
      409,
    );
  }
  const binding = project.loginBinding;
  if (binding === undefined) return;
  const current = bindLogin(project, profiles, binding);
  ensure(
    binding.directory === directory &&
      current.directory === directory &&
      current.configRevision === binding.configRevision,
    '脚本目录或环境配置已变更，请重新绑定',
    409,
  );
  ensure(current.profileId === profileId, '登录环境与脚本绑定不符，请切换环境', 409);
  ensure(
    mode === 'from-start-validation' && (!startUrl || new URL(startUrl).href === current.entry),
    '绑定任务只能从指定业务入口新开页面运行',
    409,
  );
  return current;
}
