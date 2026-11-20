// stage-look.js: como se ve Simi (luces y ajustes de color del lienzo). Una sola fuente para la home (stage.js), la grabacion del
// video del mapa (simi-video.js), el horneado (simi-bake.js) y la vista previa de decimacion (lod-preview.html): si se cambia
// aqui, todo sigue empatando.
import * as THREE from 'three';

export function setupStageRenderer(renderer) {
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
}

export function addStageLights(scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6b5a4c, 1.1));
  const key = new THREE.DirectionalLight(0xffffff, 1.9); key.position.set(-1.2, 1.6, 2.5); scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.8); fill.position.set(2.0, 0.4, 2.0); scene.add(fill);
}
