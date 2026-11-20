// sentiment-phone.js: el celular 3D de Sentiment. La caratula es CSS (la pantalla DOM real, el marco negro y el cristal: texto nitido,
// scroll y toque nativos). El cuerpo lo pinta three.js: un contorno SVG con la misma forma redondeada de la caratula se extruye con bisel
// y se ve como titanio con reflejos de una sala. Las dos capas comparten pose y perspectiva; la caratula va encima y el cuerpo asoma por
// los cantos (el derecho es el que se ve). La sombra es plana y va debajo de todo.
//
//   const phone = createPhone(zona, { reduced });
//   phone.screen            donde vive la app (hoja plana; trae --vis-top y --vis-bottom en px, el texto base sigue al ancho)
//   phone.visible()         { top, bottom, left, right, cx, cy, insetTop, insetBottom } la parte VISIBLE de la pantalla, en px del viewport
//                           (insetTop/insetBottom: cuanto de la pantalla queda fuera de la ventana, en px de la propia pantalla)
//   phone.onVisible(fn)     fn(visible()) al cambiar tamano o ventana; devuelve la funcion para darse de baja
//   phone.setTint(color)    acento de la emocion (vidrio, resplandor y un poco de luz en el metal)
//   phone.pushScroll(dy)    empuje de scroll: cabeceo minimo que vuelve solo
//   phone.flat(bool)        sin marco (vertical o angosto): la app ocupa toda la zona
//   phone.dispose()
//
// La pose es fija: rotateY(-8deg) rotateX(1.5deg), recta (sin rotateZ). Solo se mueve con el puntero (paralaje de +-1.5 grados con
// muelle) y con el scroll (<= 0.6 grados); en reposo no hay ningun bucle corriendo. Con prefers-reduced-motion la pose queda fija.
// Sin WebGL el celular sigue saliendo (caratula y sombra, sin cantos).

import * as THREE from 'three';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { FOLLOW_POINTER } from './ui-mode.js';

const D = 1400;                 // perspectiva (px): la camara de three queda a esta distancia y con f = D, igual que CSS
const BASE = { rx: 1.5, ry: -8 };
const PAR_Y = 1.5, PAR_X = 1;   // paralaje maximo del puntero (grados)
const KICK = 0.6;               // cabeceo maximo por scroll (grados)
const ASPECT = (9 / 19.5) * 1.07;   // ancho / alto: un 19.5:9 un 7 % mas ancho (la app escala con el ancho, asi que todo crece parejo)
const SCALE = 1;                // alto del celular / alto de la zona: la zona ya deja sitio a la barra de abajo y a la cabecera
const THICK = 0.12;             // grosor / ancho (un celular real: ~0.11 a 0.13)
const EDGE = 16;                // canto derecho visible en reposo (px); con el puntero en la esquina opuesta baja ~2 px y sigue por encima de 12
const BEVEL = 0.012;            // bisel del canto / ancho: el redondeo del metal
const CSS_TO_GL = new THREE.Matrix4().set(1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);   // y de CSS (hacia abajo) a three (hacia arriba)
const svgLoader = new SVGLoader();

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const div = (cls) => { const n = document.createElement('div'); n.className = cls; return n; };

/** Misma matematica que el navegador (rotateX * rotateY con perspective): proyecta un punto del celular al viewport. */
function projector(cx, cy, pose, eyeX) {
  const m = new DOMMatrix().rotateAxisAngleSelf(1, 0, 0, pose.rx).rotateAxisAngleSelf(0, 1, 0, pose.ry);
  return (x, y, z = 0) => {
    const p = m.transformPoint(new DOMPoint(x, y, z, 1));
    const s = D / (D - p.z);
    return { x: eyeX + (cx + p.x - eyeX) * s, y: cy + p.y * s };
  };
}

/** Contorno del celular como un SVG: el rectangulo redondeado de la caratula, centrado en el origen (y hacia abajo, como en CSS). */
function outline(w, h, r) {
  const x0 = -w / 2, x1 = w / 2, y0 = -h / 2, y1 = h / 2;
  const d = `M${x0 + r} ${y0}H${x1 - r}A${r} ${r} 0 0 1 ${x1} ${y0 + r}V${y1 - r}A${r} ${r} 0 0 1 ${x1 - r} ${y1}H${x0 + r}` +
    `A${r} ${r} 0 0 1 ${x0} ${y1 - r}V${y0 + r}A${r} ${r} 0 0 1 ${x0 + r} ${y0}Z`;
  return svgLoader.parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${d}"/></svg>`).paths.flatMap((p) => SVGLoader.createShapes(p));
}

