// Reconocedor de gestos del panel táctil y envío acumulado. Módulo ES puro, sin DOM:
// el tiempo y los temporizadores se inyectan para poder probarlo.
const TAP_MS = 250;          // un toque dura menos que esto...
const TAP_PX = 10;           // ...y se mueve menos que esto
const DOUBLE_TAP_MS = 300;   // máximo entre el fin de un toque y el inicio del siguiente
const FLING_WINDOW_MS = 100; // ventana para medir la velocidad al soltar
const FLING_MIN = 0.5;       // anchos de panel por segundo
const MIN_GAP_MS = 16;       // espacio mínimo entre envíos del stream

// Límites que acepta el hub
const MAX_D = 2;
const MIN_SCALE = 0.25;
const MAX_SCALE = 4;
const MAX_V = 20;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function createGestureTracker({ now = () => Date.now() } = {}) {
  let width = 1;
  const active = new Map();   // id -> { x, y }  (máximo 2 dedos que cuentan)
  const ignored = new Set();  // ids de dedos extra (el tercero en adelante)
  let g = null;               // gesto en curso
  let lastTap = null;         // { upAt } del último toque suelto

  const tracker = {};

  tracker.setWidth = (px) => { if (px > 0) width = px; };

  function measure() {
    const pts = [...active.values()];
    if (pts.length === 1) return { cx: pts[0].x, cy: pts[0].y, d: 0 };
    const [a, b] = pts;
    return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
  }

  function rebase() {
    const m = measure();
    g.ref = m;
  }

  tracker.down = (id, x, y) => {
    if (active.has(id) || ignored.has(id)) return [];
    if (active.size >= 2) { ignored.add(id); return []; }
    const t = now();
    active.set(id, { x, y });
    if (active.size === 1) {
      g = { startAt: t, start: measure(), ref: null, moving: false, multi: false, samples: [] };
      g.ref = g.start;
      g.samples.push({ t, x, y });
    } else {
      g.multi = true;
      g.start = measure();
      g.ref = g.start;
      g.samples = [];
    }
    return [];
  };

  tracker.move = (id, x, y) => {
    const p = active.get(id);
    if (!p || !g) return [];
    p.x = x; p.y = y;
    const t = now();
    const m = measure();
    if (active.size === 1) g.samples.push({ t, x, y });
    if (!g.moving) {
      const far = Math.hypot(m.cx - g.start.cx, m.cy - g.start.cy) > TAP_PX
        || (active.size === 2 && Math.abs(m.d - g.start.d) > TAP_PX);
      if (!far) return [];
      g.moving = true;
    }
    const dx = (m.cx - g.ref.cx) / width;
    const dy = (m.cy - g.ref.cy) / width;
    const scale = active.size === 2 && g.ref.d > 0 && m.d > 0 ? m.d / g.ref.d : 1;
    g.ref = m;
    if (dx === 0 && dy === 0 && scale === 1) return [];
    return [{ type: 'move', dx, dy, scale }];
  };

  function finish() { active.clear(); ignored.clear(); g = null; }

  tracker.up = (id, x, y) => {
    if (ignored.delete(id)) return [];
    const p = active.get(id);
    if (!p || !g) return [];
    const t = now();
    const out = [];
    if (active.size === 2) {
      // Se levanta un dedo de dos: el otro sigue como arrastre de un dedo.
      active.delete(id);
      if (active.size === 1) {
        g.twoUp = true;
        // el dedo que queda parte de cero: el umbral de toque se mide desde donde está ahora
        g.start = measure();
        rebase();
        g.samples = [];
      }
      return out;
    }
    // último dedo
    p.x = x; p.y = y;
    if (g.twoUp) {
      // gesto de dos dedos: ¿fue un toque de dos dedos?
      if (!g.moving && t - g.startAt < TAP_MS) { out.push({ type: 'twoFingerTap' }); }
      lastTap = null;
    } else if (!g.moving && t - g.startAt < TAP_MS) {
      if (lastTap && g.startAt - lastTap.upAt < DOUBLE_TAP_MS) {
        out.push({ type: 'doubleTap' });
        lastTap = null;
      } else {
        lastTap = { upAt: t };
      }
    } else {
      lastTap = null;
      if (g.moving && !g.multi) {
        g.samples.push({ t, x, y });
        const win = g.samples.filter((s) => t - s.t <= FLING_WINDOW_MS);
        if (win.length >= 2) {
          const a = win[0]; const b = win[win.length - 1];
          const dt = (b.t - a.t) / 1000;
          if (dt > 0) {
            const vx = (b.x - a.x) / dt / width;
            const vy = (b.y - a.y) / dt / width;
            if (Math.hypot(vx, vy) > FLING_MIN) out.push({ type: 'fling', vx, vy });
          }
        }
      }
    }
    finish();
    return out;
  };

  // El navegador cancela el dedo (o sale del panel): termina limpio, sin fling ni toques.
  tracker.cancel = (id) => {
    if (ignored.delete(id)) return [];
    if (!active.has(id)) return [];
    lastTap = null;
    finish();
    return [];
  };

  return tracker;
}

