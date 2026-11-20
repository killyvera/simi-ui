// icon3d.js: iconos SVG de trazo (Tabler outline) convertidos a piezas 3D con three.js. SVGLoader lee los trazos y cada uno
// se vuelve un tubo redondo (TubeGeometry) con esferas en las uniones, asi el icono queda como una pieza de plastico brillante.
// Un solo canvas para todos: cada icono se dibuja con scissor en el rectangulo de su hueco (sin un contexto WebGL por icono).
//
//   const icons = createIcons3D(canvas, [{ el, name: 'chart-bar', color: '#5ee0b5', hover: () => bool }]);
//   icons.ready (Promise: cargaron los SVG)   icons.start(intro?) / icons.stop() / icons.pulse(i)
// Un hueco puede ser un icono que cambia de forma: { el, names: ['mood-happy', 'mood-sad'], colors: ['#ffd24a', '#6c8cff'], every: 2.4 }
// (cada `every` segundos se aplasta, cambia de pieza y de color). icons.setFace(i, k) lo lleva a la k-esima forma; con `every: 0` solo cambia asi.
// Colores: sin `color(s)` el icono toma --accent; un color puede ser un valor ('#ffd24a', datos) o el nombre de un token ('--sec-sentiment').
// Los tokens (acento, luces --icon3d-*) se vuelven a leer al cambiar de tema o de modo (onModeChange); dispose() suelta el aviso.
import * as THREE from 'three';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { FOLLOW_POINTER, homeFps } from './ui-mode.js';
import { drawThisFrame } from './frame-gate.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getText } from './assets.js';
import { token, tokenNumber, onModeChange } from './theme-tokens.js';

const SRC = (name) => `https://cdn.jsdelivr.net/npm/@tabler/icons@3.49.0/icons/outline/${name}.svg`;
const RADIUS = 1.55;   // medio grosor del trazo (el SVG usa stroke-width 2 en un lienzo de 24)
const DEPTH = 1.15;    // relieve en z

async function iconGeometry(name) {
  const text = await getText(SRC(name));
  const parts = [];
  const joint = new THREE.SphereGeometry(RADIUS, 16, 12);
  for (const path of new SVGLoader().parse(text).paths) {
    if (path.userData?.style?.stroke === 'none') continue;   // el cuadro transparente de 24x24 que traen los SVG de Tabler
    for (const sub of path.subPaths) {
      const pts = sub.getPoints(14).map((p) => new THREE.Vector3(p.x - 12, 12 - p.y, 0));
      const uniq = pts.filter((p, i) => i === 0 || p.distanceTo(pts[i - 1]) > 1e-3);
      for (const p of [uniq[0], uniq[uniq.length - 1]]) parts.push(joint.clone().translate(p.x, p.y, 0));
      if (uniq.length < 2) continue;
      const curve = new THREE.CurvePath();
      for (let i = 1; i < uniq.length; i++) curve.add(new THREE.LineCurve3(uniq[i - 1], uniq[i]));
      const len = curve.getLength();
      if (len < 0.2) continue;
      parts.push(new THREE.TubeGeometry(curve, Math.max(8, Math.ceil(len * 3)), RADIUS, 14, false));
      for (let i = 1; i < uniq.length - 1; i++) {   // esquinas: una esfera tapa el pliegue del tubo
        const a = uniq[i - 1].clone().sub(uniq[i]).normalize(), b = uniq[i + 1].clone().sub(uniq[i]).normalize();
        if (a.dot(b) > -0.985) parts.push(joint.clone().translate(uniq[i].x, uniq[i].y, 0));
      }
    }
  }
  const g = mergeGeometries(parts.map((p) => p.index ? p.toNonIndexed() : p), false);
  g.scale(1, 1, DEPTH);
  g.computeVertexNormals();
  return g;
}

