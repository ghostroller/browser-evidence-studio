/** @vitest-environment jsdom */
import { expect, test, vi } from 'vitest';
import { createReactSynchronizationGuard } from './react-synchronization-guard';

test.each([
  'You called act(async () => ...) without await.',
  'A component suspended inside an `act` scope, but the `act` call was not awaited.',
  'An update to %s inside a test was not wrapped in act(...).',
  'The current testing environment is not configured to support act(...)',
  'You seem to have overlapping act() calls, this is not supported.',
])(
  'React synchronization diagnostics fail the guard and retain their emitting stack: %s',
  (message) => {
    const error = vi.fn(),
      warn = vi.fn();
    const guard = createReactSynchronizationGuard(error, warn);
    guard.error(message, 'ExampleComponent');
    expect(error).toHaveBeenCalledWith(message, 'ExampleComponent');
    expect(() => guard.assertClean()).toThrow('React synchronization warning emitted here');
    expect(() => guard.assertClean()).not.toThrow();
  },
);

test('ordinary failure diagnostics and unrelated warnings are forwarded without being rejected', () => {
  const error = vi.fn(),
    warn = vi.fn();
  const guard = createReactSynchronizationGuard(error, warn);
  guard.error('Synthetic read failure', new Error('connection offline'));
  guard.error('Transaction promise was not awaited');
  guard.warn('Synthetic unsupported capability');
  expect(error).toHaveBeenCalledTimes(2);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(() => guard.assertClean()).not.toThrow();
});
