// stage.js: escena three.js a pantalla completa (renderer, cámara, luces) y utilidades comunes a home y demo.
import * as THREE from 'three';

export function createStage(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  camera.position.set(0, 0.75, 3.2);
  camera.lookAt(0, 0.45, 0);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6b5a4c, 1.1));
  const key = new THREE.DirectionalLight(0xffffff, 1.9); key.position.set(-1.2, 1.6, 2.5); scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.8); fill.position.set(2.0, 0.4, 2.0); scene.add(fill);
  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    // en pantallas verticales se abre el campo de vision para que la carita ocupe lo mismo respecto al lado menor
    camera.fov = camera.aspect >= 1 ? 35 : 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(17.5)) / camera.aspect) * 180 / Math.PI;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();
  // circulo (px) que ocupa la carita en pantalla: centro del grupo y un radio en el mundo proyectado
  const _a = new THREE.Vector3(), _b = new THREE.Vector3();
  const faceCircle = (root, worldR = 0.42) => {
    root.updateWorldMatrix(true, false);
    _a.setFromMatrixPosition(root.matrixWorld);
    _b.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(worldR * root.scale.x).add(_a);
    _a.project(camera); _b.project(camera);
    const x = (_a.x + 1) / 2 * innerWidth, y = (1 - _a.y) / 2 * innerHeight;
    return { x, y, r: Math.hypot((_b.x - _a.x) / 2 * innerWidth, (_b.y - _a.y) / 2 * innerHeight) };
  };
  const ndc = (e) => ({ x: (e.clientX / innerWidth) * 2 - 1, y: -(e.clientY / innerHeight) * 2 + 1 });
  return { THREE, renderer, scene, camera, ndc, faceCircle };
}

/** Panel de la mitad derecha (o inferior en vertical) donde se apilan las ventanas de chat, datos y resumen. */
export function getPane() {
  let p = document.getElementById('pane');
  if (!p) { p = document.createElement('div'); p.id = 'pane'; document.body.appendChild(p); }
  return p;
}

let toastTimer = 0;
export function toast(html, ms = 6000) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.innerHTML = html; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

const MAPBOX = 'https://unpkg.com/mapbox-gl@3.9.0/dist/';
const loadOnce = (el) => new Promise((ok, fail) => { el.onload = ok; el.onerror = () => fail(new Error('no se pudo cargar ' + (el.src || el.href))); document.head.appendChild(el); });
let globe = null, onGlobeClose = null, globeActive = false;   // globeActive: el usuario lo abrio y aun no lo cierra (aunque siga cargando)
export const globeOpen = () => globeActive;

/** Cierra el globo con fundido (el mapa queda cargado para reabrirlo al instante). */
export function closeGlobe() {
  if (!globeActive) return;
  globeActive = false;
  if (globe) globe.classList.remove('on');
  if (onGlobeClose) onGlobeClose();
}

/** Globo 3D de Mapbox a pantalla completa, sobre la misma página, enfocado en México. */
export async function openGlobe(onClose) {
  onGlobeClose = onClose || null;
  globeActive = true;
  if (globe) { globe.classList.add('on'); return; }
  try {
    const { token } = await (await fetch('/api/map-token')).json();
    if (!token) throw new Error('falta el token de Mapbox (MAPBOX_TOKEN o tools/geojson.io/.env)');
    const css = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: MAPBOX + 'mapbox-gl.css' });
    await Promise.all([loadOnce(css), loadOnce(Object.assign(document.createElement('script'), { src: MAPBOX + 'mapbox-gl.js' }))]);
    globe = document.createElement('div');
    globe.id = 'globe';
    globe.innerHTML = '<div id="globeMap"></div><button type="button" aria-label="Cerrar mapa"><i class="ti ti-x" aria-hidden="true"></i></button>';
    document.body.appendChild(globe);
    if (globeActive) requestAnimationFrame(() => globe && globe.classList.add('on'));
    globe.querySelector('button').addEventListener('click', closeGlobe);
    addEventListener('keydown', (e) => { if (e.key === 'Escape') closeGlobe(); });
    mapboxgl.accessToken = token;
    const map = new mapboxgl.Map({
      container: 'globeMap', style: 'mapbox://styles/mapbox/satellite-streets-v12', projection: 'globe',
      center: [-102.5, 23.6], zoom: Math.min(3.6, Math.max(0.8, Math.log2(innerHeight / 512) + 1.4)), pitch: 0, padding: innerHeight > innerWidth ? { top: Math.round(innerHeight * 0.28) } : { left: Math.round(innerWidth * 0.18) },   // deja sitio a Simi a la izquierda
    });
    map.addControl(new mapboxgl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.on('style.load', () => map.setFog({ color: 'rgb(186,210,235)', 'high-color': 'rgb(36,92,223)', 'horizon-blend': 0.03, 'space-color': 'rgb(8,10,20)', 'star-intensity': 0.7 }));
    map.on('error', (e) => toast('Mapa: ' + (e.error && e.error.message || 'error'), 8000));
  } catch (e) {
    globe?.remove(); globe = null;
    if (globeActive) { globeActive = false; if (onGlobeClose) onGlobeClose(); }
    toast('No se pudo abrir el mapa: ' + e.message, 9000);
  }
}