/** El cuerpo: el contorno extruido hacia atras, con el frente en z = 0 (donde esta la caratula) y el fondo en z = -T. */
function bodyGeometry(g) {
  const b = Math.max(1.2, g.pw * BEVEL);
  const geo = new THREE.ExtrudeGeometry(outline(g.pw, g.ph, g.pr), {
    depth: g.T - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 6, curveSegments: 32,
  });
  geo.translate(0, 0, b - g.T);
  return geo;
}

/** Botones: piezas de metal que asoman de un canto. side: -1 izquierda, 1 derecha; top: fraccion del alto desde arriba; len: fraccion del alto. */
function buttonGeo(g, side, top, len) {
  const p = Math.max(1.4, g.pw * 0.012), w = p * 2.2, h = g.ph * len, d = g.T * 0.5;
  const geo = new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.4);
  geo.translate(side * (g.pw / 2 + p * 0.1), -g.ph / 2 + g.ph * top + h / 2, -g.T * 0.5);
  return geo;
}

/** Motor de three para el cuerpo: render transparente y el entorno de sala que da los reflejos del metal. Sin WebGL, null. */
function makeGL(canvas) {
  try {
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.3;
    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = env.texture;
    pmrem.dispose();
    const metal = new THREE.MeshPhysicalMaterial({ color: 0xe3e8ef, metalness: 1, roughness: 0.22, envMapIntensity: 1.35, clearcoat: 0.35, clearcoatRoughness: 0.15 });
    const buttonMat = new THREE.MeshPhysicalMaterial({ color: 0xb4bcc8, metalness: 1, roughness: 0.3, envMapIntensity: 1.35 });
    const pivot = new THREE.Group();
    pivot.matrixAutoUpdate = false;
    const solid = new THREE.Mesh(new THREE.BufferGeometry(), metal);
    const buttons = [0, 1, 2].map(() => new THREE.Mesh(new THREE.BufferGeometry(), buttonMat));
    pivot.add(solid, ...buttons);
    scene.add(pivot);
    const camera = new THREE.PerspectiveCamera(30, 1, 1, 20000);
    camera.position.set(0, 0, D);   // a distancia D, como el ojo de la perspectiva de CSS (mira hacia -z por defecto)
    return { renderer, scene, camera, pivot, solid, buttons, metal, buttonMat, env, key: '', W: 0, H: 0 };
  } catch {
    return null;
  }
}

function freeGL(gl) {
  gl.solid.geometry.dispose();
  gl.buttons.forEach((b) => b.geometry.dispose());
  gl.metal.dispose(); gl.buttonMat.dispose(); gl.env.dispose();
  gl.renderer.dispose(); gl.renderer.forceContextLoss();
}

