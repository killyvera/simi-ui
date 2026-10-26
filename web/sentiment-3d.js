// sentiment-3d.js: los dos componentes WebGL de Sentiment, cada uno en su propio canvas dentro de su tarjeta (asi el texto HTML puede ir
// encima o debajo del dibujo sin pelear con una capa global):
//   createOrb(canvas)      orbe de plasma cuyo color y agitacion salen del sentimiento neto, con siete satelites (una emocion cada uno)
//                          cuyo tamano es la parte de titulares de esa emocion.   .setData({ score, emotions, n })  .setPointer(nx, ny)  .reveal(ms)
//   createColumns(canvas)  siete columnas de vidrio con tapa redonda que crecen con muelle; la dominante late.   .setValues(rel, dominant)  .highlight(i)
// Los dos devuelven null si no hay WebGL: la tarjeta deja entonces su version plana en CSS. Un solo bucle de animacion mueve a todos.
// El plasma usa simplex noise 3D de Ashima Arts / Stefan Gustavson (licencia MIT).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EMOTIONS, EMO_ORDER, scoreColor } from './sentiment-data.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- bucle compartido ----
const live = new Set();
let raf = 0, last = 0;
function tick(now) {
  raf = requestAnimationFrame(tick);
  const dt = Math.min(0.05, (now - (last || now)) / 1000);
  last = now;
  for (const w of live) if (w.visible && w.canvas.clientWidth > 0 && w.canvas.clientHeight > 0) w.render(dt, now / 1000);
}
// un canvas fuera de la ventana (en vertical las tarjetas se desplazan) no se dibuja
function register(w) {
  w.visible = true;
  w.io = new IntersectionObserver(([e]) => { w.visible = e.isIntersecting; });
  w.io.observe(w.canvas);
  live.add(w);
  if (!raf) { last = 0; raf = requestAnimationFrame(tick); }
}
function unregister(w) { w.io?.disconnect(); live.delete(w); if (!live.size) { cancelAnimationFrame(raf); raf = 0; } }

