// simi-bake.js: horneado de la iluminacion y los materiales de Simi (prueba apagable: avatarBake en ui-mode.js, apagada por defecto).
// Cada malla se dibuja UNA vez en su espacio UV con su material completo (MeshPhysical: piel con sheen y clearcoat, ojos, bigote...)
// y las luces del escenario; el resultado (con el mismo tone mapping ACES y paso a sRGB que la pantalla) queda en una textura, y la
// malla pasa a un MeshBasicMaterial con esa textura: sin luces ni sombreado por pixel, solo leer un color. Los huesos y morphs
// siguen funcionando (la textura viaja con la malla). Lo que depende del punto de vista (brillos) se hornea desde la camara de
// frente: si la cabeza gira mucho el brillo gira con ella. Una malla sin UV (boca_interior) conserva su material.
//
//   const info = bakeSimi(simi, renderer, { lod })   // lod (1, 0.5, 0.3, 0.1) elige el tamano de las texturas
import * as THREE from 'three';
import { addStageLights } from './stage-look.js';

/** Lado de la textura de una malla: 1024 las grandes (la cabeza) y 512 las demas con el modelo completo; cada nivel de
 *  decimacion la reduce (50 % -> mitad, 30 % -> cuarta parte, 10 % -> octava parte). */
export function bakeSize(tris, lod = 1) {
  const base = tris > 4000 ? 1024 : 512;
  const k = lod >= 1 ? 1 : lod >= 0.5 ? 2 : lod >= 0.3 ? 4 : 8;
  return Math.max(32, base / k);
}

const QUAD_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
// rellena los texeles vacios (fuera de las islas UV) con el promedio de sus vecinos llenos: sin esto el filtrado de la textura
// mezcla el fondo vacio y aparecen costuras oscuras en los bordes de cada isla
const DILATE_FRAG = `uniform sampler2D tMap; uniform vec2 px; varying vec2 vUv;
void main() {
  vec4 c = texture2D(tMap, vUv);
  if (c.a > 0.5) { gl_FragColor = c; return; }
  vec4 s = vec4(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec4 n = texture2D(tMap, vUv + vec2(float(x), float(y)) * px); if (n.a > 0.5) s += vec4(n.rgb, 1.0); }
  gl_FragColor = s.a > 0.0 ? vec4(s.rgb / s.a, 1.0) : vec4(0.0);
}`;
// lineal HDR -> ACES (como la pantalla) -> sRGB al escribir (la textura destino es sRGB)
const FINAL_FRAG = `#include <common>
#include <tonemapping_pars_fragment>
uniform sampler2D tMap; varying vec2 vUv;
void main() {
  vec4 c = texture2D(tMap, vUv);
  gl_FragColor = vec4(ACESFilmicToneMapping(c.rgb), 1.0);
  #include <colorspace_fragment>
}`;

