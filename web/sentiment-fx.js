// sentiment-fx.js: particulas 2D del ambiente emocional de Sentiment. Una sola capa (canvas) detras de las tarjetas y de Simi:
// cada emocion tiene su propio clima (confeti dorado, anillos, destellos, gotas, parpadeo, brasas, burbujas, polvo) y `burst()` lanza
// una rafaga desde Simi cuando Simi reacciona a una nota del celular.
//
//   const fx = createMoodFx(canvas);
//   fx.setEmotion('confetti', '#ffd24a');  fx.setOrigin(x, y, r);  fx.burst();  fx.start(); fx.stop(); fx.dispose();
// El primer argumento es el clima (confetti, ring, spark, drop, flicker, ember, bubble o dust); cada emocion trae el suyo en EMOTIONS[id].fx.
// Con prefers-reduced-motion no dibuja nada.
// Colores: el de cada emocion llega con setEmotion (colorimetria de datos, no cambia con el modo); los propios del clima (confeti, chispa
// clara, brasa, reflejo de burbuja) salen de tokens y se vuelven a leer al cambiar de tema o de modo (onModeChange; dispose() lo suelta).
import { token, onModeChange } from './theme-tokens.js';
import { EMOTIONS } from './sentiment-data.js';

const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);
const MAX = 320;

