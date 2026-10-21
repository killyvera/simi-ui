// simi-input.js: una operacion tactil sobre Simi a la vez (arrastre, pinch de escala, menu, etc.).

/** @typedef {'idle' | 'drag' | 'pinch'} AvatarInputMode */

export function createAvatarInput() {
  /** @type {AvatarInputMode} */
  let mode = 'idle';
  const locks = new Set();

  return {
    get mode() { return mode; },
    get busy() { return mode !== 'idle'; },
    get locks() { return [...locks]; },
    lock(key) { locks.add(key); },
    unlock(key) { locks.delete(key); },
    isLocked(key) { return locks.has(key); },
    canStart(kind) {
      if (locks.size > 0) return false;
      if (mode === 'idle') return true;
      return mode === kind;
    },
    begin(kind) {
      if (locks.size > 0 || (mode !== 'idle' && mode !== kind)) return false;
      mode = kind;
      return true;
    },
    end(kind) {
      if (mode === kind) mode = 'idle';
    },
    forceIdle() { mode = 'idle'; },
  };
}

/** Evita zoom del navegador, overscroll de historial y pinch accidental en el fondo. */
export function installPageTouchGuards({ isPinching = () => false } = {}) {
  const meta = document.querySelector('meta[name="viewport"]');
  if (meta && !/maximum-scale/i.test(meta.content)) {
    meta.content = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover';
  }
  document.documentElement.style.touchAction = 'manipulation';
  document.body.style.overscrollBehavior = 'none';

  addEventListener('wheel', (e) => {
    if (e.ctrlKey && !e.defaultPrevented) e.preventDefault();
  }, { passive: false, capture: false });
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    addEventListener(type, (e) => e.preventDefault());
  }
  addEventListener('touchmove', (e) => {
    if (isPinching()) e.preventDefault();
  }, { passive: false });
}
