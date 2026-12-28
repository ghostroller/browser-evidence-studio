import { afterAll, afterEach, beforeAll } from 'vitest';
import { createReactSynchronizationGuard } from './react-synchronization-guard';

const originalError = console.error,
  originalWarn = console.warn;
const guard = createReactSynchronizationGuard(
  (...arguments_) => originalError.apply(console, arguments_),
  (...arguments_) => originalWarn.apply(console, arguments_),
);
const renderer = typeof document !== 'undefined';
beforeAll(() => {
  if (renderer) {
    console.error = guard.error;
    console.warn = guard.warn;
  }
});
afterEach(() => {
  if (renderer) guard.assertClean();
});
afterAll(() => {
  if (renderer) {
    console.error = originalError;
    console.warn = originalWarn;
  }
});
