/**
 * Keeps an open app on the newest version.
 *
 * A browser only looks for a new version of an installed web app when the page is loaded. A tab left open
 * for days, or a phone app that is put away and brought back, is never loaded again, so it would go on
 * running old code. This asks for the new version itself: when the app comes back into view, when the
 * window gets the focus, and every so often while it stays open. When a new version has arrived, the page
 * reloads on its own, but never in the middle of something: not while a field is being typed in, a draft
 * is sitting in a box, a dialog is open, or a change is still being saved.
 */

/** What this copy of the app was built from, shown in Settings. */
export const VERSION: string = __APP_VERSION__;

/** How often an app that stays open asks whether a newer version is out. */
const ASK_EVERY = 15 * 60 * 1000;
/** Coming back into view and getting the focus often happen together. One question is enough. */
const NOT_AGAIN_WITHIN = 60 * 1000;

let saving: () => boolean = () => false;
let registered: ServiceWorkerRegistration | undefined;

/** Lets the part of the app that saves say when a reload would cut it off. Returns how to take that back. */
export function holdUpdatesWhile(isSaving: () => boolean): () => void {
  saving = isSaving;
  return () => {
    if (saving === isSaving) saving = () => false;
  };
}

/** Whether a reload right now would lose something the person is in the middle of. */
function inTheMiddle(): boolean {
  if (saving() || document.querySelector('dialog[open]')) return true;
  const focus = document.activeElement;
  if (
    focus instanceof HTMLElement &&
    focus.matches('textarea, select, [contenteditable], input:not([type="checkbox"])')
  )
    return true;
  // Words typed into a box and not yet kept: a comment, a new task, an answer in the setup guide.
  const boxes = document.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>(
    'textarea:not(.title-input), input[placeholder]',
  );
  return [...boxes].some((box) => box.value.trim() !== '');
}

/** Asks now whether a newer version is out. Answers true if one was found and is being fetched. */
export async function askForUpdate(): Promise<boolean> {
  if (!registered) return false;
  await registered.update();
  return Boolean(registered.installing || registered.waiting);
}

export function keepFresh(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const workers = navigator.serviceWorker;
  // The very first visit also ends with a worker taking charge. That is not an update.
  let inCharge = Boolean(workers.controller);
  let arrived = false;
  const reloadWhenFree = () => {
    if (arrived && !inTheMiddle()) window.location.reload();
  };
  workers.addEventListener('controllerchange', () => {
    if (inCharge) {
      arrived = true;
      reloadWhenFree();
    }
    inCharge = true;
  });
  document.addEventListener('visibilitychange', reloadWhenFree);
  document.addEventListener('focusout', () => setTimeout(reloadWhenFree, 500));
  setInterval(reloadWhenFree, 20 * 1000);

  workers
    .register(new URL('sw.js', document.baseURI))
    .then((registration) => {
      registered = registration;
      let asked = 0;
      const ask = () => {
        if (!navigator.onLine || Date.now() - asked < NOT_AGAIN_WITHIN) return;
        asked = Date.now();
        registration.update().catch(() => undefined);
      };
      setInterval(ask, ASK_EVERY);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') ask();
      });
      window.addEventListener('focus', ask);
      window.addEventListener('online', ask);
    })
    .catch(() => undefined);
}