// Acumula los move (suma dx/dy, multiplica scale) y manda uno a la vez con sendNow:
// el siguiente sale cuando el anterior respondió y pasaron al menos 16 ms desde su envío.
export function createGestureStream(sendNow, { now = () => Date.now(), setTimeout: setT = (...a) => setTimeout(...a) } = {}) {
  let acc = null;          // { dx, dy, scale } pendiente
  let pendingFling = null; // { vx, vy } pendiente (sale después del último move)
  let inflight = false;
  let timer = false;
  let lastAt = null;
  let epoch = 0;           // sube con reset(): los temporizadores viejos no hacen nada

  function pump() {
    if (inflight || timer || (!acc && !pendingFling)) return;
    if (lastAt != null) {
      const wait = lastAt + MIN_GAP_MS - now();
      if (wait > 0) {
        timer = true;
        const e = epoch;
        setT(() => { if (e !== epoch) return; timer = false; pump(); }, wait);
        return;
      }
    }
    let type; let payload;
    if (acc) {
      type = 'gesture';
      // el hub rechaza lo que se salga de rango: se recorta
      payload = { dx: clamp(acc.dx, -MAX_D, MAX_D), dy: clamp(acc.dy, -MAX_D, MAX_D), scale: clamp(acc.scale, MIN_SCALE, MAX_SCALE) };
      acc = null;
    } else {
      type = 'fling';
      payload = { vx: clamp(pendingFling.vx, -MAX_V, MAX_V), vy: clamp(pendingFling.vy, -MAX_V, MAX_V) };
      pendingFling = null;
    }
    inflight = true;
    lastAt = now();
    Promise.resolve(sendNow(type, payload)).then(() => {}, () => {}).then(() => {
      inflight = false;
      pump();
    });
  }

  const finite = (...v) => v.every((n) => Number.isFinite(n));

  return {
    push(m) {
      if (!m || !finite(m.dx, m.dy, m.scale) || m.scale <= 0) return;
      pendingFling = null; // un dedo nuevo detiene el fling que no haya salido
      if (!acc) acc = { dx: 0, dy: 0, scale: 1 };
      acc.dx += m.dx; acc.dy += m.dy; acc.scale *= m.scale;
      pump();
    },
    fling(v) {
      if (!v || !finite(v.vx, v.vy)) return;
      pendingFling = { vx: v.vx, vy: v.vy };
      pump();
    },
    // Descarta lo acumulado (conexión perdida o mapa cerrado)
    reset() {
      acc = null; pendingFling = null;
      epoch++; timer = false;
    },
  };
}

// Teclado con el panel enfocado (RF-206): la acción de nav de cada tecla, o null si la tecla no es del panel.
// Las flechas mueven la vista hacia la flecha (← muestra lo que está a la izquierda).
const PANEL_KEYS = {
  ArrowLeft: 'panLeft', ArrowRight: 'panRight', ArrowUp: 'panUp', ArrowDown: 'panDown',
  '+': 'zoomIn', '=': 'zoomIn', Add: 'zoomIn',
  '-': 'zoomOut', '−': 'zoomOut', '_': 'zoomOut', Subtract: 'zoomOut',
};
export function panelKey(key) {
  return Object.prototype.hasOwnProperty.call(PANEL_KEYS, key) ? PANEL_KEYS[key] : null;
}
