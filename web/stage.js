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
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();
  const ndc = (e) => ({ x: (e.clientX / innerWidth) * 2 - 1, y: -(e.clientY / innerHeight) * 2 + 1 });
  return { THREE, renderer, scene, camera, ndc };
}

let toastTimer = 0;
export function toast(html, ms = 6000) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.innerHTML = html; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

/** Abre el mapa (geojson.io local, :5173). Si no está arrancado, explica cómo instalarlo. */
export async function openMap() {
  const url = 'http://127.0.0.1:5173/';
  try {
    await fetch(url, { mode: 'no-cors' });
    window.open(url, '_blank', 'noopener');
  } catch (e) {
    toast('geojson.io local no está en marcha. Ejecuta <code>scripts\\setup-geojsonio.cmd</code> la primera vez y luego <code>scripts\\map.cmd</code>.', 9000);
  }
}
