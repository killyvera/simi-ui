// simi-lite.js: cargador ligero de Dr. Simi para la home y la demo (el visor completo sigue en index.html).
// Carga el GLB, aplica materiales simples, reproduce idle y expresiones, "habla" con el clip `hablar` y mueve bigote, pelitos y
// orejas con los muelles de simi-springs.js (la fisica: la pagina llama a physics(dt) despues de mover la cabeza).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createHelmet } from './helmet.js';
import { createSprings } from './simi-springs.js';
import { getBuffer, getJson } from './assets.js';
import { decimate, buildLods } from './simi-lod.js';
import { avatarLod } from './ui-mode.js';

/** Niveles que prepara lod 'auto': home al 50 %, transiciones y la esquina del mapa al 30 % (home.js decide). */
export const LOD_AUTO_LEVELS = [0.5, 0.3];
const EXPRS = ['feliz', 'triste', 'enojado', 'sorpresa', 'miedo', 'asco', 'pensativo', 'guino'];
const FADE = 0.25;

// el interior de la boca viene como color por vertice (COLOR_0) en la cara; las demas piezas de piel sin color se rellenan de blanco
function whiteColors(g) { if (!g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3)); }
function materials() {
  const phys = (o) => new THREE.MeshPhysicalMaterial(o);
  return {
    piel: phys({ vertexColors: true, color: 0xf0b48a, roughness: 0.5, clearcoat: 0.18, clearcoatRoughness: 0.45, sheen: 0.35, sheenColor: new THREE.Color(0xffd6b5), sheenRoughness: 0.55 }),
    bigote: phys({ color: 0xf4f1ec, roughness: 0.7, sheen: 0.6, sheenColor: new THREE.Color(0xffffff) }),
    cejas: phys({ color: 0xefebe4, roughness: 0.7, sheen: 0.6, sheenColor: new THREE.Color(0xffffff) }),
    ojo: phys({ color: 0x050506, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 }),
    cabello: new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.45 }),
    lengua: phys({ color: 0xa04a58, roughness: 0.4 }),
    boca: phys({ color: 0xb4626c, roughness: 0.45 }),
    cavidad: phys({ color: 0xc85d66, roughness: 0.5 }),
  };
}

// expresiones de produccion: web/model/produccion.json (lo escribe el animador al guardar). Cada entrada reemplaza el clip del GLB
// con ese nombre; sin archivo o sin red quedan los clips del GLB.
async function aplicarProduccion(mixer, actions) {
  try {
    const doc = await getJson('model/produccion.json');
    for (const [nombre, json] of Object.entries(doc.expresiones || {})) {
      if (json && Array.isArray(json.tracks)) actions[nombre] = mixer.clipAction(THREE.AnimationClip.parse(json));
    }
  } catch (e) { /* sin archivo: se quedan los clips del GLB */ }
}

/** Carga a Simi. Devuelve { root, pick, nosePosition, expr, say, stop, setHelmet, helmetAnchor, followHelmet, update, physics }.
 *  El GLB viene del registro compartido (assets.js): si la pantalla de carga ya lo descargo, aqui solo se analiza. onProgress(loaded, total) opcional.
 *  lod: fraccion de triangulos (simi-lod.js) fija (1, 0.5, 0.3, 0.1) o 'auto' (prepara 0.5 y 0.3 y la pagina elige con setLod);
 *  por defecto la del interruptor avatarLod() de ui-mode.js. */
