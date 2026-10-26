// simi-gaze.js: la mirada de Simi hacia un punto de la pantalla (px del viewport), para que una seccion la dirija en vez del puntero.
// Modulo puro (sin DOM ni three): home.html lo consulta UNA vez por cuadro. Mientras frame() devuelva null el puntero manda como siempre.

const DEF = { yawK: 0.45, yawMax: 0.5, pitchK: 0.3, pitchMax: 0.3, bias: 0, rate: 5 };
const LIM = { yawK: [0, 2], yawMax: [0, 1], pitchK: [0, 2], pitchMax: [0, 0.6], bias: [-0.5, 0.5], rate: [0.5, 30] };
const DT_MAX = 0.033;   // tras una pestana oculta el primer dt es enorme: un muelle con ese paso se dispararia
const NOD_K = 90, NOD_C = 11, NOD_IMPULSE = 16;   // muelle subamortiguado: el pico es ~0.85 del cabeceo pedido, rebasa ~10 % y asienta en ~0.7 s
const NOD_VMAX = 6, NOD_MAX = 0.3;   // topes para que una rafaga de nudge no sume sin fin (0.3 rad = 17 grados)
const NOD_STEP = 0.004;   // paso del muelle: con un solo paso por cuadro el pico dependia de los fps (72 % a 60, 58 % a 30)
const NDC_MAX = 3;   // un punto lejos de la ventana (elemento medio fuera de pantalla) no debe dar numeros descomunales
const LEAD_MAX = 0.15;   // fraccion del alto de pantalla que puede adelantarse la mirada hacia donde va el scroll

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Ganancias de lookAt: lo no finito o ausente cae al valor por defecto (un NaN en rotation.y contaminaria el suavizado para siempre). */
function tune(opts) {
  const o = { ...DEF };
  if (opts && typeof opts === 'object') for (const k in LIM) if (Number.isFinite(opts[k])) o[k] = clamp(opts[k], LIM[k][0], LIM[k][1]);
  return o;
}

export function createGaze() {
  let on = false, px = 0, py = 0, lead = 0, o = DEF, nod = 0, nodV = 0;
  let mq = null;   // MediaQueryList: su .matches es vivo (el ajuste puede cambiar con la pagina abierta), asi que se crea una vez y no por cuadro
  const reducedMotion = () => {
    try {
      if (!mq && typeof globalThis.matchMedia === 'function') mq = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
      return !!mq?.matches;
    } catch { return false; }
  };
  return {
    /** Mira el punto (px, py) del viewport. Se puede llamar cada cuadro; la ultima llamada fija objetivo y ganancias.
     *  opts: yawK, yawMax, pitchK, pitchMax, bias, rate (suavizado, 1/s) y lead (px que se adelanta hacia donde va el scroll, + = abajo). */
    lookAt(x, y, opts = null) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;   // el objetivo anterior (o el puntero) se queda como estaba
      on = true; px = x; py = y; o = tune(opts);
      lead = Number.isFinite(opts?.lead) ? opts.lead : 0;
    },
    /** Suelta la mirada: Simi vuelve al puntero. */
    release() { on = false; nod = nodV = 0; },
    /** Asentimiento: cabeceo en radianes (+ = baja la cabeza, - = la levanta) que vuelve solo. Sin objetivo o con movimiento reducido no hace nada. */
    nudge(pitch = 0.12) {
      if (!on || !Number.isFinite(pitch) || reducedMotion()) return;
      nodV = clamp(nodV + clamp(pitch, -0.3, 0.3) * NOD_IMPULSE, -NOD_VMAX, NOD_VMAX);
    },
    get active() { return on; },
    /** Avanza el muelle del cabeceo y devuelve la mirada de este cuadro, o null si nadie la fija.
     *  { x, y } van en NDC (como el puntero en home.html), nod es un giro aditivo en x y el resto son las ganancias. */
    frame(dt, W, H) {
      const h = Number.isFinite(dt) && dt > 0 ? Math.min(dt, DT_MAX) : 0;
      const steps = Math.max(1, Math.ceil(h / NOD_STEP)), d = h / steps;
      for (let i = 0; i < steps; i++) { nodV += (-NOD_K * nod - NOD_C * nodV) * d; nod += nodV * d; }
      if (Math.abs(nod) > NOD_MAX) { nod = Math.sign(nod) * NOD_MAX; nodV = 0; }
      else if (Math.abs(nod) < 1e-5 && Math.abs(nodV) < 1e-4) nod = nodV = 0;
      if (!on || !(Number.isFinite(W) && W > 0) || !(Number.isFinite(H) && H > 0)) return null;
      const calm = reducedMotion();   // movimiento reducido: sin adelanto ni asentimiento, menos cabeceo y mas pausada
      const ly = calm ? 0 : clamp(lead, -LEAD_MAX * H, LEAD_MAX * H);
      return {
        x: clamp(px / W * 2 - 1, -NDC_MAX, NDC_MAX),
        y: clamp(1 - (py + ly) / H * 2, -NDC_MAX, NDC_MAX),
        nod: calm ? 0 : nod,
        yawK: o.yawK, yawMax: o.yawMax, pitchK: calm ? o.pitchK * 0.4 : o.pitchK, pitchMax: o.pitchMax,
        bias: o.bias, rate: calm ? o.rate * 0.6 : o.rate,
      };
    },
  };
}