/** Hornea en sitio las mallas visibles de simi. renderer: el de la pagina (o el de la grabacion). Devuelve { meshes, texels, ms }. */
export function bakeSimi(simi, renderer, { lod = 1 } = {}) {
  const t0 = performance.now();
  const { root, model } = simi;
  // escena de horneado: las luces del escenario y Simi de frente, en reposo, a escala 1, en el origen como en la home
  const scene = new THREE.Scene();
  addStageLights(scene);
  const parent = root.parent;
  const saved = { pos: root.position.clone(), rot: root.rotation.clone(), scale: root.scale.clone() };
  scene.add(root);
  root.position.set(0, 0.45, 0); root.rotation.set(0, 0, 0); root.scale.setScalar(1);
  root.updateMatrixWorld(true);
  const cam = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  cam.position.set(0, 0.45, 3.2); cam.lookAt(0, 0.45, 0); cam.updateMatrixWorld(true);

  const meshes = [];
  model.traverse((o) => { if (o.isMesh && o.visible && o.geometry.attributes.uv) meshes.push(o); });
  const visibility = new Map();
  model.traverse((o) => { if (o.isMesh) visibility.set(o, o.visible); });

  const prev = { target: renderer.getRenderTarget(), clear: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), auto: renderer.autoClear };
  renderer.autoClear = false;
  const quadCam = new THREE.Camera();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene(); quadScene.add(quad);
  const dilate = new THREE.ShaderMaterial({ uniforms: { tMap: { value: null }, px: { value: new THREE.Vector2() } }, vertexShader: QUAD_VERT, fragmentShader: DILATE_FRAG });
  const finalMat = new THREE.ShaderMaterial({ uniforms: { tMap: { value: null } }, vertexShader: QUAD_VERT, fragmentShader: FINAL_FRAG });
  let texels = 0;

  for (const mesh of meshes) {
    const tris = (mesh.geometry.index ? mesh.geometry.index.count : mesh.geometry.attributes.position.count) / 3;
    const size = bakeSize(tris, lod);
    texels += size * size;
    // filtro lineal: la dilatacion lee en el centro de cada texel (da el valor exacto) y el paso final, que va a la mitad de
    // resolucion, cae entre 4 texeles y los promedia
    const hdr = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    // se hornea al DOBLE de resolucion y al final se promedia 2x2 (supermuestreo): con texturas chicas los triangulos menores
    // que un texel no se rasterizaban y dejaban manchas
    const ss = size * 2;
    const a = new THREE.WebGLRenderTarget(ss, ss, hdr), b = new THREE.WebGLRenderTarget(ss, ss, hdr);
    // 1) el material completo, dibujado en espacio UV (las luces y normales se siguen calculando en el mundo)
    const src = [].concat(mesh.material)[0];
    const m = src.clone();
    m.side = THREE.DoubleSide; m.depthTest = false; m.depthWrite = false; m.transparent = false;
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = 'attribute vec2 bakeUv;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n\tgl_Position = vec4(bakeUv * 2.0 - 1.0, 0.0, 1.0);');
      // en espacio UV una isla puede quedar "de espaldas": la normal no se voltea por eso
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'));
    };
    m.customProgramCacheKey = () => 'simi-bake';
    mesh.geometry.setAttribute('bakeUv', mesh.geometry.attributes.uv);
    for (const [o] of visibility) o.visible = o === mesh;
    const orig = mesh.material;
    mesh.material = m;
    renderer.setRenderTarget(a); renderer.setClearColor(0x000000, 0); renderer.clear();
    renderer.render(scene, cam);
    mesh.material = orig;
    m.dispose();
    mesh.geometry.deleteAttribute('bakeUv');
    // 2) dilatar 8 veces (ping-pong) para cubrir los bordes de las islas
    quad.material = dilate; dilate.uniforms.px.value.set(1 / ss, 1 / ss);
    let read = a, write = b;
    for (let i = 0; i < 8; i++) {
      dilate.uniforms.tMap.value = read.texture;
      renderer.setRenderTarget(write); renderer.clear(); renderer.render(quadScene, quadCam);
      [read, write] = [write, read];
    }
    // 3) tone mapping y sRGB a una textura de 8 bits con mipmaps (lo que se queda)
    const out = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.SRGBColorSpace });
    // filtro lineal: el centro de cada texel destino cae entre 4 texeles del horneado (promedio 2x2)
    quad.material = finalMat; finalMat.uniforms.tMap.value = read.texture;
    renderer.setRenderTarget(out); renderer.clear(); renderer.render(quadScene, quadCam);
    a.dispose(); b.dispose();
    // la malla pasa a un material sin luces con la textura horneada (ya trae tone mapping: no se aplica otra vez)
    const baked = new THREE.MeshBasicMaterial({ map: out.texture, toneMapped: false, name: (src.name || '') + '-baked' });
    mesh.userData.bakedTarget = out;
    mesh.userData.unbakedMaterial = orig;
    mesh.material = baked;
  }
  for (const [o, v] of visibility) o.visible = v;
  renderer.setRenderTarget(prev.target); renderer.setClearColor(prev.clear, prev.alpha); renderer.autoClear = prev.auto;
  dilate.dispose(); finalMat.dispose(); quad.geometry.dispose();
  // Simi vuelve a donde estaba
  if (parent) parent.add(root); else scene.remove(root);
  root.position.copy(saved.pos); root.rotation.copy(saved.rot); root.scale.copy(saved.scale);
  root.updateMatrixWorld(true);
  return { meshes: meshes.length, texels, ms: performance.now() - t0 };
}