export function createMoodFx(canvas) {
  const ctx = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!ctx || reduced) return { setEmotion() {}, setOrigin() {}, burst() {}, start() {}, stop() {}, resize() {}, dispose() {} };

  let W = 0, H = 0, raf = 0, last = 0, acc = 0, type = 'dust', color = EMOTIONS.neutral.color, t = 0;
  // tonos propios: confeti (tres emociones + rosa y claro del tema), chispa clara, brasa y reflejo
  let tones = null;
  const readTones = () => {
    const light = token('--ink-strong');
    tones = { confetti: [EMOTIONS.alegria.color, EMOTIONS.confianza.color, EMOTIONS.sorpresa.color, token('--iri-pink'), light], spark: light, ember: token('--accent-2'), hi: token('--hi') };
  };
  readTones();
  const offMode = onModeChange(readTones);
  let origin = { x: 0, y: 0, r: 120 };
  let vig = 0;   // viñeta de miedo / enojo (0..1), se acerca a su objetivo
  const parts = [];

  function resize() {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio || 1, 2);
    W = r.width; H = r.height;
    canvas.width = Math.max(1, Math.round(W * dpr)); canvas.height = Math.max(1, Math.round(H * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // cada tipo sabe nacer (spawn) y moverse (step devuelve false cuando muere) y dibujarse (draw)
  const kinds = {
    confetti: {
      rate: 16,
      spawn: (o) => ({ x: o ? o.x : rnd(0, W), y: o ? o.y : -10, vx: o ? rnd(-260, 260) : rnd(-18, 18), vy: o ? rnd(-420, -80) : rnd(40, 110), w: rnd(6, 12), h: rnd(3, 6), a: rnd(0, TAU), va: rnd(-6, 6), life: o ? rnd(1.6, 2.6) : rnd(6, 9), age: 0, c: tones.confetti[(Math.random() * 5) | 0], g: o ? 380 : 0 }),
      step: (p, dt) => { p.vy += p.g * dt; p.vx *= o99(dt); p.x += (p.vx + Math.sin(p.age * 2 + p.a) * 24) * dt; p.y += p.vy * dt; p.a += p.va * dt; },
      draw: (p, al) => { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.scale(1, Math.cos(p.a * 1.3)); ctx.globalAlpha = al; ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore(); },
    },
    ring: {
      rate: 1.3,
      spawn: (o) => ({ x: o ? o.x : origin.x, y: o ? o.y : origin.y, vx: 0, vy: 0, r0: origin.r * 0.7, grow: rnd(120, 190), life: 2.6, age: 0, c: color }),
      step: (p) => { p.r0 += 0; },
      draw: (p, al) => { const r = p.r0 + p.grow * p.age; ctx.globalAlpha = al * 0.55; ctx.strokeStyle = p.c; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.stroke(); },
    },
    spark: {
      rate: 3,
      spawn: (o) => { const a = rnd(0, TAU), s = o ? rnd(280, 720) : 0; return { x: o ? o.x : rnd(0, W), y: o ? o.y : rnd(0, H), vx: Math.cos(a) * s, vy: Math.sin(a) * s, a, len: o ? rnd(18, 46) : rnd(8, 16), life: o ? rnd(.5, .9) : rnd(.9, 1.5), age: 0, c: Math.random() < .4 ? tones.spark : color }; },
      step: (p, dt) => { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= o99(dt, 3); p.vy *= o99(dt, 3); },
      draw: (p, al) => { ctx.globalAlpha = al; ctx.strokeStyle = p.c; ctx.lineWidth = 3; ctx.lineCap = 'round'; const k = p.vx || p.vy ? 1 : 0; ctx.beginPath();
        if (k) { const m = Math.hypot(p.vx, p.vy) || 1; ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx / m * p.len, p.y - p.vy / m * p.len); }
        else { ctx.moveTo(p.x - p.len / 2, p.y); ctx.lineTo(p.x + p.len / 2, p.y); ctx.moveTo(p.x, p.y - p.len / 2); ctx.lineTo(p.x, p.y + p.len / 2); }
        ctx.stroke(); },
    },
    drop: {
      rate: 26,
      spawn: (o) => ({ x: o ? o.x + rnd(-origin.r, origin.r) : rnd(0, W), y: o ? o.y - origin.r : -20, vx: -14, vy: rnd(260, 480), len: rnd(14, 30), life: 4, age: 0, c: color }),
      step: (p, dt) => { p.x += p.vx * dt; p.y += p.vy * dt; if (p.y > H + 30) p.age = p.life; },
      draw: (p, al) => { ctx.globalAlpha = al * 0.7; ctx.strokeStyle = p.c; ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + 3, p.y - p.len); ctx.stroke(); },
    },
    flicker: {
      rate: 22,
      spawn: (o) => ({ x: o ? o.x + rnd(-origin.r, origin.r) : rnd(0, W), y: o ? o.y + rnd(-origin.r, origin.r) : rnd(0, H), vx: rnd(-30, 30), vy: rnd(-30, 30), r: rnd(2, 6), life: rnd(.4, 1.1), age: 0, c: color, ph: rnd(0, TAU) }),
      step: (p, dt) => { p.x += (p.vx + rnd(-90, 90)) * dt; p.y += (p.vy + rnd(-90, 90)) * dt; },
      draw: (p, al) => { ctx.globalAlpha = al * (0.4 + 0.6 * Math.abs(Math.sin(p.age * 20 + p.ph))); ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill(); },
    },
    ember: {
      rate: 34,
      spawn: (o) => ({ x: o ? o.x + rnd(-origin.r, origin.r) : rnd(0, W), y: o ? o.y + origin.r * .6 : H + 10, vx: rnd(-40, 40), vy: o ? rnd(-520, -200) : rnd(-260, -90), r: rnd(2, 5), life: rnd(1.2, 2.4), age: 0, c: Math.random() < .5 ? color : tones.ember, ph: rnd(0, TAU) }),
      step: (p, dt) => { p.x += (p.vx + Math.sin(p.age * 7 + p.ph) * 50) * dt; p.y += p.vy * dt; },
      draw: (p, al) => { ctx.globalAlpha = al; ctx.fillStyle = p.c; ctx.shadowColor = p.c; ctx.shadowBlur = 12; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill(); ctx.shadowBlur = 0; },
    },
    bubble: {
      rate: 8,
      spawn: (o) => ({ x: o ? o.x + rnd(-origin.r, origin.r) : rnd(0, W), y: o ? o.y + origin.r * .5 : H + 20, vx: rnd(-12, 12), vy: rnd(-90, -40), r: rnd(6, 20), life: rnd(3, 5.5), age: 0, c: color, ph: rnd(0, TAU) }),
      step: (p, dt) => { p.x += (p.vx + Math.sin(p.age * 2.4 + p.ph) * 22) * dt; p.y += p.vy * dt; },
      draw: (p, al) => { ctx.globalAlpha = al * .8; ctx.strokeStyle = p.c; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.stroke();
        ctx.globalAlpha = al * .5; ctx.fillStyle = tones.hi; ctx.beginPath(); ctx.arc(p.x - p.r * .35, p.y - p.r * .35, p.r * .18, 0, TAU); ctx.fill(); },
    },
    dust: {
      rate: 5,
      spawn: (o) => ({ x: o ? o.x + rnd(-origin.r, origin.r) : rnd(0, W), y: o ? o.y + rnd(-origin.r, origin.r) : rnd(0, H), vx: rnd(-8, 8), vy: rnd(-14, -3), r: rnd(1.2, 3), life: rnd(5, 9), age: 0, c: color }),
      step: (p, dt) => { p.x += p.vx * dt; p.y += p.vy * dt; },
      draw: (p, al) => { ctx.globalAlpha = al * .5; ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill(); },
    },
  };
  // amortiguamiento por segundo independiente del fps
  function o99(dt, k = 1.2) { return Math.exp(-k * dt); }

  const spawn = (o) => {
    if (parts.length >= MAX) parts.shift();
    const p = kinds[type].spawn(o); p.kind = type; parts.push(p);
  };

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now; t += dt;
    ctx.clearRect(0, 0, W, H);
    // viñeta del clima (miedo palpita, enojo late mas rapido y rojo)
    const vigTarget = type === 'flicker' ? 0.5 + 0.5 * Math.sin(t * 3) : type === 'ember' ? 0.4 + 0.6 * Math.abs(Math.sin(t * 2.2)) : 0;
    vig += (vigTarget - vig) * Math.min(1, dt * 4);
    if (vig > 0.02) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .35, W / 2, H / 2, Math.hypot(W, H) * .6);
      g.addColorStop(0, 'transparent'); g.addColorStop(1, color);
      ctx.globalAlpha = vig * 0.22; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
    }
    acc += dt * kinds[type].rate;
    while (acc >= 1) { acc -= 1; spawn(null); }
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.age += dt;
      if (p.age >= p.life) { parts.splice(i, 1); continue; }
      const k = kinds[p.kind];
      k.step(p, dt);
      const u = p.age / p.life;
      k.draw(p, Math.min(1, u * 8) * (1 - u * u));
    }
    ctx.globalAlpha = 1;
  }

  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();
  return {
    resize,
    setEmotion(id, c) { type = kinds[id] ? id : 'dust'; color = c || color; },
    setOrigin(x, y, r) { origin = { x, y, r: r || origin.r }; },
    burst() { const n = type === 'confetti' ? 70 : type === 'spark' ? 46 : type === 'ring' ? 3 : 26; for (let i = 0; i < n; i++) spawn({ x: origin.x, y: origin.y }); },
    start() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } },
    stop() { cancelAnimationFrame(raf); raf = 0; parts.length = 0; ctx.clearRect(0, 0, W, H); },
    dispose() { this.stop(); ro.disconnect(); offMode(); },
  };
}