export function createPhone(host, { reduced = false, gl: wantGl = true } = {}) {
  const el = div('sn-phone'), shadow = div('sn-phone-shadow'), body = div('sn-phone-body'), front = div('sn-phone-front'), glass = div('sn-phone-glass'), screen = div('sn-screen'), bezel = div('sn-phone-bezel');
  const canvas = document.createElement('canvas'); canvas.className = 'sn-phone-gl';
  const probe = div('sn-phone-probe');
  glass.append(screen, div('sn-phone-sheen'));
  const glare = div('sn-phone-glare'); glare.append(document.createElement('i'));
  glass.append(glare);
  front.append(bezel, glass);
  body.append(front);
  el.append(shadow, canvas, body, probe);
  el.style.perspective = D + 'px';
  host.append(el);
  const gl = wantGl ? makeGL(canvas) : null;   // gl:false (ajuste 2D de Configuracion): caratula y sombra, sin cantos de metal
  if (!gl) canvas.style.display = 'none';

  let geo = null, flatMode = false, alive = true, last = '';
  const offset = { x: 0, y: 0 };   // lo que el usuario arrastro el celular desde el centro de su zona (px)
  let drag = null;
  const subs = new Set();
  const pose = { rx: BASE.rx, ry: BASE.ry, vx: 0, vy: 0 };
  let ptr = { x: 0, y: 0 }, kick = 0, raf = 0, t0 = 0;

  // ------------------------------------------------------------------ medidas
  /** Distancia que se ve del canto derecho (px) para un punto de fuga dado: crece en linea recta con la distancia del ojo al celular. */
  const strip = (g, eyeX) => { const P = projector(g.cx, g.cy, BASE, eyeX); return P(g.pw / 2, 0, -g.T).x - P(g.pw / 2, 0, 0).x; };

  function measure(r) {
    const vw = innerWidth, vh = innerHeight;
    const ph = Math.min(r.height, r.width / ASPECT) * SCALE, pw = ph * ASPECT, T = pw * THICK;   // si la zona es angosta, el celular se achica para caber
    // centro de la zona mas el arrastre; el celular no se va del todo fuera de la ventana (siempre queda una parte a la que agarrarse)
    const cy = clamp(r.top + r.height / 2 + offset.y, ph * 0.3, vh - ph * 0.3);
    const cx = clamp(r.left + r.width / 2 + offset.x, pw * 0.3, vw - pw * 0.3);
    let eyeX = cx + pw * 0.6;
    const g = { pw, ph, T, cx, cy };
    for (let i = 0; i < 3; i++) {
      // el punto de fuga va a la derecha del celular: asi se ve su canto derecho (EDGE px)
      const s0 = strip(g, g.cx), s1 = strip(g, g.cx + 100), slope = (s1 - s0) / 100;
      eyeX = slope > 1e-4 ? g.cx + clamp((EDGE - s0) / slope, 40, pw * 2.5) : g.cx + pw * 0.6;
      // el canto tiene que caber en la ventana: si se sale por la derecha, el celular se corre a la izquierda
      const rim = projector(g.cx, g.cy, BASE, eyeX)(pw / 2, 0, -T).x;
      const over = rim - (vw - 8);
      if (over <= 0) break;
      g.cx = Math.max(pw / 2 + 8, g.cx - over);
    }
    g.eyeX = eyeX;
    // fr: la banda de titanio (lo que se ve del metal); bz: el bisel negro fino que sigue, y luego el cristal
    g.fr = pw * 0.03; g.bz = g.fr + Math.max(2, pw * 0.009); g.pr = pw * 0.145;
    g.sw = pw - 2 * g.bz; g.sh = ph - 2 * g.bz;
    g.r = r; g.vw = vw; g.vh = vh;
    return g;
  }

  /** Las cuatro esquinas de la pantalla en el viewport, y de ahi la parte visible y cuanto queda fuera arriba y abajo. */
  function compute() {
    if (flatMode || !geo) {
      const r = host.getBoundingClientRect();
      const cs = getComputedStyle(probe);
      const top = Math.max(0, r.top), bottom = Math.min(innerHeight, r.bottom), left = Math.max(0, r.left), right = Math.min(innerWidth, r.right);
      // el area segura (notch, barra de gestos) solo cuenta si la zona llega hasta ese borde: en vertical la zona arranca bajo la cabecera y la franja de Simi, que ya la descuentan
      const sa = { top: Math.max(0, (parseFloat(cs.paddingTop) || 0) - top), bottom: Math.max(0, (parseFloat(cs.paddingBottom) || 0) - (innerHeight - bottom)) };
      return { top, bottom, left, right, cx: (left + right) / 2, cy: (top + bottom) / 2, insetTop: sa.top, insetBottom: sa.bottom };
    }
    const g = geo, P = projector(g.cx, g.cy, BASE, g.eyeX), hw = g.sw / 2, hh = g.sh / 2;
    const tl = P(-hw, -hh), tr = P(hw, -hh), bl = P(-hw, hh), br = P(hw, hh);
    const margin = Math.max(8, Math.round(g.vh * 0.008));
    // en px de la pantalla: cuanto del borde de arriba y del de abajo queda fuera de la ventana (se mide en los dos lados: la pose los inclina)
    const hiddenTop = (a, b) => (a.y < 0 ? (-a.y / (b.y - a.y)) * g.sh : 0);
    const hiddenBottom = (a, b) => (b.y > g.vh ? ((b.y - g.vh) / (b.y - a.y)) * g.sh : 0);
    const insetTop = Math.max(hiddenTop(tl, bl), hiddenTop(tr, br), 0) + margin;
    const insetBottom = Math.max(hiddenBottom(tl, bl), hiddenBottom(tr, br), 0) + margin;
    const top = Math.max(0, tl.y, tr.y), bottom = Math.min(g.vh, bl.y, br.y);
    const left = Math.max(0, Math.min(tl.x, bl.x)), right = Math.min(g.vw, Math.max(tr.x, br.x));
    return { top, bottom, left, right, cx: (left + right) / 2, cy: (top + bottom) / 2, insetTop: Math.round(insetTop), insetBottom: Math.round(insetBottom) };
  }

  /** Pinta el cuerpo con la misma pose y la misma perspectiva que la caratula: el punto de fuga de CSS (eyeX, cy) es el centro optico de la camara. */
  function drawGL() {
    if (!gl || !geo || flatMode) return;
    const g = geo, r = g.r, W = r.width, H = r.height;
    if (gl.W !== W || gl.H !== H) {
      gl.W = W; gl.H = H;
      gl.renderer.setSize(W, H, false);
      gl.camera.aspect = W / H;
      gl.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(H / (2 * D)));   // f = D px
    }
    gl.camera.setViewOffset(W, H, W / 2 - (g.eyeX - r.left), H / 2 - (g.cy - r.top), W, H);
    const key = [g.pw, g.ph, g.T, g.pr].map((v) => v.toFixed(2)).join('/');
    if (key !== gl.key) {
      gl.key = key;
      gl.solid.geometry.dispose();
      gl.solid.geometry = bodyGeometry(g);
      const specs = [[1, 0.24, 0.09], [-1, 0.25, 0.055], [-1, 0.33, 0.055]];
      gl.buttons.forEach((b, i) => { b.geometry.dispose(); b.geometry = buttonGeo(g, ...specs[i]); });
    }
    // el origen de la camara es el punto de fuga; el centro del celular queda a la izquierda de el y a la misma altura
    const rot = new DOMMatrix().rotateAxisAngleSelf(1, 0, 0, pose.rx).rotateAxisAngleSelf(0, 1, 0, pose.ry);
    gl.pivot.matrix.makeTranslation(g.cx - g.eyeX, 0, 0).multiply(CSS_TO_GL).multiply(new THREE.Matrix4().fromArray(rot.toFloat64Array()));
    gl.renderer.render(gl.scene, gl.camera);
  }

  function layout() {
    if (!alive) return;
    const r = host.getBoundingClientRect();
    if (!r.width || !r.height) return;
    if (flatMode) {
      geo = null;
      el.style.removeProperty('perspective-origin');
      el.style.setProperty('--sw', r.width + 'px');
    } else {
      geo = measure(r);
      const g = geo;
      el.style.perspectiveOrigin = `${(g.eyeX - r.left).toFixed(1)}px ${(g.cy - r.top).toFixed(1)}px`;
      for (const [k, v] of Object.entries({ pw: g.pw, ph: g.ph, pr: g.pr, bz: g.bz, fr: g.fr, pcx: g.cx - r.left, pcy: g.cy - r.top, sw: g.sw })) el.style.setProperty('--' + k, v.toFixed(2) + 'px');
    }
    drawGL();
    const v = compute();
    screen.style.setProperty('--vis-top', v.insetTop + 'px');
    screen.style.setProperty('--vis-bottom', v.insetBottom + 'px');
    const key = [v.top, v.bottom, v.left, v.right, v.insetTop, v.insetBottom].map(Math.round).join('/');
    if (key === last) return;
    last = key;
    for (const fn of subs) fn(v);
  }
  const ro = new ResizeObserver(layout);
  ro.observe(host);

  // ------------------------------------------------------------------ pose
  function write() {
    body.style.transform = `rotateX(${pose.rx.toFixed(3)}deg) rotateY(${pose.ry.toFixed(3)}deg)`;
    el.style.setProperty('--gl', ((pose.ry - BASE.ry) * -7 + (pose.rx - BASE.rx) * 2.5).toFixed(2) + '%');
    drawGL();
  }
  write();

  // muelle amortiguado hacia la pose objetivo; el bucle se apaga solo en cuanto todo esta quieto
  function frame(now) {
    const dt = Math.min(0.033, (now - (t0 || now)) / 1000);
    t0 = now;
    kick *= Math.exp(-dt * 5);
    const tx = BASE.rx - ptr.y * PAR_X + kick, ty = BASE.ry + ptr.x * PAR_Y;
    pose.vx += ((tx - pose.rx) * 110 - pose.vx * 19) * dt;
    pose.vy += ((ty - pose.ry) * 110 - pose.vy * 19) * dt;
    pose.rx += pose.vx * dt; pose.ry += pose.vy * dt;
    const still = Math.abs(tx - pose.rx) < 0.003 && Math.abs(ty - pose.ry) < 0.003 && Math.abs(pose.vx) < 0.02 && Math.abs(pose.vy) < 0.02 && Math.abs(kick) < 0.004;
    if (still) { pose.rx = tx; pose.ry = ty; pose.vx = pose.vy = 0; kick = 0; raf = 0; t0 = 0; write(); return; }
    write();
    raf = requestAnimationFrame(frame);
  }
  const wake = () => { if (!raf && alive && !flatMode && !reduced) raf = requestAnimationFrame(frame); };

  const onMove = (e) => {
    if (e.pointerType === 'touch') return;
    ptr = { x: clamp((e.clientX / innerWidth - 0.5) * 2, -1, 1), y: clamp((e.clientY / innerHeight - 0.5) * 2, -1, 1) };
    wake();
  };
  const onLeave = () => { ptr = { x: 0, y: 0 }; wake(); };
  if (!reduced && FOLLOW_POINTER) {   // interfaz tactil: el celular no se inclina hacia el puntero
    addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('mouseleave', onLeave);
  }

  // ------------------------------------------------------------------ arrastre por el marco
  // solo el marco agarra el celular: lo que cae dentro de la pantalla (scroll, toques) es de la app. Mover el celular no cambia la app; visible() ya trae el nuevo sitio para la mirada de Simi
  const grab = (e) => {
    if (e.button > 0 || flatMode || !alive || e.target.closest('.sn-screen')) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
    front.setPointerCapture(e.pointerId);
    el.classList.add('is-grab');
    e.preventDefault();
  };
  const dragTo = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    offset.x = drag.ox + e.clientX - drag.x;
    offset.y = drag.oy + e.clientY - drag.y;
    layout();
  };
  const drop = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    el.classList.remove('is-grab');
  };
  front.addEventListener('pointerdown', grab);
  front.addEventListener('pointermove', dragTo);
  front.addEventListener('pointerup', drop);
  front.addEventListener('pointercancel', drop);

  layout();

  return {
    el, screen,
    visible: () => compute(),
    onVisible(fn) { subs.add(fn); return () => subs.delete(fn); },
    setTint(color) {
      el.style.setProperty('--sn-tint', color);
      if (gl) {
        try { gl.metal.emissive.set(color); gl.metal.emissiveIntensity = 0.05; } catch { /* color que three no entiende: el metal queda neutro */ }
        drawGL();
      }
    },
    pushScroll(dy) {
      if (reduced || flatMode || !Number.isFinite(dy) || !dy) return;
      kick = clamp(kick - dy * 0.012, -KICK, KICK);
      wake();
    },
    flat(v) {
      v = !!v;
      if (v === flatMode) return;
      flatMode = v;
      el.classList.toggle('is-flat', v);
      if (v) { cancelAnimationFrame(raf); raf = 0; t0 = 0; el.style.perspective = ''; Object.assign(pose, { rx: BASE.rx, ry: BASE.ry, vx: 0, vy: 0 }); kick = 0; }
      else { el.style.perspective = D + 'px'; write(); }
      last = '';
      layout();
    },
    dispose() {
      alive = false;
      cancelAnimationFrame(raf); raf = 0;
      ro.disconnect();
      removeEventListener('pointermove', onMove);
      document.removeEventListener('mouseleave', onLeave);
      subs.clear();
      if (gl) freeGL(gl);
      el.remove();
    },
  };
}
