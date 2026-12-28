type ConsoleReporter = (...arguments_: unknown[]) => void;
type SynchronizationWarning = { message: string; stack: string };
const reactSynchronizationWarnings = [
  /^You called act\([\s\S]*without await/,
  /^A component suspended inside an `act` scope, but the `act` call was not awaited/,
  /^An update to [\s\S]* inside a test was not wrapped in act\(/,
  /^The current testing environment is not configured to support act\(/,
  /^You seem to have overlapping act\(\) calls/,
];

/** Ordinary application diagnostics keep flowing to the original console. */
export function createReactSynchronizationGuard(error: ConsoleReporter, warn: ConsoleReporter) {
  const warnings: SynchronizationWarning[] = [];
  const monitor =
    (forward: ConsoleReporter): ConsoleReporter =>
    (...arguments_) => {
      const message = arguments_.map(String).join(' ');
      if (reactSynchronizationWarnings.some((pattern) => pattern.test(message))) {
        warnings.push({
          message,
          stack: new Error('React synchronization warning emitted here').stack ?? '',
        });
      }
      forward(...arguments_);
    };
  return {
    error: monitor(error),
    warn: monitor(warn),
    assertClean() {
      const unexpected = warnings.splice(0);
      if (unexpected.length)
        throw new Error(
          'Unexpected React test synchronization warning(s):\n' +
            unexpected.map((item) => item.message + '\n' + item.stack).join('\n\n'),
        );
    },
  };
}
