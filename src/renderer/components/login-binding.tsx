import React, { useState } from 'react';
import type { Profile, Project } from '@/main/services/workspace-management';
import type { LoginChoice } from '@/shared/login-binding';
import { Input } from './ui/input';
import { Button } from './ui/button';

export function LoginPanel({
  project,
  profile,
  profiles,
  disabled,
  save,
}: {
  project: Project;
  profile?: Profile;
  profiles: Profile[];
  disabled: boolean;
  save(choice: LoginChoice | null): void;
}) {
  const binding = project.loginBinding;
  const bound = profiles.find((p) => p.id === binding?.profileId);
  const same = profile && profile.id === binding?.profileId;
  const [entry, setEntry] = useState(same ? (binding?.entry ?? '') : '');
  const [account, setAccount] = useState(same ? (binding?.account ?? '') : '');
  return (
    <details open={!!binding}>
      <summary>脚本登录绑定 · {binding ? (bound?.name ?? '环境不可用') : '未绑定'}</summary>
      <div className="form-stack">
        {binding && (
          <p className="hint">
            已保存 · {binding.entry} · 本人指定账号{' '}
            {binding.account ?? '未指定，仅核对本次身份连续性'}
          </p>
        )}
        {binding &&
          (binding.directory !== project.scriptDirectory ||
            binding.configRevision !== (bound?.configRevision ?? 0)) && (
            <p role="alert">配置已变更，请核对后重新绑定。</p>
          )}
        <p>
          当前选择 · {profile?.name ?? '无'} · 环境标记
          {profile?.loginStatus === 'verified'
            ? '上次可见'
            : profile?.loginStatus === 'expired'
              ? '上次未通过'
              : '未验证'}{' '}
          {profile?.checkedAt} {profile?.checkOrigin}
        </p>
        <p className="hint">
          环境标记无法证明账号。绑定后脚本须导出
          checkLogin(page)，从新页核对身份。过期或需要验证时，请本人在此环境登录后从入口重跑。
        </p>
        <label>
          业务入口
          <Input
            value={entry}
            placeholder="https://example.com/orders"
            onChange={(e) => setEntry(e.target.value)}
          />
        </label>
        <label>
          账号提示（可选，稳定标识，勿填密码或令牌）
          <Input
            autoComplete="off"
            maxLength={128}
            value={account}
            onChange={(e) => setAccount(e.target.value)}
          />
        </label>
        <Button
          disabled={disabled || !profile || !entry.trim()}
          onClick={() =>
            profile &&
            save({
              profileId: profile.id,
              entry: entry.trim(),
              ...(account.trim() ? { account: account.trim() } : {}),
            })
          }
        >
          绑定所选环境
        </Button>
        {binding && (
          <Button disabled={disabled} onClick={() => save(null)}>
            解除绑定并取消运行时登录核对
          </Button>
        )}
      </div>
    </details>
  );
}