function makeRenderer(canvas) {
  try {
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    if (!r.getContext()) return null;
    r.setClearColor(0x000000, 0);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    return r;
  } catch (e) { return null; }
}
function fit(w, renderer, camera, onSize) {
  const apply = () => {
    const cw = w.canvas.clientWidth, ch = w.canvas.clientHeight;
    if (!cw || !ch) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setSize(cw, ch, false);
    onSize(cw / ch);
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(apply);
  ro.observe(w.canvas);
  apply();
  return ro;
}
const lerpC = (c, to, k) => { c.r += (to.r - c.r) * k; c.g += (to.g - c.g) * k; c.b += (to.b - c.b) * k; };
const kOf = (dt, rate) => 1 - Math.exp(-dt * rate);
const easeOutBack = (x) => { const c1 = 1.5, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };

// ---------------------------------------------------------------- orbe
const SIMPLEX = /* glsl */`
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;

const PLASMA_VS = /* glsl */`
varying vec3 vObj; varying vec3 vN; varying vec3 vV;
void main(){ vObj=position; vN=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.0); vV=-mv.xyz; gl_Position=projectionMatrix*mv; }`;
const PLASMA_FS = /* glsl */`
uniform float uTime; uniform vec3 uA; uniform vec3 uB; uniform vec3 uC;
varying vec3 vObj; varying vec3 vN; varying vec3 vV;
${SIMPLEX}
void main(){
  vec3 p=vObj*1.45; float t=uTime*0.2;   // uTime ya llega acumulado con la agitacion: si cambia la agitacion, el plasma solo acelera, no salta
  float n1=snoise(p+vec3(0.0,t,t*0.6));
  float n2=snoise(p*2.1-vec3(t*1.3,0.0,t)+n1*0.6);
  float n=0.62*n1+0.38*n2;
  vec3 col=mix(uA,uB,smoothstep(-0.55,0.6,n));
  col=mix(col,uC,smoothstep(0.42,0.95,n)*0.9);
  float fres=pow(1.0-clamp(dot(normalize(vN),normalize(vV)),0.0,1.0),2.2);
  col+=uB*fres*0.8+uC*pow(fres,4.0)*0.7;
  gl_FragColor=vec4(col,1.0);
  #include <colorspace_fragment>
}`;

// una textura por orbe: asi se libera con el (una compartida se quedaria enganchada al renderer ya destruido)
function haloTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.35, 'rgba(255,255,255,.35)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

const ORBIT_R = 1.4, SAT_MAX = 0.25;   // radio de la primera orbita y tamano maximo de un satelite (el encuadre de la camara depende de ellos)

export function createOrb(canvas) {
  const renderer = makeRenderer(canvas);
  if (!renderer) return null;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  camera.position.set(0, 0, 6.2);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = env;
  const key = new THREE.DirectionalLight(0xffffff, 1.4); key.position.set(-3, 4, 5); scene.add(key);

  const u = { uTime: { value: 0 }, uA: { value: new THREE.Color() }, uB: { value: new THREE.Color() }, uC: { value: new THREE.Color() } };
  const core = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.ShaderMaterial({ uniforms: u, vertexShader: PLASMA_VS, fragmentShader: PLASMA_FS }));
  const shell = new THREE.Mesh(new THREE.SphereGeometry(1.075, 64, 48), new THREE.MeshPhysicalMaterial({
    color: 0xffffff, transparent: true, opacity: 0.1, roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.9, depthWrite: false }));
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), color: 0xffffff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.scale.setScalar(4.6); halo.renderOrder = -1;
  const body = new THREE.Group(); body.add(core, shell);
  scene.add(halo, body);

  // siete satelites, uno por emocion. El plano de cada orbita (pivot) queda fijo e inclinado, con su anillo; el satelite viaja en un
  // portador (carrier) que gira sobre la normal de ese plano, asi nunca se sale de su anillo
  const sats = EMO_ORDER.map((id, i) => {
    const color = new THREE.Color(EMOTIONS[id].color);
    const mat = new THREE.MeshPhysicalMaterial({ color, emissive: color, emissiveIntensity: 0.55, roughness: 0.22, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1 });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), mat);
    const radius = ORBIT_R + (i % 3) * 0.16;
    const pivot = new THREE.Group();
    pivot.rotation.set(0.45 + i * 0.37, i * 0.9, (i % 2 ? 1 : -1) * (0.25 + i * 0.12));
    const carrier = new THREE.Group();
    carrier.rotation.y = i * 0.9;
    mesh.position.x = radius;
    carrier.add(mesh);
    const ringGeo = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 96 }, (_, k) => new THREE.Vector3(Math.cos(k / 96 * Math.PI * 2) * radius, 0, Math.sin(k / 96 * Math.PI * 2) * radius)));
    const ringMat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.16 });
    pivot.add(carrier, new THREE.LineLoop(ringGeo, ringMat));
    scene.add(pivot);
    return { id, mesh, mat, pivot, carrier, ringGeo, ringMat, speed: (0.32 + i * 0.065) * (i % 2 ? -1 : 1), size: 0.1, sizeT: 0.1 };
  });

  const A = new THREE.Color(), B = new THREE.Color(), C = new THREE.Color(), tA = new THREE.Color(), tB = new THREE.Color(), tC = new THREE.Color();
  let agit = 1, agitT = 1, pointer = { x: 0, y: 0 }, bornAt = 0, phase = 0, beatPhase = 0, spin = 0;
  const setTargets = (s, snap) => {
    const base = new THREE.Color(scoreColor(s));
    tB.copy(base);
    tA.copy(base).lerp(new THREE.Color('#06102a'), 0.66);
    tC.copy(base).lerp(new THREE.Color('#ffffff'), 0.58);
    agitT = 0.55 + Math.min(1, Math.abs(s ?? 0) / 100) * 1.25;
    if (snap) { A.copy(tA); B.copy(tB); C.copy(tC); agit = agitT; }
  };
  setTargets(0, true);

  const w = {
    canvas,
    render(dt) {
      lerpC(A, tA, kOf(dt, 3)); lerpC(B, tB, kOf(dt, 3)); lerpC(C, tC, kOf(dt, 3));
      agit += (agitT - agit) * kOf(dt, 2);
      // las fases se acumulan: cambiar la agitacion acelera o frena el movimiento sin saltos (con movimiento reducido todo queda quieto)
      if (!reduced) { phase += dt * agit; beatPhase += dt * (1.2 + agit * 0.7); spin += dt * 0.12 * agit; }
      u.uA.value.copy(A); u.uB.value.copy(B); u.uC.value.copy(C);
      u.uTime.value = phase;
      halo.material.color.copy(B);
      // entrada: crece con rebote suave una vez que la tarjeta lo pide
      const p = reduced ? 1 : Math.min(1, Math.max(0, (performance.now() - bornAt) / 1100));
      const grow = bornAt || reduced ? Math.max(0.001, easeOutBack(p)) : 0.001;
      const beat = reduced ? 1 : 1 + Math.sin(beatPhase) * 0.018 * agit;
      body.scale.setScalar(grow * beat);
      halo.material.opacity = 0.5 * Math.min(1, grow);
      body.rotation.y = spin;
      body.rotation.x += ((pointer.y * 0.25) - body.rotation.x) * kOf(dt, 3);
      scene.rotation.y += ((pointer.x * 0.35) - scene.rotation.y) * kOf(dt, 3);
      for (const s of sats) {
        if (!reduced) s.carrier.rotation.y += dt * s.speed * (0.6 + agit * 0.5);
        s.size += (s.sizeT - s.size) * kOf(dt, 4);
        s.mesh.scale.setScalar(Math.max(0.001, s.size * grow));
        s.pivot.visible = grow > 0.01;
      }
      renderer.render(scene, camera);
    },
  };
  // la camara se aleja lo justo para que quepa todo el sistema (orbita mas satelite = ~1.96 de radio) en el eje que limita
  const ro = fit(w, renderer, camera, (aspect) => { camera.aspect = aspect; camera.position.z = 7.6 * Math.max(1, 1 / aspect); });
  register(w);

  return {
    /** score -100..100 (null = sin datos), emotions = conteos por emocion, n = base. */
    setData({ score: s, emotions, n }) {
      setTargets(s == null ? 0 : s, false);
      for (const sat of sats) {
        const share = n > 0 ? (Number(emotions?.[sat.id]) || 0) / n : 0;
        sat.sizeT = n > 0 ? Math.min(SAT_MAX, 0.055 + 0.34 * Math.sqrt(share)) : 0.05;
      }
    },
    setPointer(nx, ny) { pointer = { x: nx, y: ny }; },
    /** Lanza la entrada (el panel la llama cuando la tarjeta aparece). */
    reveal(delayMs = 0) { setTimeout(() => { bornAt = performance.now(); }, delayMs); },
    dispose() {
      unregister(w); ro.disconnect(); pmrem.dispose(); core.geometry.dispose(); core.material.dispose(); shell.geometry.dispose(); shell.material.dispose();
      halo.material.map.dispose(); halo.material.dispose();
      for (const s of sats) { s.mesh.geometry.dispose(); s.mat.dispose(); s.ringGeo.dispose(); s.ringMat.dispose(); }
      renderer.dispose(); renderer.forceContextLoss();   // suelta el contexto: la sala se abre y se cierra muchas veces
    },
  };
}

// ---------------------------------------------------------------- columnas
export function createColumns(canvas) {
  const renderer = makeRenderer(canvas);
  if (!renderer) return null;
  const N = EMO_ORDER.length;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-N / 2, N / 2, 1, -1, 0.1, 60);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = env;
  const key = new THREE.DirectionalLight(0xffffff, 1.5); key.position.set(-4, 7, 7); scene.add(key);
  scene.add(new THREE.AmbientLight(0xffffff, 0.3));

  const RADIUS = 0.3;
  const world = new THREE.Group(); scene.add(world);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(N + 0.1, 1.5), new THREE.MeshBasicMaterial({ color: 0x8fc4ff, transparent: true, opacity: 0.07, depthWrite: false }));
  floor.rotation.x = -Math.PI / 2; world.add(floor);
  const edge = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-N / 2, 0, 0.75), new THREE.Vector3(N / 2, 0, 0.75)]), new THREE.LineBasicMaterial({ color: 0x9fd2ff, transparent: true, opacity: 0.35 }));
  world.add(edge);
  const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();

  const cyl = new THREE.CylinderGeometry(RADIUS, RADIUS, 1, 40, 1, true), cap = new THREE.SphereGeometry(RADIUS, 40, 24), ringGeo = new THREE.TorusGeometry(RADIUS * 1.5, 0.014, 8, 64);
  const bars = EMO_ORDER.map((id, i) => {
    const color = new THREE.Color(EMOTIONS[id].color);
    const mat = new THREE.MeshPhysicalMaterial({ color, emissive: color, emissiveIntensity: 0.32, roughness: 0.2, metalness: 0.04, clearcoat: 1, clearcoatRoughness: 0.07, envMapIntensity: 1.15, side: THREE.DoubleSide });
    const g = new THREE.Group(); g.position.x = i - (N - 1) / 2;
    const body = new THREE.Mesh(cyl, mat), top = new THREE.Mesh(cap, mat), base = new THREE.Mesh(cap, mat);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), new THREE.MeshBasicMaterial({ map: glowTex, color, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
    pool.rotation.x = -Math.PI / 2; pool.position.y = 0.01;
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0 }));
    ring.rotation.x = Math.PI / 2;
    g.add(pool, body, top, base, ring);
    world.add(g);
    return { id, g, body, top, base, mat, ring, pool, h: 0.001, v: 0, target: 0.001, hi: 0, dom: 0, domT: 0 };
  });

  let maxH = 2, hot = -1, bornAt = 0, dominant = -1;
  const w = {
    canvas,
    render(dt, t) {
      const grow = reduced ? 1 : (bornAt ? Math.min(1, (performance.now() - bornAt) / 900) : 0);
      for (let i = 0; i < N; i++) {
        const b = bars[i];
        const delay = reduced ? 0 : i * 0.07, local = Math.max(0, Math.min(1, (grow * 1.6 - delay)));
        const want = Math.max(0.001, b.target * maxH * (reduced ? 1 : easeOutBack(Math.min(1, local))) );
        // muelle amortiguado: rebota un poco al crecer (con movimiento reducido va directo a su altura)
        if (reduced) { b.h = want; b.v = 0; } else { b.v += ((want - b.h) * 90 - b.v * 11) * dt; b.h += b.v * dt; }
        const h = Math.max(0.001, b.h);
        b.hi += ((hot === i ? 1 : 0) - b.hi) * kOf(dt, 9);
        b.domT = dominant === i ? 1 : 0; b.dom += (b.domT - b.dom) * kOf(dt, 4);
        const s = 1 + b.hi * 0.12;
        b.body.scale.set(s, h, s); b.body.position.y = h / 2;
        b.top.scale.set(s, s, s); b.top.position.y = h;
        b.base.scale.set(s, s, s); b.base.position.y = 0;
        b.mat.emissiveIntensity = 0.3 + b.hi * 0.45 + b.dom * (0.22 + (reduced ? 0 : Math.sin(t * 2.6) * 0.1));
        b.ring.position.y = h; b.ring.material.opacity = b.dom * 0.9 + b.hi * 0.5;
        b.ring.rotation.z = t * 1.4; b.ring.scale.setScalar(1 + (reduced ? 0 : Math.sin(t * 2.6) * 0.05));
        b.pool.material.opacity = 0.28 + b.dom * 0.4 + b.hi * 0.3;
      }
      renderer.render(scene, camera);
    },
  };
  const ro = fit(w, renderer, camera, (a) => {
    const halfH = (N / a) / 2;
    camera.top = halfH; camera.bottom = -halfH; camera.left = -N / 2; camera.right = N / 2;
    // el suelo queda abajo y la columna mas alta casi llega arriba
    camera.position.set(0, 3.2 + halfH * 0.2, 10); camera.lookAt(0, halfH * 0.74 - 0.15, 0);
    maxH = halfH * 1.26;
  });
  register(w);

  return {
    /** rel: alturas 0..1 por columna (en el orden de EMO_ORDER); dominant: indice o -1. */
    setValues(rel, dom = -1) { rel.forEach((v, i) => { if (bars[i]) bars[i].target = Math.max(0.035, Math.min(1, Number.isFinite(v) ? v : 0)); }); dominant = dom; },
    highlight(i) { hot = i; },
    reveal(delayMs = 0) { setTimeout(() => { bornAt = performance.now(); }, delayMs); },
    dispose() {
      unregister(w); ro.disconnect(); pmrem.dispose(); cyl.dispose(); cap.dispose(); ringGeo.dispose(); glowTex.dispose();
      floor.geometry.dispose(); floor.material.dispose(); edge.geometry.dispose(); edge.material.dispose();
      for (const b of bars) { b.mat.dispose(); b.pool.material.dispose(); b.pool.geometry.dispose(); b.ring.material.dispose(); }
      renderer.dispose(); renderer.forceContextLoss();
    },
  };
}