export function loadSimi(url = 'model/head_rigged.glb', { onProgress, lod = avatarLod() } = {}) {
  return new Promise((resolve, reject) => {
    getBuffer(url, { onProgress }).then((buffer) => new GLTFLoader().parse(buffer, url.replace(/[^/]*$/, ''), async (gltf) => {
      const root = new THREE.Group();
      const model = gltf.scene;
      root.add(model);
      const mats = materials();
      const meshes = [];
      model.traverse((o) => {
        if (!o.isMesh) return;
        if (o.material && o.material.name === 'piel') whiteColors(o.geometry);
        if (o.material && mats[o.material.name]) o.material = mats[o.material.name];
        if (o.name === 'cabeza_1' || o.name === 'cabeza_2') o.visible = false;   // ojos animados: las cuencas ocultas
        o.frustumCulled = false;   // malla con huesos: el bounding box de reposo no sirve
        if (o.visible) meshes.push(o);
      });
      // menos triangulos; vertices, huesos y morphs intactos. 'auto': varios niveles listos para cambiar al vuelo (setLod)
      const lodCtl = lod === 'auto' ? await buildLods(model, LOD_AUTO_LEVELS) : null;
      if (lodCtl) lodCtl.set(LOD_AUTO_LEVELS[0]);
      const lodInfo = lodCtl ? { before: lodCtl.tris[1], after: lodCtl.tris[LOD_AUTO_LEVELS[0]], ms: lodCtl.ms, tris: lodCtl.tris }
        : lod < 1 ? await decimate(model, lod) : null;

      // El casco no cuelga del modelo (giraria con la cara): va en un ancla aparte que la pagina agrega a la escena y que
      // followHelmet() mantiene sobre la cabeza copiando posicion y escala de root, sin su rotacion. Su tamano se ajusta al
      // vertice MAS LEJANO de toda la malla (pelitos incluidos) respecto al centro de la cabeza, asi queda justo, sin rozar nada.
      root.updateMatrixWorld(true);
      const headBox = new THREE.Box3();
      model.traverse((o) => { if (o.isMesh && o.visible && !o.name.startsWith('cabello')) headBox.union(new THREE.Box3().setFromObject(o)); });
      const headCenter = headBox.getCenter(new THREE.Vector3());
      const HELMET_LOWER = 0.02;                                   // el casco se sube un poco: la cabeza queda algo mas abajo
      const fitCenter = headCenter.clone().add(new THREE.Vector3(0, HELMET_LOWER, 0));
      let reach = 0;
      const _vp = new THREE.Vector3();
      model.traverse((o) => {
        if (!o.isMesh || !o.visible) return;
        const pos = o.geometry.attributes.position, step = o.name.startsWith('cabello') ? 1 : 2;
        for (let i = 0; i < pos.count; i += step) { o.getVertexPosition(i, _vp).applyMatrix4(o.matrixWorld); reach = Math.max(reach, _vp.distanceTo(fitCenter)); }
      });
      const helmet = createHelmet({ center: headCenter, reach }, { lower: HELMET_LOWER });
      const helmetAnchor = new THREE.Group();
      helmetAnchor.add(helmet.group);
      const _o = new THREE.Vector3();
      const followHelmet = () => {
        _o.copy(model.position).add(helmet.headCenter).multiplyScalar(root.scale.x).add(root.position);
        helmetAnchor.position.copy(_o);
        helmetAnchor.scale.copy(root.scale);
        root.updateMatrixWorld(true);
        helmet.setHeadRotation(root.quaternion);
      };

      const mixer = new THREE.AnimationMixer(model);
      const actions = {};
      for (const clip of gltf.animations) actions[clip.name] = mixer.clipAction(clip);
      await aplicarProduccion(mixer, actions);
      const idle = actions.idle;
      if (idle) idle.play();
      const springs = createSprings(model);   // fisica del bigote, los pelitos y las orejas (simi-springs.js)

      // los ojos nunca quedan entreabiertos al mezclar expresiones: cerrados (0.1), abiertos (1) o muy abiertos (> 1)
      const eyes = ['eye_L', 'eye_R'].map((n) => model.getObjectByName(n)).filter(Boolean);
      const snapEyes = () => { for (const b of eyes) b.scale.y = b.scale.y < 0.55 ? 0.1 : Math.max(1, b.scale.y); };
      let current = null, holdTimer = 0, speakTimer = 0;
      const fadeTo = (a) => {
        if (current === a) return;
        if (current) current.fadeOut(FADE);
        current = a;
        if (a) a.reset().setEffectiveWeight(1).fadeIn(FADE).play();
        if (idle) { if (a) idle.fadeOut(FADE); else idle.reset().fadeIn(FADE).play(); }
      };

      /** Expresión sostenida `secs` segundos (0 = hasta la siguiente). */
      function expr(name, secs = 2.5) {
        const a = actions[name];
        clearTimeout(holdTimer);
        if (!a || name === 'neutro') { fadeTo(null); return; }
        a.setLoop(THREE.LoopRepeat, Infinity);
        fadeTo(a);
        if (secs > 0) holdTimer = setTimeout(() => fadeTo(null), secs * 1000);
      }

      /** Habla: mueve la boca con el clip `hablar` mientras dura el texto; las etiquetas [feliz] fijan la expresión.
       *  opts.secs: duración exacta (la de un audio que suena a la vez, voice-clips.js); sin ella se estima por el texto. */
      function say(text, onEnd, opts = {}) {
        stop();
        const first = (text.match(/\[([a-zñ_]+)(?::[\d.,]+)?\]/i) || [])[1];
        const clean = text.replace(/\[[^\]]*\]/g, '').trim();
        const secs = opts.secs > 0 ? opts.secs : Math.min(20, Math.max(1.2, clean.length * 0.065));
        const talk = actions.hablar;
        if (talk) { talk.setLoop(THREE.LoopRepeat, Infinity); talk.reset().fadeIn(FADE).play(); }
        if (first && EXPRS.includes(first.toLowerCase())) expr(first.toLowerCase(), secs);
        speakTimer = setTimeout(() => {
          if (talk) talk.fadeOut(FADE);
          if (onEnd) onEnd();
        }, secs * 1000);
        return secs;
      }
      function stop() {
        clearTimeout(speakTimer);
        if (actions.hablar) actions.hablar.fadeOut(FADE);
      }

      const ray = new THREE.Raycaster();
      const _v = new THREE.Vector2();
      /** Raycast desde coordenadas normalizadas (-1..1). Devuelve { hit, nose } o null. */
      function pick(ndc, camera) {
        _v.set(ndc.x, ndc.y);
        ray.setFromCamera(_v, camera);
        const hits = ray.intersectObjects(meshes, false);
        if (!hits.length) return null;
        return { hit: hits[0], nose: hits[0].object.name.startsWith('nariz') || hits[0].object.parent?.name === 'nariz' };
      }
      const nariz = model.getObjectByName('nariz');
      const _box = new THREE.Box3();
      function nosePosition(target = new THREE.Vector3()) {
        if (!nariz) return target.set(0, 0.45, 0.45).applyMatrix4(root.matrixWorld);
        root.updateMatrixWorld(true);
        _box.setFromObject(nariz).getCenter(target);
        return target;
      }
      resolve({ root, model, pick, lod, lodInfo,
        /** Nivel de decimacion actual (1 = completo). */
        lodLevel: () => (lodCtl ? lodCtl.current : lod),
        /** Solo con lod 'auto': cambia de nivel al vuelo (uno de LOD_AUTO_LEVELS o 1). */
        setLod: lodCtl ? (r) => lodCtl.set(r) : null, nosePosition, expr, say, stop, actions, helmetAnchor, followHelmet,
        setHelmet: (on) => helmet.setAmount(on),
        setHelmetLower: (y) => helmet.setLower(y),
        // cada cuadro: los huesos con muelle vuelven a lo que escribio el mixer (sin el muelle encima), el mixer escribe el clip y se guarda
        // cycleT (opcional): reloj del bucle del video del mapa (simi-video.js); el casco lo usa para repetirse igual
        update: (dt, cycleT) => { springs.restore(); mixer.update(dt); snapEyes(); springs.save(); helmet.update(dt, cycleT); },
        /** Libera geometrias, materiales y texturas (la copia que graba el video del mapa se tira al terminar). */
        dispose: () => { mixer.stopAllAction(); for (const g of [root, helmetAnchor]) g.traverse((o) => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) { for (const v of Object.values(m)) if (v?.isTexture) v.dispose(); m.dispose(); } }); },
        // despues de colocar y girar la cabeza: los muelles leen ese movimiento y suman su giro. La ganancia se divide por la escala del
        // avatar porque las aceleraciones se miden en el mundo (una Simi pequena se mueve menos y respondia menos)
        physics: (dt, gain = 1) => springs.update(dt, gain / Math.max(0.05, root.scale.x)),
        // hay algo que mostrar ademas del reposo: una expresion o el habla sonando, o el reposo aun volviendo a su peso
        active: () => Object.values(actions).some((a) => a !== idle && a.isRunning() && a.getEffectiveWeight() > 0.001)
          || (!!idle && idle.getEffectiveWeight() < 0.999) });
    }, reject), reject);
  });
}