export function createIcons3D(canvas, slots) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setScissorTest(true);
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  // luces: la intensidad sale de tokens (en claro, mas luz ambiente y menos brillo propio para que no se vean neon sobre fondo claro)
  const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(-6, 10, 14); scene.add(key);
  const ambient = new THREE.AmbientLight(0xffffff, 0.25); scene.add(ambient);
  let glow = 0.22;
  const lights = () => {
    const k = tokenNumber('--icon3d-key'), a = tokenNumber('--icon3d-ambient'), g = tokenNumber('--icon3d-glow');
    if (Number.isFinite(k)) key.intensity = k;
    if (Number.isFinite(a)) ambient.intensity = a;
    if (Number.isFinite(g)) glow = g;
  };
  lights();
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 200);
  camera.position.set(0, 0, 64);

  // un color de hueco: valor directo o nombre de token ('--x'), resuelto con el tema y el modo actuales
  const paint = (c) => new THREE.Color(String(c).startsWith('--') ? token(c) || token('--accent') : c);
  const accent = () => paint('--accent');
  const icons = slots.map((s, i) => {
    const group = new THREE.Group();
    group.visible = false;
    scene.add(group);
    const c = accent();
    const mat = new THREE.MeshPhysicalMaterial({ color: c, emissive: c, emissiveIntensity: glow, roughness: 0.28, metalness: 0.08, clearcoat: 0.6, clearcoatRoughness: 0.12, envMapIntensity: 0.7 });
    const tints = s.colors ? s.colors.map(paint) : null;
    if (tints) { mat.color.copy(tints[0]); mat.emissive.copy(tints[0]); }
    return { ...s, i, group, mat, pulse: 0, tilt: new THREE.Vector2(), hoverK: 0, faces: [], face: 0, want: 0, morph: 1, tints, nextAt: 0, every: s.every ?? 2.4 };
  });
  // cambio de tema o de modo: luces, acento de los iconos de un color y los tonos que vienen de tokens (los de datos no cambian)
  const offMode = onModeChange(() => {
    lights();
    const c = accent();
    for (const ic of icons) {
      if (!ic.tints) { ic.mat.color.copy(c); ic.mat.emissive.copy(c); continue; }
      ic.colors.forEach((x, k) => { if (String(x).startsWith('--')) ic.tints[k].copy(paint(x)); });
      ic.mat.color.copy(ic.tints[ic.want % ic.tints.length]); ic.mat.emissive.copy(ic.mat.color);
    }
  });
  const ready = Promise.all(icons.map(async (ic) => {
    ic.faces = await Promise.all((ic.names || [ic.name]).map(async (n, k) => {
      const mesh = new THREE.Mesh(await iconGeometry(n), ic.mat);
      mesh.visible = k === 0;
      ic.group.add(mesh);
      return mesh;
    }));
  }));

  const size = () => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight, false);
  };
  addEventListener('resize', size);
  size();

  // el puntero sobre cada hueco inclina su icono hacia el
  const onMove = (e) => {
    for (const ic of icons) {
      const r = ic.el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      const near = Math.abs(x) < 0.9 && Math.abs(y) < 0.9;
      ic.tilt.set(near ? x : 0, near ? y : 0);
    }
  };
  if (FOLLOW_POINTER) addEventListener('pointermove', onMove);   // interfaz tactil: los iconos no se ladean hacia el puntero

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let raf = 0, t0 = 0, last = 0, delay = 0, stagger = 0.11, dur = 0.9;
  const FPS = homeFps();   // tope compartido con Simi (frame-gate.js): dibujan en los mismos cuadros
  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    if (!drawThisFrame(now, FPS)) return;
    const t = (now - t0) / 1000, dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    renderer.setScissor(0, 0, innerWidth, innerHeight);
    renderer.setViewport(0, 0, innerWidth, innerHeight);
    renderer.clear();
    for (const ic of icons) {
      const r = ic.el.getBoundingClientRect();
      if (!r.width || r.bottom < 0 || r.top > innerHeight) continue;
      const hover = ic.hover?.() ? 1 : 0;
      ic.hoverK += (hover - ic.hoverK) * (1 - Math.exp(-dt * 3.5));
      const born = reduced || !dur ? 1 : THREE.MathUtils.clamp((t - delay - ic.i * stagger) / dur, 0, 1);
      const ease = 1 - Math.pow(1 - born, 3);
      const pop = 0.82 + 0.18 * ease;
      ic.mat.opacity = Math.min(1, born * 1.6) * (ic.off?.() ? 0.42 : 1);   // off: el hueco se atenúa (p. ej. una vista apagada)
      ic.mat.transparent = ic.mat.opacity < 1;
      ic.pulse = Math.max(0, ic.pulse - dt * 1.6);
      const idle = reduced ? 0 : Math.sin(t * 0.4 + ic.i * 1.1);
      const g = ic.group;
      g.visible = born > 0;
      // cambio de forma: se aplasta (0..0.5), cambia de pieza y color a la mitad y se estira de vuelta (0.5..1)
      let sx = 1, sy = 1;
      if (ic.faces.length > 1) {
        if (!ic.nextAt) ic.nextAt = t + ic.every;
        if (ic.every > 0 && !reduced && ic.morph >= 1 && born >= 1 && t >= ic.nextAt) { ic.want = (ic.face + 1) % ic.faces.length; ic.morph = 0; }
        if (ic.morph < 1) {
          const before = ic.morph;
          ic.morph = Math.min(1, ic.morph + dt / 0.42);
          if ((before < 0.5 && ic.morph >= 0.5) || (ic.morph >= 1 && ic.face !== ic.want)) { ic.faces[ic.face].visible = false; ic.face = ic.want; ic.faces[ic.face].visible = true; }
          if (ic.morph >= 1) ic.nextAt = t + ic.every;
          const w = Math.sin(ic.morph * Math.PI);
          sx = 1 - 0.3 * w; sy = 1 + 0.12 * w;
        }
        if (ic.tints) { ic.mat.color.lerp(ic.tints[ic.want % ic.tints.length], 1 - Math.exp(-dt * 7)); ic.mat.emissive.copy(ic.mat.color); }
      }
      g.rotation.y = idle * 0.08 + ic.tilt.x * 0.28;
      g.rotation.x = 0.1 + ic.tilt.y * 0.22;
      g.position.y = (reduced ? 0 : Math.sin(t * 0.55 + ic.i * 0.8) * 0.28) + ic.hoverK * 0.35 - (1 - ease) * 4;
      const sc = Math.max(0.001, pop * (1 + ic.hoverK * 0.04 + Math.sin(ic.pulse * Math.PI) * 0.05));
      g.scale.set(sc * sx, sc * sy, sc);
      ic.mat.emissiveIntensity = glow + ic.hoverK * 0.12;
      const x = r.left, y = innerHeight - r.bottom;
      renderer.setScissor(x, y, r.width, r.height);
      renderer.setViewport(x, y, r.width, r.height);
      camera.aspect = r.width / r.height;
      camera.updateProjectionMatrix();
      for (const o of icons) o.group.visible = o === ic && born > 0;
      renderer.render(scene, camera);
    }
  };

  return {
    ready,
    // intro: { delay, stagger, dur } en segundos; sin intro los iconos aparecen ya asentados
    start(intro = null) {
      if (raf) return;
      canvas.style.visibility = 'visible';
      renderer.setScissorTest(true);
      t0 = performance.now(); last = 0;
      for (const ic of icons) ic.nextAt = 0;   // el reloj local vuelve a 0: el siguiente cambio de forma se calcula de nuevo
      delay = intro?.delay ?? 0; stagger = intro?.stagger ?? 0.11; dur = intro ? (intro.dur ?? 0.9) : 0;
      raf = requestAnimationFrame(frame);
    },
    stop() {
      cancelAnimationFrame(raf); raf = 0;
      renderer.setScissorTest(false);
      renderer.clear();
      canvas.style.visibility = 'hidden';
    },
    pulse(i) { if (icons[i]) icons[i].pulse = 1; },
    /** Para quien crea el lienzo y lo quita despues: suelta los oyentes y el contexto WebGL. */
    dispose() {
      cancelAnimationFrame(raf); raf = 0;
      offMode(); removeEventListener('resize', size); removeEventListener('pointermove', onMove);
      pmrem.dispose(); renderer.dispose(); renderer.forceContextLoss();
    },
    /** Lleva el hueco i a su k-esima forma (con el aplastamiento de siempre). */
    setFace(i, k) {
      const ic = icons[i];
      if (!ic || !ic.faces.length || k === ic.want) return;
      ic.want = k % ic.faces.length;
      if (reduced) { ic.faces[ic.face].visible = false; ic.face = ic.want; ic.faces[ic.face].visible = true; if (ic.tints) { ic.mat.color.copy(ic.tints[ic.want % ic.tints.length]); ic.mat.emissive.copy(ic.mat.color); } return; }
      ic.morph = 0;
    },
  };
}
