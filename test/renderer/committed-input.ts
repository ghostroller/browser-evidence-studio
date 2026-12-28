/** Dispatch the first input from a layout effect inside the caller's awaited
 * render act. RTL fireEvent would create another synchronous act during React's
 * commit flush; it cannot be awaited from a layout effect. */
export function changeInputDuringCommit(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  if (!setter) throw new Error('The input has no native value setter');
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
