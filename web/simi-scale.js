// simi-scale.js: escala global del avatar (cara + casco y futuras personalizaciones). Base = 1.
// Gestos: pinch tactil (2 punteros), trackpad (Ctrl+rueda). Tope: 0.75 .. 1.25.

export const AVATAR_SCALE_MIN = 0.75;
export const AVATAR_SCALE_MAX = 1.25;
const KEY = 'simi-avatar-scale';

export function clampAvatarScale(v) {
  return Math.min(AVATAR_SCALE_MAX, Math.max(AVATAR_SCALE_MIN, v));
}

export function getAvatarScale() {
  try {
    const v = parseFloat(localStorage.getItem(KEY));
    if (Number.isFinite(v)) return clampAvatarScale(v);
  } catch (e) { /* sin almacenamiento */ }
  return 1;
}

export function setAvatarScale(v, { persist = true } = {}) {
  const s = clampAvatarScale(v);
  if (persist) {
    try { localStorage.setItem(KEY, String(Math.round(s * 1000) / 1000)); } catch (e) { /* lleno */ }
  }
  document.dispatchEvent(new CustomEvent('simi-avatar-scale', { detail: s }));
  return s;
}

const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Pinch tactil + Ctrl+rueda (trackpad). `nearSimi` puede ser mas tolerante que el raycast estricto.
 */
export function bindAvatarPinch({
  ready, overSimi, nearSimi = overSimi, onPinchStart, onPinchEnd, onScaleLive, input = null,
} = {}) {
  const pts = new Map();
  let pinch = null;
  let live = getAvatarScale();
  let wheelEnd = 0;

  const canPinch = () => !input || input.canStart('pinch');

  const pinchOk = () => {
    if (pts.size < 2 || !ready() || !canPinch()) return false;
    const arr = [...pts.values()];
    const cx = (arr[0].x + arr[1].x) / 2, cy = (arr[0].y + arr[1].y) / 2;
    return nearSimi({ clientX: cx, clientY: cy, x: cx, y: cy });
  };

  const applyLive = (v) => {
    live = clampAvatarScale(v);
    document.dispatchEvent(new CustomEvent('simi-avatar-scale', { detail: live }));
    onScaleLive?.(live);
  };

  const startPinch = () => {
    const arr = [...pts.values()];
    if (input && !input.begin('pinch')) return false;
    live = getAvatarScale();
    pinch = { d0: Math.max(28, dist2(arr[0], arr[1])), s0: live };
    onPinchStart?.();
    document.dispatchEvent(new CustomEvent('simi-pinch-start'));
    return true;
  };

  const endPinch = () => {
    if (!pinch) return;
    setAvatarScale(live);
    pinch = null;
    input?.end('pinch');
    onPinchEnd?.();
    document.dispatchEvent(new CustomEvent('simi-pinch-end'));
  };

  const onDown = (e) => {
    if (e.pointerType === 'mouse' && e.button > 0) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2 && pinchOk()) startPinch();
  };

  const onMove = (e) => {
    const p = pts.get(e.pointerId);
    if (p) { p.x = e.clientX; p.y = e.clientY; }
    if (!pinch || pts.size < 2) return;
    const arr = [...pts.values()];
    const d = dist2(arr[0], arr[1]);
    if (pinch.d0 > 0) applyLive(pinch.s0 * (d / pinch.d0));
    e.preventDefault();
  };

  const onUp = (e) => {
    pts.delete(e.pointerId);
    if (pinch && pts.size < 2) endPinch();
    if (pts.size === 0) input?.forceIdle?.();
  };

  const onWheel = (e) => {
    if (!e.ctrlKey || !ready()) return;
    if (!nearSimi(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (input && input.mode !== 'pinch' && !input.begin('pinch')) return;
    if (!pinch) {
      live = getAvatarScale();
      pinch = { wheel: true, s0: live };
      onPinchStart?.();
      document.dispatchEvent(new CustomEvent('simi-pinch-start', { detail: { wheel: true } }));
    }
    const factor = Math.exp(-e.deltaY * 0.0045);
    applyLive(live * factor);
    clearTimeout(wheelEnd);
    wheelEnd = setTimeout(() => {
      setAvatarScale(live);
      pinch = null;
      input?.end('pinch');
      onPinchEnd?.();
      document.dispatchEvent(new CustomEvent('simi-pinch-end', { detail: { wheel: true } }));
    }, 180);
  };

  addEventListener('pointerdown', onDown, { passive: true });
  addEventListener('pointermove', onMove, { passive: false });
  addEventListener('pointerup', onUp);
  addEventListener('pointercancel', onUp);
  addEventListener('wheel', onWheel, { passive: false, capture: true });

  return () => {
    removeEventListener('pointerdown', onDown);
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', onUp);
    removeEventListener('pointercancel', onUp);
    removeEventListener('wheel', onWheel, true);
    clearTimeout(wheelEnd);
  };
}

export function exposeAvatarScaleGlobal() {
  window.simiAvatarScale = {
    get: getAvatarScale,
    set: (v) => setAvatarScale(v),
    min: AVATAR_SCALE_MIN,
    max: AVATAR_SCALE_MAX,
  };
}

export function effectiveAvatarScale({ mapCorner = false } = {}) {
  if (mapCorner) return AVATAR_SCALE_MIN;
  return getAvatarScale();
}
