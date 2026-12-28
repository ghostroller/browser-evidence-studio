import { act } from '@testing-library/react';

type Completion = { type: string; value: unknown };
/** Wait for this action's actual requests and subsequent readbacks. Queries
 * retain their normal deadline; unrelated earlier deferred calls stay pending. */
export async function completeClientAction(
  results: () => readonly Completion[],
  action: () => void | Promise<void>,
) {
  let completed = results().length;
  await act(async () => {
    await action();
  });
  while (completed < results().length) {
    const batch = results().slice(completed);
    completed += batch.length;
    await act(async () => {
      await Promise.all(
        batch.map((result) => {
          if (result.type !== 'return')
            throw new Error('Client request did not return a completion promise');
          return result.value;
        }),
      );
    });
  }
}
