/** Attempt every owned cleanup in order, preserving the operation failure first. */
export async function withResourceCleanup<T>(
  action: () => Promise<T>,
  stops: ReadonlyArray<() => unknown | Promise<unknown>>,
): Promise<T> {
  const errors: unknown[] = [];
  let result!: T;
  try {
    result = await action();
  } catch (error) {
    errors.push(error);
  }
  for (const stop of stops) {
    try {
      await stop();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1)
    throw new AggregateError(errors, 'Operation and owned resource cleanup failed', {
      cause: errors[0],
    });
  return result;
}
