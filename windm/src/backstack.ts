// Android Back, one step at a time inside a screen (owner, 2026-12-27: Back in Settings closed all of Settings).
// A screen with steps of its own (Settings: search, a sub-page, the page before) registers a handler; App's Back
// asks the newest first, before it closes the screen.

const handlers: (() => boolean)[] = [];

/** Adds a Back handler (true = it went one step back); returns the function that removes it. */
export function onBack(fn: () => boolean): () => void {
  handlers.push(fn);
  return () => {
    const i = handlers.lastIndexOf(fn);
    if (i >= 0) handlers.splice(i, 1);
  };
}

/** One step back in the newest screen that has one; false when none did. */
export function runBack(): boolean {
  for (let i = handlers.length - 1; i >= 0; i--) if (handlers[i]()) return true;
  return false;
}
