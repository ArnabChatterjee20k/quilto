/**
 * Setting up all controls and then the app in one go would stop the page for longer than 50 ms. So the modules next to
 * this one each set up one kind of control and wait for the next task. That only divides the work while all of it is in
 * one file, as in the built app. Elsewhere the page does the same, only in one go.
 */
export const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve));
