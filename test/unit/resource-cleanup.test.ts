import { expect, test, vi } from 'vitest';
import { withResourceCleanup } from '../../scripts/resource-cleanup';

test('a failed browser close still closes the server and preserves the primary failure', async () => {
  const primary = new Error('HMR assertion failed');
  const browserFailure = new Error('Chromium close failed');
  const closed: string[] = [];
  let caught: unknown;
  try {
    await withResourceCleanup(async () => {
      throw primary;
    }, [
      () => {
        closed.push('browser');
        throw browserFailure;
      },
      () => {
        closed.push('server');
      },
    ]);
  } catch (error) {
    caught = error;
  }
  expect(closed).toEqual(['browser', 'server']);
  expect(caught).toBeInstanceOf(AggregateError);
  expect((caught as AggregateError).cause).toBe(primary);
  expect((caught as AggregateError).errors).toEqual([primary, browserFailure]);
});
test('successful assertions do not report success if cleanup fails', async () => {
  const cleanup = new Error('Vite close failed');
  await expect(
    withResourceCleanup(
      async () => 'pass',
      [
        () => {
          throw cleanup;
        },
      ],
    ),
  ).rejects.toBe(cleanup);
});
test('successful operation returns only after all resources finish', async () => {
  const close = vi.fn(async () => {});
  await expect(withResourceCleanup(async () => 7, [close, close])).resolves.toBe(7);
  expect(close).toHaveBeenCalledTimes(2);
});
test('even an undefined rejection remains a failed operation', async () => {
  const close = vi.fn();
  await expect(
    withResourceCleanup(async () => {
      throw undefined;
    }, [close]),
  ).rejects.toBeUndefined();
  expect(close).toHaveBeenCalledOnce();
});
