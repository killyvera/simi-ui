// lens-map.js: motor optico puro del vidrio liquido (sin DOM). Lo usan liquid-glass.js (mapa) y remote/remote-glass.js (celular).
// Motor optico portado de la demo de referencia ("Liquid Glass — Optica de Refraccion Real"):
// - menisco: centro plano y cristalino, borde curvo de `bezel` px. La normal sale del gradiente del SDF del rectangulo
//   redondeado y la fuerza sigue (1 - u)^1.85 con u = profundidad / bezel; los ultimos 2 px del contorno se atenuan a 0.
// - el desplazamiento apunta siempre hacia adentro y se recorta (clamping) para que ningun canal muestree fuera del
//   elemento ni con la aberracion cromatica maxima: sin franjas ni bordes negros.
// - dispersion cromatica: R, G y B se desplazan con escalas distintas (1 + c, 1, 1 - c) y se recombinan con
//   feComposite aritmetico; el desenfoque previo usa edgeMode="duplicate".
const smoothstep = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/** SDF exacto de un rectangulo redondeado centrado en (0, 0): < 0 dentro, 0 en el contorno. */
export function sdRoundedBox(px, py, bx, by, rad) {
  const qx = Math.abs(px) - (bx - rad);
  const qy = Math.abs(py) - (by - rad);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad;
}

/** Distancia del centro al contorno del rectangulo redondeado a lo largo del rayo (ux, uy) unitario. */
export function borderAlongRay(ux, uy, hw, hh, rad) {
  const ax = Math.max(0, hw - rad), ay = Math.max(0, hh - rad);
  const absUx = Math.abs(ux), absUy = Math.abs(uy);
  const tBox = Math.min(absUx > 1e-6 ? hw / absUx : 1e9, absUy > 1e-6 ? hh / absUy : 1e9);
  if (tBox * absUx <= ax || tBox * absUy <= ay) return tBox;   // lado recto
  const bb = ax * absUx + ay * absUy, c = ax * ax + ay * ay - rad * rad;   // arco de la esquina
  return bb + Math.sqrt(Math.max(0, bb * bb - c));
}

/**
 * Mapa de desplazamiento (RGBA de w×h): R = X, G = Y (128 = sin desplazamiento).
 * maxScale: la escala mayor que lo usara (la del canal rojo con dispersion), para el clamping.
 * physics: 'meniscus' (centro plano, borde curvo de `bezel` px) o 'sphere' (cupula 3D con la ley de Snell:
 *   desviacion δ(ρ) = 2·(asin ρ − asin(ρ / n)), aire → medio → aire, con n = ior; converge hacia el centro en todo el cuerpo).
 */
export function lensMapData(w, h, radius, bezel, maxScale = 45, physics = 'meniscus', ior = 1.45) {
  const data = new Uint8ClampedArray(w * h * 4);
  const halfW = w / 2, halfH = h / 2;
  const r = Math.max(0, Math.min(radius, halfW, halfH));
  const effBezel = Math.max(4, Math.min(bezel, halfW, halfH));
  const halfMax = Math.max(0.5, maxScale * 0.5);
  const eps = 1;
  const sphere = physics === 'sphere';
  const n = Math.max(1.05, Math.min(1.8, ior));
  const maxDelta = Math.max(0.05, 2 * (Math.asin(0.985) - Math.asin(0.985 / n)));
  const normSnell = Math.max(0.15, Math.sin(Math.min(Math.PI * 0.49, maxDelta)));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x - halfW + 0.5, py = y - halfH + 0.5;
      const dist = sdRoundedBox(px, py, halfW, halfH, r);
      let dispX = 0, dispY = 0;
      if (dist < 0) {
        const inset = -dist;
        const outerFeather = smoothstep(0, 2, inset);
        if (sphere) {
          const d0 = Math.hypot(px, py);
          if (d0 > 1e-4) {
            const ux = px / d0, uy = py / d0;
            const rho = Math.min(0.985, d0 / Math.max(1, borderAlongRay(ux, uy, halfW, halfH, r)));
            const z = Math.sqrt(Math.max(0, 1 - rho * rho));
            const delta = 2 * (Math.asin(rho) - Math.asin(rho / n));
            const mag = Math.min(1, (Math.sin(Math.min(Math.PI * 0.49, delta)) / normSnell) * (0.35 + 0.65 * (1 - z * 0.55))) * outerFeather;
            dispX = -ux * mag;
            dispY = -uy * mag;
          }
        } else if (inset < effBezel) {
          const dx = sdRoundedBox(px + eps, py, halfW, halfH, r) - sdRoundedBox(px - eps, py, halfW, halfH, r);
          const dy = sdRoundedBox(px, py + eps, halfW, halfH, r) - sdRoundedBox(px, py - eps, halfW, halfH, r);
          const len = Math.hypot(dx, dy) || 1;
          const t = 1 - inset / effBezel;
          const mag = Math.pow(t, 1.85) * smoothstep(0, 0.12, t) * outerFeather;
          dispX = -(dx / len) * mag;
          dispY = -(dy / len) * mag;
        }
      }
      // clamping estricto dentro de [2, w - 3] x [2, h - 3] para el canal de mayor escala
      const maxRight = Math.max(0, (w - 3 - x) / halfMax), maxLeft = Math.min(0, (2 - x) / halfMax);
      const maxDown = Math.max(0, (h - 3 - y) / halfMax), maxUp = Math.min(0, (2 - y) / halfMax);
      const sx = Math.max(-1, Math.min(1, Math.max(maxLeft, Math.min(maxRight, dispX))));
      const sy = Math.max(-1, Math.min(1, Math.max(maxUp, Math.min(maxDown, dispY))));
      const i = (y * w + x) * 4;
      data[i] = Math.round(128 + sx * 127);
      data[i + 1] = Math.round(128 + sy * 127);
      data[i + 2] = 128;
      data[i + 3] = 255;
    }
  }
  return data;
}
