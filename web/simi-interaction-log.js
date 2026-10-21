// simi-interaction-log.js: registro de interacciones con Simi (clics, gestos, cambios de estado).
// Por defecto activo en localhost / LAN. Apagar: ?simiLog=0 o localStorage.setItem('simi-interaction-log','0')
// Forzar on: ?simiLog=1 o localStorage '1'

const MAX = 400;

function enabled() {
  const q = location.search;
  try {
    const ls = localStorage.getItem('simi-interaction-log');
    if (ls === '1') return true;
    if (ls === '0') return false;
  } catch (e) { /* */ }
  if (/(?:^|[?&])simiLog=0(?:&|$)/.test(q)) return false;
  if (/(?:^|[?&])simiLog=1(?:&|$)/.test(q)) return true;
  const h = location.hostname;
  if (h === 'localhost' || h === '127.0.0.1') return true;
  if (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return true;
  return false;
}

export function createSimiInteractionLog() {
  const on = enabled();
  const buf = [];
  let lastSnap = '';
  let lastBeat = 0;
  const HEARTBEAT_MS = 3000;

  if (on) {
    console.info('[simi] Log de interacciones activo. Apagar: ?simiLog=0 o simiInteractionLog.disable()');
  }

  const snap = (o) => JSON.stringify(o);

  function emit(level, tag, detail = {}) {
    if (!on) return;
    const row = { t: performance.now().toFixed(0), tag, ...detail };
    buf.push(row);
    if (buf.length > MAX) buf.shift();
    console.log('[simi]', tag, detail);
  }

  /** Un registro por cambio de estado, y un heartbeat cada 3 s si no cambia. */
  function state(label, obj) {
    if (!on) return;
    const s = snap(obj);
    const now = performance.now();
    const changed = s !== lastSnap;
    if (!changed && now - lastBeat < HEARTBEAT_MS) return;
    lastSnap = s;
    lastBeat = now;
    emit('info', changed ? 'state' : 'heartbeat', { label, ...obj });
  }

  function event(tag, detail) { emit('info', tag, detail); }

  function wrapInput(input) {
    if (!on) return input;
    const proxy = {
      get mode() { return input.mode; },
      get busy() { return input.busy; },
      get locks() { return input.locks; },
      lock(key) {
        if (input.isLocked(key)) return;
        input.lock(key);
        event('input.lock', { key, locks: input.locks });
      },
      unlock(key) {
        if (!input.isLocked(key)) return;
        input.unlock(key);
        event('input.unlock', { key, locks: input.locks });
      },
      isLocked(key) { return input.isLocked(key); },
      canStart(kind) {
        const ok = input.canStart(kind);
        if (!ok) event('input.canStart', { kind, ok, mode: input.mode, locks: input.locks });
        return ok;
      },
      begin(kind) {
        const ok = input.begin(kind);
        event('input.begin', { kind, ok, mode: input.mode });
        return ok;
      },
      end(kind) {
        input.end(kind);
        event('input.end', { kind, mode: input.mode });
      },
      forceIdle() {
        input.forceIdle();
        event('input.forceIdle', { mode: input.mode });
      },
    };
    return proxy;
  }

  function bindPointerHooks({ overSimi, getContext = () => ({}) }) {
    if (!on) return;
    const pe = (type, e) => {
      const onSimi = overSimi?.(e);
      if (!onSimi && type !== 'pointerdown') return;
      event(`pointer.${type}`, {
        id: e.pointerId,
        type: e.pointerType,
        x: Math.round(e.clientX),
        y: Math.round(e.clientY),
        buttons: e.buttons,
        onSimi: !!onSimi,
        ...getContext(),
      });
    };
    addEventListener('pointerdown', (e) => pe('down', e), true);
    addEventListener('pointerup', (e) => pe('up', e), true);
    addEventListener('pointercancel', (e) => pe('cancel', e), true);
    addEventListener('click', (e) => {
      event('click', { x: e.clientX, y: e.clientY, onSimi: !!overSimi?.(e), ...getContext() });
    }, true);
    addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return;
      event('wheel.pinch', {
        deltaY: e.deltaY,
        x: e.clientX,
        y: e.clientY,
        onSimi: !!overSimi?.(e),
        ...getContext(),
      });
    }, { passive: true, capture: true });
  }

  exposeGlobal(buf, on);

  return { on, event, state, wrapInput, bindPointerHooks, buffer: () => [...buf] };
}

function exposeGlobal(buf, on) {
  if (!on) return;
  window.simiInteractionLog = {
    buffer: () => [...buf],
    clear: () => { buf.length = 0; },
    enable: () => { try { localStorage.setItem('simi-interaction-log', '1'); } catch (e) { /* */ } location.reload(); },
    disable: () => { try { localStorage.setItem('simi-interaction-log', '0'); } catch (e) { /* */ } location.reload(); },
  };
}
