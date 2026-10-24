// icon3d.js: iconos SVG de trazo (Tabler outline) convertidos a piezas 3D con three.js. SVGLoader lee los trazos y cada uno
// se vuelve un tubo redondo (TubeGeometry) con esferas en las uniones, asi el icono queda como una pieza de plastico brillante.
// Un solo canvas para todos: cada icono se dibuja con scissor en el rectangulo de su hueco (sin un contexto WebGL por icono).
//
//   const icons = createIcons3D(canvas, [{ el, name: 'chart-bar', color: '#5ee0b5', hover: () => bool }]);
//   icons.ready (Promise: cargaron los SVG)   icons.start(intro?) / icons.stop() / icons.pulse(i)
import * as THREE from 'three';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const SRC = (name) => `https://cdn.jsdelivr.net/npm/@tabler/icons@3.49.0/icons/outline/${name}.svg`;
const RADIUS = 1.55;   // medio grosor del trazo (el SVG usa stroke-width 2 en un lienzo de 24)
const DEPTH = 1.15;    // relieve en z

async function iconGeometry(name) {
  const text = await (await fetch(SRC(name))).text();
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
  const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(-6, 10, 14); scene.add(key);
  scene.add(new THREE.AmbientLight(0xffffff, 0.25));
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 200);
  camera.position.set(0, 0, 64);

  const accent = () => {
    const c = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    return new THREE.Color(c || '#4cc9ff');
  };
  const icons = slots.map((s, i) => {
    const group = new THREE.Group();
    group.visible = false;
    scene.add(group);
    const c = accent();
    const mat = new THREE.MeshPhysicalMaterial({ color: c, emissive: c, emissiveIntensity: 0.22, roughness: 0.28, metalness: 0.08, clearcoat: 0.6, clearcoatRoughness: 0.12, envMapIntensity: 0.7 });
    return { ...s, i, group, mat, pulse: 0, tilt: new THREE.Vector2(), hoverK: 0 };
  });
  addEventListener('themechange', () => {
    const c = accent();
    for (const ic of icons) { ic.mat.color.copy(c); ic.mat.emissive.copy(c); }
  });
  const ready = Promise.all(icons.map(async (ic) => {
    const mesh = new THREE.Mesh(await iconGeometry(ic.name), ic.mat);
    ic.group.add(mesh);
  }));

  const size = () => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight, false);
  };
  addEventListener('resize', size);
  size();

  // el puntero sobre cada hueco inclina su icono hacia el
  addEventListener('pointermove', (e) => {
    for (const ic of icons) {
      const r = ic.el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      const near = Math.abs(x) < 0.9 && Math.abs(y) < 0.9;
      ic.tilt.set(near ? x : 0, near ? y : 0);
    }
  });

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let raf = 0, t0 = 0, last = 0, delay = 0, stagger = 0.11, dur = 0.9;
  const frame = (now) => {
    raf = requestAnimationFrame(frame);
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
      ic.mat.opacity = Math.min(1, born * 1.6);
      ic.mat.transparent = ic.mat.opacity < 1;
      ic.pulse = Math.max(0, ic.pulse - dt * 1.6);
      const idle = reduced ? 0 : Math.sin(t * 0.4 + ic.i * 1.1);
      const g = ic.group;
      g.visible = born > 0;
      g.rotation.y = idle * 0.08 + ic.tilt.x * 0.28;
      g.rotation.x = 0.1 + ic.tilt.y * 0.22;
      g.position.y = (reduced ? 0 : Math.sin(t * 0.55 + ic.i * 0.8) * 0.28) + ic.hoverK * 0.35 - (1 - ease) * 4;
      g.scale.setScalar(Math.max(0.001, pop * (1 + ic.hoverK * 0.04 + Math.sin(ic.pulse * Math.PI) * 0.05)));
      ic.mat.emissiveIntensity = 0.22 + ic.hoverK * 0.12;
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
  };
}
