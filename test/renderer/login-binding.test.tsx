/** @vitest-environment jsdom */
import React from 'react';
import { expect, test, vi } from 'vitest';
import { cleanup, render, fireEvent, screen } from '@testing-library/react';
import { LoginPanel } from '@/renderer/components/login-binding';
test('switch does not carry the old hint into a new binding', () => {
  const profiles = ['one', 'two'].map((id) => ({
    id,
    name: id,
    projectId: 'p',
    loginStatus: 'verified' as const,
  }));
  const project = {
    id: 'p',
    name: 'p',
    objective: '',
    createdAt: '',
    scriptDirectory: 'task',
    loginBinding: {
      directory: 'task',
      entry: 'https://example.test/orders',
      account: 'A',
      profileId: 'one',
      configRevision: 0,
    },
  };
  const save = vi.fn();
  render(
    <LoginPanel
      project={project}
      profiles={profiles}
      profile={profiles[1]}
      disabled={false}
      save={save}
    />,
  );
  expect(screen.getByText(/本人指定账号 A/)).toBeTruthy();
  expect((screen.getByLabelText(/账号提示/) as HTMLInputElement).value).toBe('');
  fireEvent.change(screen.getByLabelText('业务入口'), {
    target: { value: 'https://example.test/orders' },
  });
  fireEvent.change(screen.getByLabelText(/账号提示/), { target: { value: 'B' } });
  fireEvent.click(screen.getByText('绑定所选环境'));
  expect(save).toHaveBeenCalledWith({
    profileId: 'two',
    entry: 'https://example.test/orders',
    account: 'B',
  });
  fireEvent.click(screen.getByText(/解除绑定/));
  expect(save).toHaveBeenLastCalledWith(null);
  cleanup();
});
