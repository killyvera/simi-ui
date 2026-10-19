function R(t, e) {
  return Math.atan2(e.y - t.y, e.x - t.x);
}
function J(t) {
  return t * (180 / Math.PI);
}
function kt(t) {
  return t * (Math.PI / 180);
}
function H(t) {
  const e = Math.PI * 2;
  return (t % e + e) % e;
}
function Q(t) {
  let e = H(t);
  return e >= Math.PI && (e -= Math.PI * 2), e;
}
function C(t, e) {
  const i = e.x - t.x, n = e.y - t.y;
  return Math.sqrt(i * i + n * n);
}
function It(t, e) {
  return {
    angle: R(t, e),
    distance: C(t, e)
  };
}
function E(t, e) {
  return {
    x: t.x + e.distance * Math.cos(e.angle),
    y: t.y + e.distance * Math.sin(e.angle)
  };
}
function z(t, e) {
  const i = H(e - t);
  return i > Math.PI ? i - Math.PI * 2 : i;
}
function Ct(t, e, i) {
  const n = H(t - e), r = Math.abs(i);
  return i >= 0 ? n <= r : n >= Math.PI * 2 - r;
}
function T(t, e = -Math.PI / 2, i = Math.PI * 2) {
  if (t <= 0) return [];
  if (t === 1) return [e];
  const n = i / t;
  return Array.from({ length: t }, (r, s) => e + n * s + n / 2);
}
function O(t, e) {
  if (e.length === 0) return -1;
  let i = 0, n = Math.abs(z(t, e[0]));
  for (let r = 1; r < e.length; r++) {
    const s = Math.abs(z(t, e[r]));
    s < n && (n = s, i = r);
  }
  return i;
}
function V(t, e, i = 0) {
  return {
    top: t.y - i,
    right: e.width - t.x - i,
    bottom: e.height - t.y - i,
    left: t.x - i
  };
}
function G(t, e, i, n = 8) {
  const r = V(t, i, n), s = e, a = {
    top: r.top < s,
    right: r.right < s,
    bottom: r.bottom < s,
    left: r.left < s
  }, o = {
    x: 0,
    y: 0
  };
  return a.left ? o.x = s - r.left : a.right && (o.x = -(s - r.right)), a.top ? o.y = s - r.top : a.bottom && (o.y = -(s - r.bottom)), {
    constrained: a,
    available: r,
    offset: o,
    isConstrained: a.top || a.right || a.bottom || a.left
  };
}
function Et(t) {
  const { constrained: e } = t;
  let i = 0;
  return e.right && !e.left ? i = Math.PI : e.left && !e.right ? i = 0 : e.bottom && !e.top ? i = -Math.PI / 2 : e.top && !e.bottom ? i = Math.PI / 2 : e.top && e.right ? i = 3 * Math.PI / 4 : e.top && e.left ? i = Math.PI / 4 : e.bottom && e.right ? i = -3 * Math.PI / 4 : e.bottom && e.left && (i = -Math.PI / 4), i;
}
function Mt(t, e, i = 0) {
  return {
    x: Math.max(i, Math.min(e.width - i, t.x)),
    y: Math.max(i, Math.min(e.height - i, t.y))
  };
}
function Tt(t, e, i, n, r) {
  const s = e + n * 0.3, a = {
    x: t.x + Math.cos(i) * s,
    y: t.y + Math.sin(i) * s
  }, o = G(a, n, r);
  return {
    x: a.x + o.offset.x,
    y: a.y + o.offset.y
  };
}
var tt = {
  auto: !0,
  threshold: 0.6,
  mode: "none"
};
function Pt(t, e, i, n = tt) {
  if (!n.auto) return F(n.mode);
  const r = t.x / e, s = t.y / i, a = r > n.threshold, o = s > n.threshold;
  let l = "none";
  return a && o ? l = "both" : a ? l = "horizontal" : o && (l = "vertical"), F(l);
}
function F(t) {
  const e = t === "horizontal" || t === "both", i = t === "vertical" || t === "both", n = e ? -1 : 1, r = i ? -1 : 1;
  return {
    mode: t,
    flipX: e,
    flipY: i,
    scaleX: n,
    scaleY: r,
    transform: `scale(${n}, ${r})`
  };
}
function et(t, e, i) {
  const { available: n, constrained: r } = i, s = r.right && n.left > n.right, a = r.bottom && n.top > n.bottom;
  let o = "none";
  return s && a ? o = "both" : s ? o = "horizontal" : a && (o = "vertical"), F(o);
}
function Dt(t) {
  return t.mode === "both" || t.flipX || t.flipY ? Math.PI : 0;
}
function Rt(t, e) {
  return e.mode === "none" ? t : t.map((i) => {
    let n = i;
    return e.flipX && (n = Math.PI - n), e.flipY && (n = -n), Q(n);
  });
}
function Lt(t, e) {
  const i = J(t), n = Math.abs(i) > 90;
  return e.flipX ? n ? "cw" : "ccw" : n ? "ccw" : "cw";
}
var X = {
  stiffness: 180,
  damping: 20,
  mass: 1
}, it = {
  friction: 0.92,
  minVelocity: 0.1
};
function nt(t, e) {
  if (t.length < 2) return {
    vx: 0,
    vy: 0
  };
  const i = t.length - 1, n = (e[i] - e[i - 1]) / 1e3;
  return n <= 0 ? {
    vx: 0,
    vy: 0
  } : {
    vx: (t[i].x - t[i - 1].x) / n,
    vy: (t[i].y - t[i - 1].y) / n
  };
}
function Nt(t, e, i = it) {
  const n = {
    vx: e.vx * i.friction,
    vy: e.vy * i.friction
  };
  return Math.sqrt(n.vx ** 2 + n.vy ** 2) < i.minVelocity ? {
    position: t,
    velocity: {
      vx: 0,
      vy: 0
    },
    stopped: !0
  } : {
    position: {
      x: t.x + n.vx * 0.016,
      y: t.y + n.vy * 0.016
    },
    velocity: n,
    stopped: !1
  };
}
function Y(t, e, i, n = X, r = 0.016) {
  const s = t - e, a = i + (-n.stiffness * s + -n.damping * i) / n.mass * r;
  return {
    value: t + a * r,
    velocity: a
  };
}
function Bt(t, e, i, n = X, r = 0.016) {
  const s = Y(t.x, e.x, i.vx, n, r), a = Y(t.y, e.y, i.vy, n, r);
  return {
    position: {
      x: s.value,
      y: a.value
    },
    velocity: {
      vx: s.velocity,
      vy: a.velocity
    }
  };
}
function $t(t, e, i, n = 0.5, r = 0.1) {
  const s = Math.sqrt((t.x - e.x) ** 2 + (t.y - e.y) ** 2), a = Math.sqrt(i.vx ** 2 + i.vy ** 2);
  return s < n && a < r;
}
function q(t, e, i) {
  return t + (e - t) * i;
}
function Ot(t, e, i) {
  return {
    x: q(t.x, e.x, i),
    y: q(t.y, e.y, i)
  };
}
var Ft = {
  linear: (t) => t,
  quadIn: (t) => t * t,
  quadOut: (t) => t * (2 - t),
  quadInOut: (t) => t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t,
  cubicOut: (t) => 1 - Math.pow(1 - t, 3),
  cubicInOut: (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
  elasticOut: (t) => {
    const e = 2 * Math.PI / 3;
    return t === 0 ? 0 : t === 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * e) + 1;
  }
};
function rt(t, e, i = 300, n = 20) {
  const r = e[e.length - 1] || Date.now(), s = [];
  for (let a = Math.max(0, t.length - n); a < t.length; a++) {
    const o = r - e[a];
    o <= i && s.push({
      ...t[a],
      timestamp: e[a],
      opacity: 1 - o / i
    });
  }
  return s;
}
var D = {
  radius: 120,
  innerRadius: 40,
  gap: 0.05,
  startAngle: -Math.PI / 2,
  sweepAngle: Math.PI * 2,
  animationDuration: 200,
  edgeDetection: !0,
  smartFlip: !0,
  showDriftTrace: !1,
  infiniteSelection: !0,
  centerDeadzone: 30,
  infiniteThreshold: 0,
  edgeBehavior: "flip"
}, st = `
  :host {
    /* ===== Color Tokens ===== */
    --ray-bg: rgba(30, 30, 40, 0.95);
    --ray-text: #e4e4e7;
    --ray-border: rgba(255, 255, 255, 0.15);
    --ray-accent: rgba(100, 180, 255, 0.95);
    --ray-accent-text: white;
    --ray-accent-glow: rgba(100, 180, 255, 0.4);
    --ray-muted: rgba(255, 255, 255, 0.6);
    --ray-disabled-opacity: 0.5;
    
    /* ===== Arc/Segment Colors ===== */
    --ray-arc-fill: rgba(50, 50, 60, 0.6);
    --ray-arc-fill-hover: rgba(100, 180, 255, 0.4);
    --ray-arc-stroke: rgba(255, 255, 255, 0.1);
    --ray-arc-stroke-hover: rgba(100, 180, 255, 0.7);
    --ray-ring-stroke: rgba(255, 255, 255, 0.15);
    --ray-center-fill: rgba(0, 0, 0, 0.85);
    
    /* ===== Spacing Tokens ===== */
    --ray-padding-x: 12px;
    --ray-padding-y: 6px;
    --ray-gap: 8px;
    
    /* ===== Typography Tokens ===== */
    --ray-font-family: system-ui, -apple-system, sans-serif;
    --ray-font-size: 14px;
    --ray-font-weight: 500;
    --ray-shortcut-size: 12px;
    --ray-hint-size: 11px;
    
    /* ===== Effects Tokens ===== */
    --ray-radius: 8px;
    --ray-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
    --ray-shadow-hover: 0 0 20px rgba(100, 180, 255, 0.4);
    --ray-transition: 150ms ease;
    --ray-scale-hover: 1.1;
    --ray-scale-focus: 1.05;
    --ray-frost-blur: 8px;

    /* ===== Animation Tokens ===== */
    --ray-enter-duration: 150ms;
    --ray-enter-easing: cubic-bezier(0.16, 1, 0.3, 1);
    --ray-exit-duration: 120ms;
    --ray-exit-easing: ease-in;
    --ray-pop-scale: 0.8;
    
    /* ===== State Colors ===== */
    --ray-error: #f87171;
    --ray-loading-track: rgba(255, 255, 255, 0.1);
    --ray-loading-spinner: rgba(100, 180, 255, 0.9);
    
    /* ===== Layout (non-customizable) ===== */
    position: fixed;
    top: 0;
    left: 0;
    width: 100vw;
    height: 100vh;
    pointer-events: none;
    z-index: 9999;
    touch-action: none;
  }

  @keyframes ray-menu-enter {
    from { opacity: 0; transform: translate(-50%, -50%) var(--ray-flip-transform, scale(1, 1)) scale(var(--ray-pop-scale)); }
    to { opacity: 1; transform: translate(-50%, -50%) var(--ray-flip-transform, scale(1, 1)) scale(1); }
  }

  @keyframes ray-menu-exit {
    from { opacity: 1; transform: translate(-50%, -50%) var(--ray-flip-transform, scale(1, 1)) scale(1); }
    to { opacity: 0; transform: translate(-50%, -50%) var(--ray-flip-transform, scale(1, 1)) scale(var(--ray-pop-scale)); }
  }

  .ray-menu-container {
    position: absolute;
    pointer-events: auto;
    animation: ray-menu-enter var(--ray-enter-duration) var(--ray-enter-easing) forwards;
    transform: translate(-50%, -50%) var(--ray-flip-transform, scale(1, 1));
  }

  .ray-menu-container[data-closing="true"] {
    animation: ray-menu-exit var(--ray-exit-duration) var(--ray-exit-easing) forwards;
    pointer-events: none;
  }

  .ray-menu-container[data-drop-target="true"] {
    pointer-events: none;
  }

  .ray-menu-container[data-drop-target="true"]::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 320px;
    height: 320px;
    border-radius: 50%;
    background: radial-gradient(circle, var(--ray-accent-glow) 0%, transparent 70%);
    animation: dropTargetPulse 1.5s ease-in-out infinite;
    pointer-events: none;
  }

  @keyframes dropTargetPulse {
    0%, 100% { opacity: 0.5; transform: translate(-50%, -50%) scale(1); }
    50% { opacity: 1; transform: translate(-50%, -50%) scale(1.1); }
  }

  .ray-menu-svg {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
  }

  .ray-menu-arc {
    cursor: pointer;
    transition: all var(--ray-transition);
  }

  .ray-menu-arc[data-disabled="true"] {
    cursor: not-allowed;
  }

  /* ===== SVG Element Styles ===== */
  .ray-menu-outer-ring {
    fill: none;
    stroke: var(--ray-ring-stroke);
    stroke-width: 2;
    opacity: 0.5;
  }

  .ray-menu-inner-ring {
    fill: var(--ray-center-fill);
    stroke: var(--ray-arc-stroke);
    stroke-width: 1;
  }

  .ray-menu-inner-ring[data-transparent="true"] {
    fill: transparent;
  }

  .ray-menu-arc {
    fill: var(--ray-arc-fill);
    stroke: var(--ray-arc-stroke);
    stroke-width: 1;
    opacity: 0.6;
  }

  .ray-menu-arc[data-hovered="true"],
  .ray-menu-arc[data-focused="true"] {
    fill: var(--ray-arc-fill-hover);
    stroke: var(--ray-arc-stroke-hover);
    stroke-width: 2;
    opacity: 1;
    filter: url(#glow);
  }

  .ray-menu-arc[data-disabled="true"] {
    opacity: 0.3;
  }

  /* ===== Frosted Glass Layer ===== */
  @keyframes ray-frost-enter {
    from { opacity: 0; transform: scale(var(--ray-pop-scale)); }
    to { opacity: 1; transform: scale(1); }
  }

  @keyframes ray-frost-exit {
    from { opacity: 1; transform: scale(1); }
    to { opacity: 0; transform: scale(var(--ray-pop-scale)); }
  }

  .ray-frost-wrapper {
    position: absolute;
    pointer-events: none;
    overflow: visible;
  }

  .ray-frost-wrapper[data-closing="true"] .ray-frost-layer {
    animation: ray-frost-exit var(--ray-exit-duration) var(--ray-exit-easing) forwards;
  }

  .ray-frost-layer {
    position: absolute;
    backdrop-filter: blur(var(--ray-frost-blur, 4px));
    -webkit-backdrop-filter: blur(var(--ray-frost-blur, 4px));
    background: rgb(255 255 255 / 0%);
    pointer-events: none;
    animation: ray-frost-enter var(--ray-enter-duration) var(--ray-enter-easing) forwards;
  }

  :host([frosted]) .ray-menu-container {
    z-index: 1;
  }

  :host([frosted]) .ray-menu-label {
    z-index: 2;
  }

  .ray-menu-parent-arc {
    fill: rgba(30, 30, 40, 0.3);
    stroke: rgba(255, 255, 255, 0.05);
    stroke-width: 1;
    opacity: 0.5;
  }

  .ray-menu-parent-arc[data-selected="true"] {
    fill: var(--ray-accent-glow);
    stroke: var(--ray-accent);
  }

  .ray-menu-back-arrow {
    fill: var(--ray-muted);
    font-size: 14px;
    text-anchor: middle;
    dominant-baseline: middle;
  }

  .ray-menu-label {
    position: absolute;
    z-index: 1;
    transform: translate(-50%, -50%);
    background: var(--ray-bg);
    color: var(--ray-text);
    border: 1px solid var(--ray-border);
    border-radius: var(--ray-radius);
    padding: var(--ray-padding-y) var(--ray-padding-x);
    font-size: var(--ray-font-size);
    font-weight: var(--ray-font-weight);
    font-family: var(--ray-font-family);
    white-space: nowrap;
    cursor: pointer;
    pointer-events: auto;
    transition: all var(--ray-transition);
    box-shadow: var(--ray-shadow);
    display: flex;
    align-items: center;
    gap: var(--ray-gap);
  }

  .ray-menu-label[data-hovered="true"] {
    background: var(--ray-accent);
    color: var(--ray-accent-text);
    transform: translate(-50%, -50%) scale(var(--ray-scale-hover));
    box-shadow: var(--ray-shadow-hover);
  }

  .ray-menu-label[data-focused="true"] {
    background: var(--ray-accent);
    color: var(--ray-accent-text);
    transform: translate(-50%, -50%) scale(var(--ray-scale-focus));
    box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.8), var(--ray-shadow-hover);
  }

  .ray-menu-label[data-hovered="true"][data-focused="true"] {
    transform: translate(-50%, -50%) scale(var(--ray-scale-hover));
  }

  .ray-menu-label[data-disabled="true"] {
    opacity: var(--ray-disabled-opacity);
    cursor: not-allowed;
  }

  .ray-menu-label .ray-menu-key-hint {
    position: absolute;
    top: -8px;
    left: -8px;
    width: 18px;
    height: 18px;
    background: var(--ray-accent-text);
    color: var(--ray-bg);
    border-radius: 4px;
    font-size: var(--ray-hint-size);
    font-weight: 600;
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    transition: opacity var(--ray-transition);
  }

  .ray-menu-container[data-keyboard-active="true"] .ray-menu-label .ray-menu-key-hint {
    opacity: 1;
  }

  .ray-menu-back-indicator {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    pointer-events: none;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .ray-menu-back-indicator .back-zone {
    position: absolute;
    border-radius: 50%;
    border: 2px dashed var(--ray-border);
    transition: all var(--ray-transition);
  }

  .ray-menu-back-indicator[data-active="true"] .back-zone {
    border-color: var(--ray-accent);
    background: var(--ray-accent-glow);
  }

  .ray-menu-back-indicator .back-progress {
    position: absolute;
    border-radius: 50%;
    border: 3px solid transparent;
    border-top-color: var(--ray-loading-spinner);
    animation: none;
  }

  .ray-menu-back-indicator[data-active="true"] .back-progress {
    animation: backProgressSpin 0.15s linear forwards;
  }

  @keyframes backProgressSpin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }

  .ray-menu-back-indicator .back-icon {
    font-size: 16px;
    color: var(--ray-muted);
    transition: all var(--ray-transition);
  }

  .ray-menu-back-indicator[data-active="true"] .back-icon {
    color: var(--ray-accent);
    transform: scale(1.2);
  }

  .ray-menu-shortcut {
    font-size: var(--ray-shortcut-size);
    opacity: 0.6;
  }

  .ray-menu-submenu-indicator {
    font-size: var(--ray-shortcut-size);
  }

  .ray-menu-loading-indicator {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    pointer-events: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--ray-gap);
  }

  .ray-menu-loading-spinner {
    width: 32px;
    height: 32px;
    border: 3px solid var(--ray-loading-track);
    border-top-color: var(--ray-loading-spinner);
    border-radius: 50%;
    animation: loadingSpin 0.8s linear infinite;
  }

  @keyframes loadingSpin {
    to { transform: rotate(360deg); }
  }

  .ray-menu-loading-text {
    font-size: var(--ray-shortcut-size);
    color: var(--ray-muted);
  }

  .ray-menu-error-indicator {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    pointer-events: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--ray-gap);
    color: var(--ray-error);
  }

  .ray-menu-error-icon {
    font-size: 24px;
  }

  .ray-menu-error-text {
    font-size: var(--ray-shortcut-size);
    max-width: 150px;
    text-align: center;
  }

  .ray-menu-label[data-loading="true"] {
    opacity: var(--ray-muted);
    pointer-events: none;
  }

  .ray-menu-label .ray-menu-label-spinner {
    width: 14px;
    height: 14px;
    border: 2px solid var(--ray-loading-track);
    border-top-color: var(--ray-loading-spinner);
    border-radius: 50%;
    animation: loadingSpin 0.8s linear infinite;
  }

  /* ===== Bubble Variant ===== */
  :host {
    --ray-bubble-fill: rgba(25, 25, 35, 0.92);
    --ray-bubble-fill-hover: rgba(80, 160, 240, 0.85);
    --ray-bubble-stroke: rgba(255, 255, 255, 0.08);
    --ray-bubble-stroke-hover: rgba(100, 180, 255, 0.8);
  }

  .ray-menu-bubble {
    fill: var(--ray-bubble-fill);
    stroke: var(--ray-bubble-stroke);
    stroke-width: 1.5;
    cursor: pointer;
    transition: fill 150ms ease, stroke 150ms ease, stroke-width 150ms ease, opacity 150ms ease;
    opacity: 0.95;
  }

  .ray-menu-bubble[data-hovered="true"],
  .ray-menu-bubble[data-focused="true"] {
    fill: var(--ray-bubble-fill-hover);
    stroke: var(--ray-bubble-stroke-hover);
    stroke-width: 2;
    opacity: 1;
    filter: url(#glow);
  }

  .ray-menu-bubble[data-disabled="true"] {
    opacity: 0.3;
    cursor: not-allowed;
  }

  .ray-menu-bubble-label {
    background: transparent;
    border: none;
    box-shadow: none;
    flex-direction: column;
    justify-content: center;
    text-align: center;
    padding: 4px;
    gap: 2px;
    pointer-events: none;
  }

  .ray-menu-bubble-label[data-hovered="true"] {
    background: transparent;
    box-shadow: none;
    transform: translate(-50%, -50%) scale(var(--ray-scale-hover));
  }

  .ray-menu-bubble-label[data-focused="true"] {
    background: transparent;
    box-shadow: none;
    transform: translate(-50%, -50%) scale(var(--ray-scale-focus));
  }

  .ray-menu-bubble-icon {
    font-size: 20px;
    line-height: 1;
  }

  .ray-menu-bubble-text {
    font-size: 10px;
    font-weight: 500;
    line-height: 1.2;
    max-width: 72px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Dimmed parent bubbles */
  .ray-menu-bubble[data-dimmed="true"] {
    opacity: 0.3;
    cursor: default;
  }

  /* Selected parent bubble (highlighted) */
  .ray-menu-bubble[data-selected="true"] {
    stroke: var(--ray-bubble-stroke-hover);
    stroke-width: 2;
    opacity: 0.7;
  }

  /* Connector line from parent to submenu cluster */
  .ray-menu-connector {
    stroke: var(--ray-bubble-stroke);
    stroke-width: 1;
    stroke-dasharray: 4 3;
    opacity: 0.4;
  }

  /* Staggered entry animation for submenu bubbles */
  .ray-menu-bubble[data-submenu="true"]:not([data-dimmed="true"]) {
    animation: ray-bubble-pop 200ms cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  @keyframes ray-bubble-pop {
    from { r: 0; opacity: 0; }
    to { opacity: 0.95; }
  }

  /* Dimmed labels */
  .ray-menu-label[data-dimmed="true"] {
    opacity: 0.3;
    pointer-events: none;
  }

  @media (prefers-reduced-motion: reduce) {
    .ray-menu-arc, .ray-menu-label { transition: none !important; }
    .ray-menu-container { animation: none !important; }
    .ray-menu-container[data-closing="true"] { animation: none !important; display: none; }
    .ray-menu-loading-spinner, .ray-menu-back-indicator .back-progress { animation: none !important; }
    .drop-target-overlay { animation: none !important; }
  }
`, w = "http://www.w3.org/2000/svg", at = {
  menu: ".ray-menu-arc",
  path: '.ray-menu-arc, .ray-menu-parent-arc[data-selected="true"]',
  all: ".ray-menu-arc, .ray-menu-parent-arc"
}, ot = {
  menu: ".ray-menu-bubble:not([data-dimmed])",
  path: '.ray-menu-bubble:not([data-dimmed="true"])',
  all: ".ray-menu-bubble"
};
function lt(t, e, i) {
  const n = document.createElement("div");
  n.className = "ray-frost-wrapper", n.style.left = `${e.left}px`, n.style.top = `${e.top}px`, n.style.width = `${e.width}px`, n.style.height = `${e.height}px`;
  const r = (s) => {
    const a = document.createElement("div");
    return a.className = "ray-frost-layer", a.style.inset = "0", a.style.clipPath = s, n.appendChild(a), a;
  };
  return t.querySelectorAll(at[i]).forEach((s) => {
    const a = s.getAttribute("d");
    a && r(`path('${a}')`);
  }), t.querySelectorAll(ot[i]).forEach((s) => {
    const a = Number(s.getAttribute("cx")), o = Number(s.getAttribute("cy")), l = Number(s.getAttribute("r"));
    if (!l) return;
    const d = r("circle(50%)");
    d.style.inset = "", d.style.left = `${a - l}px`, d.style.top = `${o - l}px`, d.style.width = `${l * 2}px`, d.style.height = `${l * 2}px`;
  }), n;
}
function K(t, e, i, n, r, s) {
  const a = {
    x: t + n * Math.cos(r),
    y: e + n * Math.sin(r)
  }, o = {
    x: t + n * Math.cos(s),
    y: e + n * Math.sin(s)
  }, l = {
    x: t + i * Math.cos(s),
    y: e + i * Math.sin(s)
  }, d = {
    x: t + i * Math.cos(r),
    y: e + i * Math.sin(r)
  }, p = s - r > Math.PI ? 1 : 0;
  return [
    `M ${a.x} ${a.y}`,
    `A ${n} ${n} 0 ${p} 1 ${o.x} ${o.y}`,
    `L ${l.x} ${l.y}`,
    `A ${i} ${i} 0 ${p} 0 ${d.x} ${d.y}`,
    "Z"
  ].join(" ");
}
function ct() {
  const t = document.createElementNS(w, "defs"), e = document.createElementNS(w, "filter");
  e.setAttribute("id", "glow"), e.setAttribute("x", "-50%"), e.setAttribute("y", "-50%"), e.setAttribute("width", "200%"), e.setAttribute("height", "200%");
  const i = document.createElementNS(w, "feGaussianBlur");
  i.setAttribute("stdDeviation", "3"), i.setAttribute("result", "coloredBlur");
  const n = document.createElementNS(w, "feMerge"), r = document.createElementNS(w, "feMergeNode");
  r.setAttribute("in", "coloredBlur");
  const s = document.createElementNS(w, "feMergeNode");
  return s.setAttribute("in", "SourceGraphic"), n.appendChild(r), n.appendChild(s), e.appendChild(i), e.appendChild(n), t.appendChild(e), t;
}
function dt(t, e) {
  const i = t * 2 + 40, n = document.createElementNS(w, "svg");
  return n.setAttribute("class", "ray-menu-svg"), n.setAttribute("width", String(i)), n.setAttribute("height", String(i)), n.setAttribute("viewBox", `0 0 ${i} ${i}`), e && (n.style.pointerEvents = "none"), n.appendChild(ct()), n;
}
function ht(t, e = -Math.PI / 2, i = Math.PI * 2) {
  const n = t + 20;
  if (Math.abs(i) < Math.PI * 2 - 0.01) {
    const r = document.createElementNS(w, "path");
    r.setAttribute("class", "ray-menu-outer-ring");
    const s = e + i, a = n + t * Math.cos(e), o = n + t * Math.sin(e), l = n + t * Math.cos(s), d = n + t * Math.sin(s), p = Math.abs(i) > Math.PI ? 1 : 0, c = i > 0 ? 1 : 0;
    return r.setAttribute("d", `M ${a} ${o} A ${t} ${t} 0 ${p} ${c} ${l} ${d}`), r;
  } else {
    const r = document.createElementNS(w, "circle");
    return r.setAttribute("class", "ray-menu-outer-ring"), r.setAttribute("cx", String(n)), r.setAttribute("cy", String(n)), r.setAttribute("r", String(t)), r;
  }
}
function ut(t, e, i, n = -Math.PI / 2, r = Math.PI * 2) {
  const s = t + 20;
  if (Math.abs(r) < Math.PI * 2 - 0.01 && !i) {
    const a = document.createElementNS(w, "path");
    a.setAttribute("class", "ray-menu-inner-ring"), a.setAttribute("data-transparent", String(i));
    const o = n + r, l = s + e * Math.cos(n), d = s + e * Math.sin(n), p = s + e * Math.cos(o), c = s + e * Math.sin(o), f = Math.abs(r) > Math.PI ? 1 : 0, u = r > 0 ? 1 : 0;
    return a.setAttribute("d", `M ${s} ${s} L ${l} ${d} A ${e} ${e} 0 ${f} ${u} ${p} ${c} Z`), a;
  } else {
    const a = document.createElementNS(w, "circle");
    return a.setAttribute("class", "ray-menu-inner-ring"), a.setAttribute("cx", String(s)), a.setAttribute("cy", String(s)), a.setAttribute("r", String(e)), a.setAttribute("data-transparent", String(i)), a;
  }
}
function ft(t, e, i, n, r, s, a, o, l) {
  const d = document.createElementNS(w, "path");
  return d.setAttribute("class", "ray-menu-arc"), d.setAttribute("d", K(t, e, i, n, r, s)), d.setAttribute("data-hovered", String(a)), d.setAttribute("data-disabled", String(o)), d.setAttribute("data-index", String(l)), d;
}
function bt(t) {
  const { item: e, angle: i, innerRadius: n, outerRadius: r, isHovered: s, isFocused: a, isDropTarget: o, index: l, showKeyHint: d } = t, p = E({
    x: 0,
    y: 0
  }, {
    angle: i,
    distance: (n + r) / 2
  }), c = document.createElement("div");
  c.className = "ray-menu-label", c.id = `ray-menu-item-${l}`, c.style.left = `${p.x}px`, c.style.top = `${p.y}px`, o && (c.style.pointerEvents = "none"), c.setAttribute("role", "menuitem"), e.disabled && c.setAttribute("aria-disabled", "true");
  const f = e.children && e.children.length > 0, u = typeof e.loadChildren == "function";
  if ((f || u) && c.setAttribute("aria-haspopup", "menu"), c.setAttribute("data-hovered", String(s)), c.setAttribute("data-focused", String(a)), c.setAttribute("data-disabled", String(e.disabled || !1)), c.setAttribute("data-index", String(l)), d && l < 9) {
    const h = document.createElement("span");
    h.className = "ray-menu-key-hint", h.setAttribute("aria-hidden", "true"), h.textContent = String(l + 1), c.appendChild(h);
  }
  const b = document.createElement("span");
  if (b.textContent = e.label, c.appendChild(b), e.shortcut) {
    const h = document.createElement("span");
    h.className = "ray-menu-shortcut", h.textContent = e.shortcut, c.appendChild(h);
  }
  if (f || u) {
    const h = document.createElement("span");
    h.className = "ray-menu-submenu-indicator", h.setAttribute("aria-hidden", "true"), h.textContent = "▸", c.appendChild(h);
  }
  return c;
}
function pt(t, e) {
  const i = (t - e) * 2, n = document.createElement("div");
  n.className = "ray-menu-back-indicator", n.setAttribute("role", "button"), n.setAttribute("aria-label", "Go back"), n.setAttribute("data-active", "false");
  const r = document.createElement("div");
  r.className = "back-zone", r.style.width = `${i}px`, r.style.height = `${i}px`;
  const s = document.createElement("div");
  s.className = "back-progress", s.style.width = `${i + 6}px`, s.style.height = `${i + 6}px`;
  const a = document.createElement("div");
  return a.className = "back-icon", a.textContent = "↩", n.appendChild(r), n.appendChild(s), n.appendChild(a), n;
}
function U(t, e, i, n, r, s, a, o) {
  const l = E({
    x: t,
    y: e
  }, {
    angle: i,
    distance: n
  }), d = document.createElementNS(w, "circle");
  return d.setAttribute("class", "ray-menu-bubble"), d.setAttribute("cx", String(l.x)), d.setAttribute("cy", String(l.y)), d.setAttribute("r", String(r)), d.setAttribute("data-hovered", String(s)), d.setAttribute("data-disabled", String(a)), d.setAttribute("data-index", String(o)), d;
}
function j(t) {
  const { item: e, angle: i, innerRadius: n, outerRadius: r, isHovered: s, isFocused: a, isDropTarget: o, index: l, showKeyHint: d } = t, p = E({
    x: 0,
    y: 0
  }, {
    angle: i,
    distance: (n + r) / 2
  }), c = document.createElement("div");
  c.className = "ray-menu-label ray-menu-bubble-label", c.id = `ray-menu-item-${l}`, c.style.left = `${p.x}px`, c.style.top = `${p.y}px`, o && (c.style.pointerEvents = "none"), c.setAttribute("role", "menuitem"), e.disabled && c.setAttribute("aria-disabled", "true");
  const f = e.children && e.children.length > 0, u = typeof e.loadChildren == "function";
  if ((f || u) && c.setAttribute("aria-haspopup", "menu"), c.setAttribute("data-hovered", String(s)), c.setAttribute("data-focused", String(a)), c.setAttribute("data-disabled", String(e.disabled || !1)), c.setAttribute("data-index", String(l)), d && l < 9) {
    const h = document.createElement("span");
    h.className = "ray-menu-key-hint", h.setAttribute("aria-hidden", "true"), h.textContent = String(l + 1), c.appendChild(h);
  }
  if (e.icon) {
    const h = document.createElement("span");
    h.className = "ray-menu-bubble-icon", h.textContent = e.icon, c.appendChild(h);
  }
  const b = document.createElement("span");
  if (b.className = "ray-menu-bubble-text", b.textContent = e.label, c.appendChild(b), f || u) {
    const h = document.createElement("span");
    h.className = "ray-menu-submenu-indicator", h.setAttribute("aria-hidden", "true"), h.textContent = "▸", c.appendChild(h);
  }
  return c;
}
function mt(t, e, i, n) {
  if (i <= 0) return {
    centers: [],
    angles: []
  };
  const r = Math.min(i * 0.85, Math.PI * 1.4), s = T(i, e - r / 2, r);
  return {
    centers: s.map((a) => E(t, {
      angle: a,
      distance: n
    })),
    angles: s
  };
}
function yt(t, e, i, n, r, s = 30) {
  if (i <= 0) return e;
  const a = Math.min(i * 0.85, Math.PI * 1.4), o = T(i, e - a / 2, a);
  let l = 1 / 0, d = -1 / 0, p = 1 / 0, c = -1 / 0;
  for (const u of o) {
    const b = t.x + n * Math.cos(u), h = t.y + n * Math.sin(u);
    l = Math.min(l, b), d = Math.max(d, b), p = Math.min(p, h), c = Math.max(c, h);
  }
  if (l >= s && d <= r.width - s && p >= s && c <= r.height - s) return e;
  let f = e;
  if (d > r.width - s ? f = Math.PI - (d - (r.width - s)) / n : l < s && (f = (s - l) / n), c > r.height - s) {
    const u = (c - (r.height - s)) / n;
    f -= u;
  } else if (p < s) {
    const u = (s - p) / n;
    f += u;
  }
  return f;
}
function Z(t, e, i, n) {
  const r = document.createElementNS(w, "line");
  return r.setAttribute("class", "ray-menu-connector"), r.setAttribute("x1", String(t)), r.setAttribute("y1", String(e)), r.setAttribute("x2", String(i)), r.setAttribute("y2", String(n)), r;
}
function _t(t, e, i, n, r) {
  if (i.length === 0) return;
  const s = i[0], a = s.items, o = T(a.length, n.startAngle, n.sweepAngle), l = n.radius * 0.72, d = Math.min(l * Math.sin(Math.PI / Math.max(a.length, 1)) * 0.85, (n.radius - n.innerRadius) / 2), p = Math.min(d, 48), c = a.findIndex((f) => f.id === s.item.id);
  a.forEach((f, u) => {
    const b = o[u], h = u === c, g = U(r, r, b, l, p, !1, f.disabled || !1, u);
    g.setAttribute("data-level", "0"), g.setAttribute("data-dimmed", "true"), h && (g.setAttribute("data-selected", "true"), g.setAttribute("data-dimmed", "false")), t.appendChild(g);
    const x = j({
      item: f,
      angle: b,
      innerRadius: n.innerRadius,
      outerRadius: n.radius,
      isHovered: !1,
      isFocused: !1,
      isDropTarget: !1,
      index: u,
      showKeyHint: !1
    });
    x.setAttribute("data-level", "0"), x.setAttribute("data-dimmed", "true"), h && x.setAttribute("data-dimmed", "false"), e.appendChild(x);
  });
  for (let f = 0; f < i.length - 1; f++) {
    const u = i[f];
    if (!u.parentCenter || !u.submenuAngles) continue;
    const b = i[f + 1], h = u.item.children || [], g = h.findIndex((m) => m.id === b.item.id), x = E(u.parentCenter, {
      angle: u.entryAngle,
      distance: (u.submenuRadius || 60) * 0.5
    });
    t.appendChild(Z(u.parentCenter.x, u.parentCenter.y, x.x, x.y));
    const M = u.submenuRadius || 60, P = Math.min(M * 0.38, 30);
    h.forEach((m, I) => {
      const L = u.submenuAngles[I], N = E(u.parentCenter, {
        angle: L,
        distance: M
      }), y = document.createElementNS(w, "circle");
      y.setAttribute("class", "ray-menu-bubble"), y.setAttribute("cx", String(N.x)), y.setAttribute("cy", String(N.y)), y.setAttribute("r", String(P)), y.setAttribute("data-hovered", "false"), y.setAttribute("data-disabled", String(m.disabled || !1)), y.setAttribute("data-index", String(I)), y.setAttribute("data-level", String(f + 1)), y.setAttribute("data-dimmed", "true"), y.setAttribute("data-submenu", "true"), I === g && (y.setAttribute("data-selected", "true"), y.setAttribute("data-dimmed", "false")), t.appendChild(y);
    });
  }
}
function gt(t, e, i, n, r) {
  e.length !== 0 && e.forEach((s, a) => {
    const o = i.radius + a * n, l = a === 0 ? i.innerRadius : i.radius + (a - 1) * n, d = s.items, p = T(d.length, i.startAngle, i.sweepAngle), c = d.findIndex((f) => f.id === s.item.id);
    d.forEach((f, u) => {
      const b = p[u], h = Math.PI * 2 / d.length, g = 0.05, x = b - h / 2 + g / 2, M = b + h / 2 - g / 2, P = u === c, m = document.createElementNS(w, "path");
      m.setAttribute("class", "ray-menu-parent-arc"), m.setAttribute("d", K(r + 20, r + 20, l, o, x, M)), m.setAttribute("data-selected", String(P)), t.appendChild(m);
    });
  });
}
var k = "http://www.w3.org/2000/svg", B = "rgba(100, 180, 255, 0.5)";
function vt(t) {
  const e = t.closest("ray-menu");
  if (e) {
    const i = getComputedStyle(e).getPropertyValue("--ray-accent").trim();
    if (i) return i;
  }
  return B;
}
function $(t, e, i) {
  const n = document.createElementNS(k, "stop");
  return n.setAttribute("offset", t), n.setAttribute("stop-color", e), n.setAttribute("stop-opacity", i), n;
}
function xt() {
  const t = document.createElementNS(k, "svg");
  t.setAttribute("class", "ray-menu-drift-trace"), t.style.cssText = `
    position: fixed;
    inset: 0;
    width: 100vw;
    height: 100vh;
    pointer-events: none;
    z-index: 9998;
  `;
  const e = document.createElementNS(k, "defs"), i = document.createElementNS(k, "linearGradient");
  i.setAttribute("id", "trailGradient"), i.setAttribute("gradientUnits", "userSpaceOnUse"), i.appendChild($("0%", B, "0")), i.appendChild($("100%", B, "0.6"));
  const n = document.createElementNS(k, "linearGradient");
  n.setAttribute("id", "anchorGradient"), n.setAttribute("gradientUnits", "userSpaceOnUse"), n.appendChild($("0%", B, "0.8")), n.appendChild($("100%", B, "0.2"));
  const r = document.createElementNS(k, "filter");
  r.setAttribute("id", "trailBlur"), r.setAttribute("x", "-50%"), r.setAttribute("y", "-50%"), r.setAttribute("width", "200%"), r.setAttribute("height", "200%");
  const s = document.createElementNS(k, "feGaussianBlur");
  return s.setAttribute("stdDeviation", "2"), r.appendChild(s), e.appendChild(i), e.appendChild(n), e.appendChild(r), t.appendChild(e), t;
}
function St(t, e) {
  const { menuPosition: i, pointerPosition: n, positionHistory: r, timestampHistory: s, velocity: a, currentRadius: o, hoveredIndex: l, itemCount: d, startAngle: p, sweepAngle: c, showTrailPath: f, showAnchorLine: u } = e, b = vt(t), h = 300, g = 20, x = t.querySelector("defs");
  for (; t.lastChild && t.lastChild !== x; ) t.removeChild(t.lastChild);
  const M = t.querySelector("#trailGradient");
  M && M.querySelectorAll("stop").forEach((S) => S.setAttribute("stop-color", b));
  const P = t.querySelector("#anchorGradient");
  P && P.querySelectorAll("stop").forEach((S) => S.setAttribute("stop-color", b));
  const m = rt(r, s, h, g), I = Math.sqrt(a.vx ** 2 + a.vy ** 2), L = Math.min(1, I / 500), N = T(d, p, c), y = l >= 0 ? N[l] : void 0, W = C(i, n);
  if (u && y !== void 0 && W > o) {
    const S = {
      x: i.x + Math.cos(y) * o,
      y: i.y + Math.sin(y) * o
    }, _ = t.querySelector("#anchorGradient");
    _ && (_.setAttribute("x1", String(S.x)), _.setAttribute("y1", String(S.y)), _.setAttribute("x2", String(n.x)), _.setAttribute("y2", String(n.y)));
    const v = document.createElementNS(k, "path");
    v.setAttribute("d", `M ${S.x},${S.y} L ${n.x},${n.y}`), v.setAttribute("fill", "none"), v.setAttribute("stroke", "url(#anchorGradient)"), v.setAttribute("stroke-width", "2"), v.setAttribute("stroke-linecap", "round"), v.setAttribute("stroke-dasharray", "8 4"), v.setAttribute("opacity", "0.6"), t.appendChild(v);
    const A = document.createElementNS(k, "circle");
    A.setAttribute("cx", String(S.x)), A.setAttribute("cy", String(S.y)), A.setAttribute("r", "4"), A.setAttribute("fill", b), A.setAttribute("opacity", "0.9"), t.appendChild(A);
  }
  if (f) {
    if (m.length >= 2) {
      const _ = "M " + m.map((A) => `${A.x},${A.y}`).join(" L "), v = document.createElementNS(k, "path");
      v.setAttribute("d", _), v.setAttribute("fill", "none"), v.setAttribute("stroke", "url(#trailGradient)"), v.setAttribute("stroke-width", String(3 + L * 2)), v.setAttribute("stroke-linecap", "round"), v.setAttribute("stroke-linejoin", "round"), v.setAttribute("filter", "url(#trailBlur)"), t.appendChild(v);
    }
    m.forEach((_, v) => {
      const A = document.createElementNS(k, "circle");
      A.setAttribute("cx", String(_.x)), A.setAttribute("cy", String(_.y)), A.setAttribute("r", String(2 + v / m.length * 3)), A.setAttribute("fill", b), A.setAttribute("opacity", String(_.opacity * 0.5)), t.appendChild(A);
    });
    const S = document.createElementNS(k, "circle");
    if (S.setAttribute("cx", String(n.x)), S.setAttribute("cy", String(n.y)), S.setAttribute("r", "6"), S.setAttribute("fill", b), S.setAttribute("opacity", "0.8"), S.setAttribute("filter", "url(#trailBlur)"), t.appendChild(S), I > 50) {
      const _ = document.createElementNS(k, "line");
      _.setAttribute("x1", String(n.x)), _.setAttribute("y1", String(n.y)), _.setAttribute("x2", String(n.x + a.vx / I * 30)), _.setAttribute("y2", String(n.y + a.vy / I * 30)), _.setAttribute("stroke", b), _.setAttribute("stroke-width", "2"), _.setAttribute("stroke-linecap", "round"), _.setAttribute("opacity", String(L * 0.5)), t.appendChild(_);
    }
  }
}
var At = typeof HTMLElement < "u" ? HTMLElement : class {
}, wt = class extends At {
  _items = [];
  _isOpen = !1;
  _isClosing = !1;
  _position = {
    x: 0,
    y: 0
  };
  _hoveredIndex = -1;
  _flipState = {
    mode: "none",
    flipX: !1,
    flipY: !1,
    scaleX: 1,
    scaleY: 1,
    transform: "scale(1, 1)"
  };
  _pointerPosition = null;
  _centerTransparent = !0;
  _showTrailPath = !1;
  _showAnchorLine = !1;
  _positionHistory = [];
  _timestampHistory = [];
  _velocity = {
    vx: 0,
    vy: 0
  };
  _driftTraceSvg = null;
  _isDropTarget = !1;
  _springLoadTimer = null;
  _springLoadItemId = null;
  _springLoadDelay = 500;
  _navStack = [];
  _currentItems = [];
  _submenuEntryConfirmed = !1;
  _backDwellTimer = null;
  _centerSafeZone = 25;
  _backDwellDelay = 150;
  _backIndicatorEl = null;
  _backProgressRAF = null;
  _dragThroughVelocityThreshold = 200;
  _dragThroughDistanceThreshold = 0.7;
  _submenuRadiusStep = 60;
  _instantDragThrough = !1;
  _focusedIndex = -1;
  _keyboardActive = !1;
  _isLoading = !1;
  _loadingItemId = null;
  _loadError = null;
  _loadingIndicatorEl = null;
  _scrollBehavior = "close";
  _scrollCloseThreshold = 10;
  _initialScrollY = 0;
  _initialScrollX = 0;
  _documentPosition = {
    x: 0,
    y: 0
  };
  _savedBodyOverflow = "";
  _savedBodyPaddingRight = "";
  _variant = "slice";
  _hasRenderedOnce = !1;
  _frosted = !1;
  _isStatic = !1;
  _defaultOpen = !1;
  _config = { ...D };
  _pointerDownPos = null;
  _pointerDownTime = 0;
  _handlePointerMove = this._onPointerMove.bind(this);
  _handleClick = this._onClick.bind(this);
  _handlePointerDown = this._onPointerDown.bind(this);
  _handlePointerUp = this._onPointerUp.bind(this);
  _handleKeyDown = this._onKeyDown.bind(this);
  _handleDragOver = this._onDragOver.bind(this);
  _handleScroll = this._onScroll.bind(this);
  static get observedAttributes() {
    return [
      "radius",
      "inner-radius",
      "infinite-selection",
      "center-deadzone",
      "infinite-threshold",
      "edge-behavior",
      "show-trail-path",
      "show-anchor-line",
      "center-transparent",
      "instant-drag-through",
      "scroll-behavior",
      "scroll-threshold",
      "start-angle",
      "sweep-angle",
      "static",
      "default-open",
      "variant",
      "frosted"
    ];
  }
  constructor() {
    super(), this.attachShadow({ mode: "open" }), this._initStyles();
  }
  get items() {
    return this._items;
  }
  set items(t) {
    this._items = t, this._isOpen && !this._isClosing && this._render();
  }
  get isOpen() {
    return this._isOpen;
  }
  get isDropTarget() {
    return this._isDropTarget;
  }
  get isLoading() {
    return this._isLoading;
  }
  get submenuDepth() {
    return this._navStack.length;
  }
  open(t, e) {
    const i = {
      x: t,
      y: e
    }, n = {
      width: window.innerWidth,
      height: window.innerHeight
    }, r = G(i, this._config.radius, n);
    (this._config.edgeBehavior === "flip" || this._config.smartFlip) && (this._flipState = et(i, this._config.radius, r)), this._config.edgeBehavior === "shift" || this._config.edgeDetection ? this._position = {
      x: i.x + r.offset.x,
      y: i.y + r.offset.y
    } : this._position = i, this._isOpen = !0, this._hoveredIndex = -1, this._navStack = [], this._currentItems = [...this._items], this._submenuEntryConfirmed = !0, this._initialScrollX = window.scrollX, this._initialScrollY = window.scrollY, this._documentPosition = {
      x: this._position.x + this._initialScrollX,
      y: this._position.y + this._initialScrollY
    }, this._scrollBehavior === "lock" && this._lockScroll(), this._render(), this._addGlobalListeners(), this.dispatchEvent(new CustomEvent("ray-open", { detail: this._position }));
  }
  close() {
    if (this._defaultOpen && this._isStatic) {
      this._hoveredIndex = -1, this._focusedIndex = -1, this._keyboardActive = !1, this._navStack = [], this._currentItems = [...this._items], this._render();
      return;
    }
    const t = this.shadowRoot?.querySelector(".ray-menu-container"), e = () => {
      this._isOpen = !1, this._isClosing = !1, this._isDropTarget = !1, this._hoveredIndex = -1, this._focusedIndex = -1, this._keyboardActive = !1, this._isLoading = !1, this._loadingItemId = null, this._loadError = null, this._pointerPosition = null, this._positionHistory = [], this._timestampHistory = [], this._velocity = {
        vx: 0,
        vy: 0
      }, this._navStack = [], this._currentItems = [], this._hasRenderedOnce = !1, this._clearSpringLoad(), this._clearBackDwell(), this._removeBackIndicator(), this._removeLoadingIndicator(), this._clearContainer(), this._removeDriftTrace(), window.removeEventListener("dragover", this._handleDragOver), this._scrollBehavior === "lock" && this._unlockScroll();
    };
    this._removeGlobalListeners(), this._isClosing = !0, this._isDropTarget ? e() : t ? (t.setAttribute("data-closing", "true"), this.shadowRoot?.querySelectorAll(".ray-frost-wrapper").forEach((i) => i.setAttribute("data-closing", "true")), t.addEventListener("animationend", e, { once: !0 }), setTimeout(e, 200)) : e(), this.dispatchEvent(new CustomEvent("ray-close"));
  }
  toggle(t, e) {
    this._isOpen ? this.close() : this.open(t, e);
  }
  goBack() {
    return this._exitSubmenu();
  }
  goToRoot() {
    for (; this._navStack.length > 0; ) this._exitSubmenu();
  }
  openAsDropTarget(t, e) {
    this._isDropTarget = !0, this.open(t, e), window.addEventListener("dragover", this._handleDragOver);
  }
  updateHoverFromPoint(t, e) {
    if (!this._isOpen) return;
    this._pointerPosition = {
      x: t,
      y: e
    }, this._trackVelocity(), this._checkSubmenuEntryConfirmation(), this._checkDragThrough(), this._checkDragBack();
    const i = this._calculateHoveredIndex(this._pointerPosition);
    i !== this._hoveredIndex && (this._hoveredIndex = i, this._updateSelectionState(), this._handleSpringLoad());
  }
  dropOnHovered(t) {
    if (!this._isOpen || this._hoveredIndex < 0 || this._hoveredIndex >= this._currentItems.length)
      return this.close(), null;
    const e = this._currentItems[this._hoveredIndex];
    return e.disabled || e.selectable === !1 ? (this.close(), null) : (this.dispatchEvent(new CustomEvent("ray-drop", { detail: {
      item: e,
      data: t
    } })), e.onSelect?.(), this.dispatchEvent(new CustomEvent("ray-select", { detail: e })), this.close(), e);
  }
  cancelDrop() {
    this._clearSpringLoad(), this.close();
  }
  getHoveredItem() {
    return this._hoveredIndex >= 0 && this._hoveredIndex < this._currentItems.length ? this._currentItems[this._hoveredIndex] : null;
  }
  connectedCallback() {
    this.hasAttribute("static") && (this._isStatic = !0, this._updateStaticMode()), this.hasAttribute("default-open") && (this._defaultOpen = !0, requestAnimationFrame(() => {
      const t = this.getBoundingClientRect();
      this.open(t.left + t.width / 2, t.top + t.height / 2);
    })), this._render();
  }
  _updateStaticMode() {
    if (!this.shadowRoot) return;
    const t = this.shadowRoot.host;
    this._isStatic ? (t.style.position = "relative", t.style.width = "auto", t.style.height = "auto", t.style.top = "auto", t.style.left = "auto") : (t.style.position = "", t.style.width = "", t.style.height = "", t.style.top = "", t.style.left = "");
  }
  disconnectedCallback() {
    this._removeGlobalListeners();
  }
  attributeChangedCallback(t, e, i) {
    switch (t) {
      case "radius":
        this._config.radius = Number(i) || D.radius;
        break;
      case "inner-radius":
        this._config.innerRadius = Number(i) || D.innerRadius;
        break;
      case "infinite-selection":
        this._config.infiniteSelection = i !== null && i !== "false";
        break;
      case "center-deadzone":
        this._config.centerDeadzone = Number(i) || D.centerDeadzone;
        break;
      case "infinite-threshold":
        this._config.infiniteThreshold = Number(i) || D.infiniteThreshold;
        break;
      case "edge-behavior":
        this._config.edgeBehavior = i || D.edgeBehavior;
        break;
      case "show-trail-path":
        this._showTrailPath = i !== null && i !== "false";
        break;
      case "show-anchor-line":
        this._showAnchorLine = i !== null && i !== "false";
        break;
      case "center-transparent":
        this._centerTransparent = i !== "false";
        break;
      case "instant-drag-through":
        this._instantDragThrough = i !== null && i !== "false";
        break;
      case "scroll-behavior":
        i === "keep" || i === "lock" || i === "none" ? this._scrollBehavior = i : this._scrollBehavior = "close";
        break;
      case "scroll-threshold":
        this._scrollCloseThreshold = Number(i) || 10;
        break;
      case "start-angle":
        this._config.startAngle = i !== null ? Number(i) * Math.PI / 180 : D.startAngle;
        break;
      case "sweep-angle":
        this._config.sweepAngle = i !== null ? Number(i) * Math.PI / 180 : D.sweepAngle;
        break;
      case "static":
        this._isStatic = i !== null && i !== "false", this._updateStaticMode();
        break;
      case "default-open":
        this._defaultOpen = i !== null && i !== "false";
        break;
      case "variant":
        this._variant = i === "bubble" ? "bubble" : "slice";
        break;
      case "frosted":
        i === null || i === "false" ? this._frosted = !1 : i === "path" || i === "all" ? this._frosted = i : this._frosted = "menu";
        break;
    }
    this._isOpen && this._render();
  }
  _onPointerMove(t) {
    if (!this._isOpen) return;
    this._pointerPosition = {
      x: t.clientX,
      y: t.clientY
    };
    const e = this._calculateHoveredIndex(this._pointerPosition);
    this._keyboardActive && (this._keyboardActive = !1, this._focusedIndex = -1, this._setKeyboardActiveAttribute(!1)), e !== this._hoveredIndex && (this._hoveredIndex = e, this._updateSelectionState()), this._showTrailPath || this._showAnchorLine || this._isDropTarget ? (this._trackVelocity(), this._isDropTarget && (this._checkSubmenuEntryConfirmation(), this._checkDragThrough(), this._checkDragBack()), (this._showTrailPath || this._showAnchorLine) && this._updateDriftTrace()) : this._driftTraceSvg && this._removeDriftTrace();
  }
  _onDragOver(t) {
    !this._isOpen || !this._isDropTarget || this.updateHoverFromPoint(t.clientX, t.clientY);
  }
  _onClick(t) {
    if (this._isOpen) {
      if (C(this._position, {
        x: t.clientX,
        y: t.clientY
      }) < this._getCurrentInnerRadius()) {
        this._navStack.length > 0 ? this._exitSubmenu() : this.close();
        return;
      }
      if (this._hoveredIndex >= 0 && this._hoveredIndex < this._currentItems.length) {
        const e = this._currentItems[this._hoveredIndex];
        e.disabled || this._selectItem(e);
      } else this.close();
    }
  }
  _onPointerDown(t) {
    !this._isOpen || t.pointerType !== "touch" || (this._pointerDownPos = {
      x: t.clientX,
      y: t.clientY
    }, this._pointerDownTime = Date.now());
  }
  _onPointerUp(t) {
    if (!this._isOpen || t.pointerType !== "touch" || !this._pointerDownPos) return;
    const e = Date.now() - this._pointerDownTime, i = C(this._pointerDownPos, {
      x: t.clientX,
      y: t.clientY
    });
    this._pointerDownPos = null, i < 20 && e < 300 && this._onClick(t);
  }
  _onScroll() {
    if (!this._isOpen || this._scrollBehavior === "none" || this._scrollBehavior === "lock") return;
    const t = window.scrollX, e = window.scrollY;
    if (this._scrollBehavior === "close") {
      const i = Math.abs(t - this._initialScrollX), n = Math.abs(e - this._initialScrollY);
      (i > this._scrollCloseThreshold || n > this._scrollCloseThreshold) && this.close();
    } else if (this._scrollBehavior === "keep") {
      const i = this._documentPosition.x - t, n = this._documentPosition.y - e;
      if (this._position = {
        x: i,
        y: n
      }, this.shadowRoot) {
        const r = this.shadowRoot.querySelector(".ray-menu-container");
        r && (r.style.left = `${this._position.x}px`, r.style.top = `${this._position.y}px`);
      }
    }
  }
  _lockScroll() {
    const t = window.innerWidth - document.documentElement.clientWidth;
    this._savedBodyOverflow = document.body.style.overflow, this._savedBodyPaddingRight = document.body.style.paddingRight, document.body.style.overflow = "hidden", t > 0 && (document.body.style.paddingRight = `${t}px`);
  }
  _unlockScroll() {
    document.body.style.overflow = this._savedBodyOverflow, document.body.style.paddingRight = this._savedBodyPaddingRight, this._savedBodyOverflow = "", this._savedBodyPaddingRight = "";
  }
  _onKeyDown(t) {
    if (!this._isOpen) return;
    const e = this._currentItems.length;
    if (e !== 0)
      switch (t.key) {
        case "Escape":
          this.close(), t.preventDefault();
          break;
        case "ArrowLeft":
          this._activateKeyboardMode(), this._moveFocus(-1), t.preventDefault();
          break;
        case "ArrowRight":
          this._activateKeyboardMode(), this._moveFocus(1), t.preventDefault();
          break;
        case "ArrowUp":
          this._navStack.length > 0 ? this._exitSubmenu() : this.close(), t.preventDefault();
          break;
        case "ArrowDown":
        case "Enter":
        case " ":
          if (this._focusedIndex >= 0 && this._focusedIndex < e) {
            const i = this._currentItems[this._focusedIndex];
            i.disabled || this._selectItem(i);
          } else this._keyboardActive && e > 0 ? (this._focusedIndex = 0, this._updateSelectionState()) : this._activateKeyboardMode();
          t.preventDefault();
          break;
        case "Home":
          this._activateKeyboardMode(), this._focusedIndex = 0, this._updateSelectionState(), t.preventDefault();
          break;
        case "End":
          this._activateKeyboardMode(), this._focusedIndex = e - 1, this._updateSelectionState(), t.preventDefault();
          break;
        case "Backspace":
          this._navStack.length > 0 && this._exitSubmenu(), t.preventDefault();
          break;
        default:
          if (t.key >= "1" && t.key <= "9") {
            const i = parseInt(t.key, 10) - 1;
            if (i < e) {
              this._activateKeyboardMode(), this._focusedIndex = i;
              const n = this._currentItems[i];
              n.disabled || this._selectItem(n);
            }
            t.preventDefault();
          }
          break;
      }
  }
  _initStyles() {
    if (!this.shadowRoot) return;
    const t = document.createElement("style");
    t.textContent = st, this.shadowRoot.appendChild(t);
  }
  _addGlobalListeners() {
    window.addEventListener("pointermove", this._handlePointerMove), window.addEventListener("click", this._handleClick), window.addEventListener("pointerdown", this._handlePointerDown), window.addEventListener("pointerup", this._handlePointerUp), window.addEventListener("keydown", this._handleKeyDown), (this._scrollBehavior === "close" || this._scrollBehavior === "keep") && window.addEventListener("scroll", this._handleScroll, { passive: !0 });
  }
  _removeGlobalListeners() {
    window.removeEventListener("pointermove", this._handlePointerMove), window.removeEventListener("click", this._handleClick), window.removeEventListener("pointerdown", this._handlePointerDown), window.removeEventListener("pointerup", this._handlePointerUp), window.removeEventListener("keydown", this._handleKeyDown), window.removeEventListener("scroll", this._handleScroll);
  }
  _trackVelocity() {
    if (!this._pointerPosition) return;
    const t = Date.now();
    for (this._positionHistory.push({ ...this._pointerPosition }), this._timestampHistory.push(t); this._positionHistory.length > 20; )
      this._positionHistory.shift(), this._timestampHistory.shift();
    this._velocity = nt(this._positionHistory, this._timestampHistory);
  }
  _getCurrentRadius() {
    return this._variant === "bubble" ? this._config.radius : this._config.radius + this._navStack.length * this._submenuRadiusStep;
  }
  _getCurrentInnerRadius() {
    return this._variant === "bubble" ? this._config.innerRadius : this._navStack.length === 0 ? this._config.innerRadius : this._config.radius + (this._navStack.length - 1) * this._submenuRadiusStep;
  }
  _calculateHoveredIndex(t) {
    if (this._variant === "bubble") return this._calculateBubbleHoveredIndex(t);
    const e = C(this._position, t), i = this._getCurrentInnerRadius(), n = this._getCurrentRadius();
    if (e < (this._config.infiniteSelection ? Math.max(this._config.centerDeadzone, i) : i) || !this._config.infiniteSelection && e > n * 1.5 || this._config.infiniteSelection && this._config.infiniteThreshold > 0 && e > this._config.infiniteThreshold) return -1;
    let r = R(this._position, t);
    r = this._adjustAngleForFlip(r);
    const s = T(this._currentItems.length, this._config.startAngle, this._config.sweepAngle);
    return O(r, s);
  }
  _adjustAngleForFlip(t) {
    let e = t;
    return this._flipState.flipX && (e = Math.PI - e), this._flipState.flipY && (e = -e), e;
  }
  _svgToScreen(t) {
    const e = this._config.radius + 20;
    return {
      x: this._position.x + (t.x - e),
      y: this._position.y + (t.y - e)
    };
  }
  _calculateBubbleHoveredIndex(t) {
    if (this._navStack.length === 0) return this._calculateRootBubbleHoveredIndex(t);
    const e = this._navStack[this._navStack.length - 1];
    if (!e.parentCenter || !e.submenuAngles) return -1;
    const i = this._svgToScreen(e.parentCenter), n = C(this._position, t);
    return n >= this._config.innerRadius && n <= this._config.radius * 1.3 && n < C(i, t) ? (this._handleBubbleLevelChange(), -1) : n < this._config.innerRadius || this._config.infiniteSelection && this._config.infiniteThreshold > 0 && C(i, t) > this._config.infiniteThreshold ? -1 : O(R(i, t), e.submenuAngles);
  }
  _calculateRootBubbleHoveredIndex(t) {
    const e = C(this._position, t);
    if (e < (this._config.infiniteSelection ? Math.max(this._config.centerDeadzone, this._config.innerRadius) : this._config.innerRadius) || !this._config.infiniteSelection && e > this._config.radius * 1.5 || this._config.infiniteSelection && this._config.infiniteThreshold > 0 && e > this._config.infiniteThreshold) return -1;
    let i = R(this._position, t);
    i = this._adjustAngleForFlip(i);
    const n = T((this._navStack.length > 0 ? this._navStack[0].items : this._currentItems).length, this._config.startAngle, this._config.sweepAngle);
    return O(i, n);
  }
  _handleBubbleLevelChange() {
    for (; this._navStack.length > 0; ) this._exitSubmenu();
  }
  _selectItem(t) {
    const e = t.children && t.children.length > 0, i = typeof t.loadChildren == "function";
    if (e || i) {
      const n = this._pointerPosition ? R(this._position, this._pointerPosition) : this._config.startAngle;
      this._enterSubmenu(t, n, !0);
      return;
    }
    t.selectable !== !1 && (t.onSelect?.(), this.dispatchEvent(new CustomEvent("ray-select", { detail: t })), this.close());
  }
  _clearSpringLoad() {
    this._springLoadTimer !== null && (window.clearTimeout(this._springLoadTimer), this._springLoadTimer = null), this._springLoadItemId = null;
  }
  async _enterSubmenu(t, e, i = !1) {
    const n = t.children && t.children.length > 0, r = typeof t.loadChildren == "function";
    if (!(!n && !r)) {
      if (!n && r) {
        await this._loadChildrenAsync(t, e, i);
        return;
      }
      this._performSubmenuEntry(t, e, i);
    }
  }
  async _loadChildrenAsync(t, e, i) {
    if (t.loadChildren) {
      this._isLoading = !0, this._loadingItemId = t.id, this._loadError = null, this._showLoadingIndicator(t), this.dispatchEvent(new CustomEvent("ray-load-start", { detail: t }));
      try {
        const n = await t.loadChildren();
        if (!this._isOpen || this._loadingItemId !== t.id) return;
        t.children = n, this._isLoading = !1, this._loadingItemId = null, this._removeLoadingIndicator(), this.dispatchEvent(new CustomEvent("ray-load-complete", { detail: t })), n.length > 0 && this._performSubmenuEntry(t, e, i);
      } catch (n) {
        if (!this._isOpen || this._loadingItemId !== t.id) return;
        this._isLoading = !1, this._loadingItemId = null, this._loadError = n instanceof Error ? n : new Error(String(n)), this._showErrorIndicator(this._loadError), this.dispatchEvent(new CustomEvent("ray-load-error", { detail: {
          item: t,
          error: this._loadError
        } })), setTimeout(() => {
          this._loadError && (this._loadError = null, this._removeLoadingIndicator());
        }, 2e3);
      }
    }
  }
  _performSubmenuEntry(t, e, i) {
    if (!t.children?.length) return;
    const n = {
      item: t,
      entryAngle: e,
      items: [...this._currentItems]
    };
    if (this._variant === "bubble") {
      const r = this._config.radius + 20, s = this._config.radius * 0.72, a = this._currentItems.findIndex((u) => u.id === t.id);
      let o, l;
      if (this._navStack.length > 0 && this._navStack[this._navStack.length - 1].parentCenter) {
        const u = this._navStack[this._navStack.length - 1], b = u.submenuAngles || [];
        l = a >= 0 && a < b.length ? b[a] : e;
        const h = u.submenuRadius || 60;
        o = E(u.parentCenter, {
          angle: l,
          distance: h
        });
      } else {
        const u = T(this._currentItems.length, this._config.startAngle, this._config.sweepAngle);
        l = a >= 0 ? u[a] : e, o = E({
          x: r,
          y: r
        }, {
          angle: l,
          distance: s
        });
      }
      const d = Math.pow(0.92, this._navStack.length), p = Math.max(s * 1.1 * d, 65), c = yt(this._svgToScreen(o), l, t.children.length, p, {
        width: window.innerWidth,
        height: window.innerHeight
      }), f = mt(o, c, t.children.length, p);
      n.parentCenter = o, n.submenuRadius = p, n.submenuAngles = f.angles;
    }
    this._navStack.push(n), this._currentItems = t.children, this._hoveredIndex = -1, this._focusedIndex = this._keyboardActive ? 0 : -1, this._submenuEntryConfirmed = i, this._clearSpringLoad(), this._clearBackDwell(), this._render(), this.dispatchEvent(new CustomEvent("ray-submenu-enter", { detail: {
      item: t,
      depth: this._navStack.length
    } }));
  }
  _exitSubmenu() {
    if (this._navStack.length === 0) return !1;
    const t = this._navStack.pop();
    return this._currentItems = t.items, this._hoveredIndex = -1, this._focusedIndex = this._keyboardActive ? this._currentItems.findIndex((e) => e.id === t.item.id) : -1, this._clearSpringLoad(), this._render(), this.dispatchEvent(new CustomEvent("ray-submenu-exit", { detail: {
      item: t.item,
      depth: this._navStack.length
    } })), !0;
  }
  _checkDragThrough() {
    if (!this._instantDragThrough || !this._pointerPosition || this._hoveredIndex < 0) return;
    const t = this._currentItems[this._hoveredIndex], e = t?.children && t.children.length > 0, i = typeof t?.loadChildren == "function";
    if (!e && !i) return;
    const n = C(this._position, this._pointerPosition), r = this._getCurrentRadius(), s = R(this._position, this._pointerPosition), a = this._velocity.vx * Math.cos(s) + this._velocity.vy * Math.sin(s) > this._dragThroughVelocityThreshold, o = n > r * this._dragThroughDistanceThreshold;
    a && o && this._enterSubmenu(t, s);
  }
  _checkSubmenuEntryConfirmation() {
    if (this._submenuEntryConfirmed || this._navStack.length === 0 || !this._pointerPosition) return;
    const t = C(this._position, this._pointerPosition), e = this._getCurrentInnerRadius(), i = this._getCurrentRadius();
    t >= e && t <= i * 1.2 && (this._submenuEntryConfirmed = !0);
  }
  _clearBackDwell() {
    this._backDwellTimer !== null && (window.clearTimeout(this._backDwellTimer), this._backDwellTimer = null), this._backProgressRAF !== null && (cancelAnimationFrame(this._backProgressRAF), this._backProgressRAF = null), this._updateBackIndicator(!1);
  }
  _checkDragBack() {
    if (!this._pointerPosition || this._navStack.length === 0 || !this._submenuEntryConfirmed) return;
    const t = C(this._position, this._pointerPosition), e = this._config.innerRadius;
    if (t < this._centerSafeZone) {
      this._clearBackDwell();
      return;
    }
    t < e && t >= this._centerSafeZone ? (this._updateBackIndicator(!0), this._backDwellTimer === null && (this._backDwellTimer = window.setTimeout(() => {
      this._backDwellTimer = null, this._exitSubmenu();
    }, this._backDwellDelay))) : this._clearBackDwell();
  }
  _handleSpringLoad() {
    const t = this.getHoveredItem();
    (!t || t.id !== this._springLoadItemId) && this._clearSpringLoad();
    const e = t?.children && t.children.length > 0, i = typeof t?.loadChildren == "function";
    (e || i) && t && t.id !== this._springLoadItemId && (this._springLoadItemId = t.id, this._springLoadTimer = window.setTimeout(() => {
      const n = R(this._position, this._pointerPosition);
      this._enterSubmenu(t, n, !0);
    }, this._springLoadDelay));
  }
  _createBackIndicator(t) {
    if (this._navStack.length === 0) {
      this._removeBackIndicator();
      return;
    }
    const e = pt(this._config.innerRadius, this._centerSafeZone);
    t.appendChild(e), this._backIndicatorEl = e;
  }
  _updateBackIndicator(t) {
    this._backIndicatorEl && this._backIndicatorEl.setAttribute("data-active", String(t));
  }
  _removeBackIndicator() {
    this._backIndicatorEl && (this._backIndicatorEl.remove(), this._backIndicatorEl = null);
  }
  _showLoadingIndicator(t) {
    if (this._removeLoadingIndicator(), !this.shadowRoot) return;
    const e = this.shadowRoot.querySelector(".ray-menu-container");
    if (!e) return;
    e.querySelectorAll(".ray-menu-label").forEach((s) => {
      const a = parseInt(s.getAttribute("data-index") || "-1", 10);
      if (a >= 0 && this._currentItems[a]?.id === t.id) {
        s.setAttribute("data-loading", "true");
        const o = document.createElement("span");
        o.className = "ray-menu-label-spinner", s.appendChild(o);
      }
    });
    const i = document.createElement("div");
    i.className = "ray-menu-loading-indicator", i.setAttribute("role", "status"), i.setAttribute("aria-live", "polite");
    const n = document.createElement("div");
    n.className = "ray-menu-loading-spinner";
    const r = document.createElement("div");
    r.className = "ray-menu-loading-text", r.textContent = "Loading...", i.appendChild(n), i.appendChild(r), e.appendChild(i), this._loadingIndicatorEl = i;
  }
  _showErrorIndicator(t) {
    if (this._removeLoadingIndicator(), !this.shadowRoot) return;
    const e = this.shadowRoot.querySelector(".ray-menu-container");
    if (!e) return;
    const i = document.createElement("div");
    i.className = "ray-menu-error-indicator";
    const n = document.createElement("div");
    n.className = "ray-menu-error-icon", n.textContent = "⚠";
    const r = document.createElement("div");
    r.className = "ray-menu-error-text", r.textContent = t.message || "Failed to load", i.appendChild(n), i.appendChild(r), e.appendChild(i), this._loadingIndicatorEl = i;
  }
  _removeLoadingIndicator() {
    this._loadingIndicatorEl && (this._loadingIndicatorEl.remove(), this._loadingIndicatorEl = null), this.shadowRoot && this.shadowRoot.querySelectorAll('.ray-menu-label[data-loading="true"]').forEach((t) => {
      t.removeAttribute("data-loading");
      const e = t.querySelector(".ray-menu-label-spinner");
      e && e.remove();
    });
  }
  _clearContainer() {
    if (!this.shadowRoot) return;
    this.shadowRoot.querySelectorAll(".ray-frost-wrapper").forEach((e) => e.remove());
    const t = this.shadowRoot.querySelector(".ray-menu-container");
    t && t.remove();
  }
  _activateKeyboardMode() {
    this._keyboardActive || (this._keyboardActive = !0, this._setKeyboardActiveAttribute(!0), this._focusedIndex < 0 && (this._focusedIndex = 0), this._updateSelectionState());
  }
  _moveFocus(t) {
    const e = this._currentItems.length;
    if (e === 0) return;
    let i = this._focusedIndex, n = 0;
    do
      i = (i + t + e) % e, n++;
    while (this._currentItems[i]?.disabled && n < e);
    i !== this._focusedIndex && (this._focusedIndex = i, this._updateSelectionState());
  }
  _setKeyboardActiveAttribute(t) {
    if (!this.shadowRoot) return;
    const e = this.shadowRoot.querySelector(".ray-menu-container");
    e && e.setAttribute("data-keyboard-active", String(t));
  }
  _updateSelectionState() {
    if (!this.shadowRoot) return;
    const t = this._variant === "bubble" && this._navStack.length > 0, e = t ? String(this._navStack.length) : null, i = this.shadowRoot.querySelectorAll(".ray-menu-arc, .ray-menu-bubble");
    let n = 0;
    i.forEach((l) => {
      const d = l.getAttribute("data-level"), p = l.getAttribute("data-dimmed") === "true";
      if (t && d !== e || p) return;
      const c = n++, f = c === this._hoveredIndex, u = c === this._focusedIndex && this._keyboardActive, b = this._currentItems[c];
      l.setAttribute("data-hovered", String(f)), l.setAttribute("data-focused", String(u)), l.setAttribute("data-disabled", String(!!b?.disabled));
    });
    const r = this.shadowRoot.querySelectorAll(".ray-menu-label");
    let s = "", a = 0;
    r.forEach((l) => {
      const d = l.getAttribute("data-level"), p = l.getAttribute("data-dimmed") === "true";
      if (t && d !== null && d !== e || p) return;
      const c = a++, f = c === this._hoveredIndex, u = c === this._focusedIndex && this._keyboardActive, b = f || u;
      l.setAttribute("data-hovered", String(f)), l.setAttribute("data-focused", String(u)), l.setAttribute("aria-current", String(b)), b && (s = l.id);
    });
    const o = this.shadowRoot.querySelector(".ray-menu-container");
    o && (s ? o.setAttribute("aria-activedescendant", s) : o.removeAttribute("aria-activedescendant"));
  }
  _render() {
    if (!this.shadowRoot || (this._clearContainer(), !this._isOpen || this._currentItems.length === 0)) return;
    const t = this._variant === "bubble" && this._navStack.length > 0, e = t ? this._config.radius : this._getCurrentRadius(), i = t ? this._config.innerRadius : this._getCurrentInnerRadius(), n = T(this._currentItems.length, this._config.startAngle, this._config.sweepAngle), r = document.createElement("div");
    r.className = "ray-menu-container", r.setAttribute("role", "menu"), r.setAttribute("aria-label", "Menu"), r.style.left = `${this._position.x}px`, r.style.top = `${this._position.y}px`, r.style.setProperty("--ray-flip-transform", this._flipState.transform), this._hasRenderedOnce && (r.style.animation = "none", r.style.opacity = "1"), this._hasRenderedOnce = !0, this._isDropTarget && r.setAttribute("data-drop-target", "true"), this._keyboardActive && r.setAttribute("data-keyboard-active", "true");
    const s = dt(e, this._isDropTarget), a = e + 20;
    if (t && (s.style.overflow = "visible"), this._variant !== "bubble" && (s.appendChild(ht(e, this._config.startAngle, this._config.sweepAngle)), s.appendChild(ut(e, i, this._centerTransparent, this._config.startAngle, this._config.sweepAngle))), this._variant === "bubble") if (this._navStack.length > 0) {
      _t(s, r, this._navStack, this._config, a);
      const o = this._navStack[this._navStack.length - 1];
      if (o.parentCenter && o.submenuAngles) {
        const l = o.submenuRadius || 60, d = Math.min(l * 0.38, 30), p = E(o.parentCenter, {
          angle: o.entryAngle,
          distance: l * 0.5
        });
        s.appendChild(Z(o.parentCenter.x, o.parentCenter.y, p.x, p.y)), this._currentItems.forEach((c, f) => {
          const u = o.submenuAngles[f], b = E(o.parentCenter, {
            angle: u,
            distance: l
          }), h = document.createElementNS("http://www.w3.org/2000/svg", "circle");
          h.setAttribute("class", "ray-menu-bubble"), h.setAttribute("cx", String(b.x)), h.setAttribute("cy", String(b.y)), h.setAttribute("r", String(d));
          const g = f === this._hoveredIndex, x = f === this._focusedIndex && this._keyboardActive;
          h.setAttribute("data-hovered", String(g || x)), h.setAttribute("data-disabled", String(c.disabled || !1)), h.setAttribute("data-index", String(f)), h.setAttribute("data-submenu", "true"), h.setAttribute("data-level", String(this._navStack.length)), s.appendChild(h);
          const M = b.x - a, P = b.y - a, m = document.createElement("div");
          if (m.className = "ray-menu-label ray-menu-bubble-label", m.id = `ray-menu-item-${f}`, m.style.left = `${M}px`, m.style.top = `${P}px`, m.setAttribute("role", "menuitem"), c.disabled && m.setAttribute("aria-disabled", "true"), m.setAttribute("data-hovered", String(g)), m.setAttribute("data-focused", String(x)), m.setAttribute("data-disabled", String(c.disabled || !1)), m.setAttribute("data-index", String(f)), c.icon) {
            const y = document.createElement("span");
            y.className = "ray-menu-bubble-icon", y.textContent = c.icon, m.appendChild(y);
          }
          const I = document.createElement("span");
          I.className = "ray-menu-bubble-text", I.textContent = c.label, m.appendChild(I);
          const L = c.children && c.children.length > 0, N = typeof c.loadChildren == "function";
          if (L || N) {
            const y = document.createElement("span");
            y.className = "ray-menu-submenu-indicator", y.setAttribute("aria-hidden", "true"), y.textContent = "▸", m.appendChild(y);
          }
          r.appendChild(m);
        });
      }
    } else {
      const o = e * 0.72, l = this._currentItems.length, d = Math.min(o * Math.sin(Math.PI / Math.max(l, 1)) * 0.85, (e - i) / 2), p = Math.min(d, 48);
      this._currentItems.forEach((c, f) => {
        const u = n[f], b = f === this._hoveredIndex, h = f === this._focusedIndex && this._keyboardActive, g = U(a, a, u, o, p, b || h, c.disabled || !1, f);
        s.appendChild(g);
        const x = j({
          item: c,
          angle: u,
          innerRadius: i,
          outerRadius: e,
          isHovered: b,
          isFocused: h,
          isDropTarget: this._isDropTarget,
          index: f,
          showKeyHint: !0
        });
        r.appendChild(x);
      });
    }
    else
      gt(s, this._navStack, this._config, this._submenuRadiusStep, e), this._currentItems.forEach((o, l) => {
        const d = n[l], p = l === this._hoveredIndex, c = l === this._focusedIndex && this._keyboardActive, f = this._config.sweepAngle / this._currentItems.length, u = 0.05, b = d - f / 2 + u / 2, h = d + f / 2 - u / 2, g = ft(e + 20, e + 20, i, e, b, h, p || c, o.disabled || !1, l);
        s.appendChild(g);
        const x = bt({
          item: o,
          angle: d,
          innerRadius: i,
          outerRadius: e,
          isHovered: p,
          isFocused: c,
          isDropTarget: this._isDropTarget,
          index: l,
          showKeyHint: !0
        });
        r.appendChild(x);
      });
    if (r.appendChild(s), this._createBackIndicator(r), this.shadowRoot.appendChild(r), this._frosted) {
      const o = e * 2 + 40, l = lt(s, {
        left: this._position.x - o / 2,
        top: this._position.y - o / 2,
        width: o,
        height: o
      }, this._frosted);
      this.shadowRoot.insertBefore(l, r);
    }
  }
  _removeDriftTrace() {
    this._driftTraceSvg && (this._driftTraceSvg.remove(), this._driftTraceSvg = null);
  }
  _updateDriftTrace() {
    !this.shadowRoot || !this._pointerPosition || (this._driftTraceSvg || (this._driftTraceSvg = xt(), this.shadowRoot.appendChild(this._driftTraceSvg)), St(this._driftTraceSvg, {
      menuPosition: this._position,
      pointerPosition: this._pointerPosition,
      positionHistory: this._positionHistory,
      timestampHistory: this._timestampHistory,
      velocity: this._velocity,
      currentRadius: this._getCurrentRadius(),
      hoveredIndex: this._hoveredIndex,
      itemCount: this._currentItems.length,
      startAngle: this._config.startAngle,
      sweepAngle: this._config.sweepAngle,
      showTrailPath: this._showTrailPath,
      showAnchorLine: this._showAnchorLine
    }));
  }
};
typeof customElements < "u" && !customElements.get("ray-menu") && customElements.define("ray-menu", wt);
export {
  D as DEFAULT_CONFIG,
  it as DEFAULT_DRIFT,
  tt as DEFAULT_FLIP_CONFIG,
  X as DEFAULT_SPRING,
  wt as RayMenu,
  Rt as adjustAnglesForFlip,
  z as angleDifference,
  R as angleFromCenter,
  Nt as applyDrift,
  Et as calculateAngularOffset,
  Pt as calculateFlipState,
  et as calculateSmartFlip,
  nt as calculateVelocity,
  Mt as clampToViewport,
  G as detectEdgeConstraints,
  C as distance,
  T as distributeAngles,
  Ft as ease,
  rt as generateTraceTrail,
  V as getAvailableSpace,
  O as getClosestItemIndex,
  Dt as getFlipRotationAdjustment,
  F as getFlipStateFromMode,
  Lt as getOptimalArcDirection,
  Tt as getSubmenuPosition,
  Ct as isAngleInSector,
  $t as isSpringSettled,
  q as lerp,
  Ot as lerpPoint,
  H as normalizeAngle,
  Q as normalizeAngleSigned,
  Y as springStep,
  Bt as springStep2D,
  E as toCartesian,
  J as toDegrees,
  It as toPolar,
  kt as toRadians
};
