// helmet.js: casco de astronauta procedural para la cabeza flotante de Simi (tema Espacio).
// Cupula de cristal (shader de fresnel + destellos), collar blanco con vivo naranja, marco del visor, dos modulos laterales
// con luz de comunicacion y una lampara superior. Se dimensiona con la caja de la cabeza (Box3) y se monta como hijo del modelo,
// asi gira con el avatar. setAmount(0..1) lo hace aparecer / desaparecer con una animacion suave.
import * as THREE from 'three';

const GLASS_VERT = `
  varying vec3 vN; varying vec3 vV;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;
// cristal: casi transparente al centro, mas opaco y azulado en el borde (fresnel) y dos destellos especulares
const GLASS_FRAG = `
  uniform float uOpacity; varying vec3 vN; varying vec3 vV;
  void main() {
    vec3 N = normalize(vN), V = normalize(vV);
    float f = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.6);
    vec3 H1 = normalize(normalize(vec3(-0.45, 0.65, 0.6)) + V);
    vec3 H2 = normalize(normalize(vec3(0.7, -0.15, 0.5)) + V);
    float s1 = pow(max(dot(N, H1), 0.0), 90.0);
    float s2 = pow(max(dot(N, H2), 0.0), 40.0) * 0.45;
    vec3 col = mix(vec3(0.55, 0.80, 1.0), vec3(0.95, 1.0, 1.0), f) + s1 + s2;
    float a = (0.04 + f * 0.55 + s1 * 0.9 + s2 * 0.5) * uOpacity;
    gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
  }`;

const easeOutBack = (t) => { const c = 1.5; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

/** @param {THREE.Box3} box caja de la cabeza (espacio del modelo) */
export function createHelmet(box) {
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  const R = 0.5 * Math.max(size.x, size.y, size.z) * 1.38;   // radio de la cupula: rodea la cabeza con holgura

  const group = new THREE.Group();      // en el centro de la cabeza; su escala anima la aparicion
  group.position.copy(center);
  const body = new THREE.Group();       // geometria en unidades de radio (1 = cupula), escalada por R
  body.scale.setScalar(R);
  group.add(body);

  const white = new THREE.MeshStandardMaterial({ color: 0xf2f5fa, roughness: 0.34, metalness: 0.15 });
  const gray = new THREE.MeshStandardMaterial({ color: 0x9aa6b8, roughness: 0.4, metalness: 0.5 });
  const glowCyan = new THREE.MeshBasicMaterial({ color: 0x7fe3ff });
  const glowOrange = new THREE.MeshBasicMaterial({ color: 0xff8a3d });

  // cupula de cristal
  const glassMat = new THREE.ShaderMaterial({ uniforms: { uOpacity: { value: 0 } }, vertexShader: GLASS_VERT, fragmentShader: GLASS_FRAG, transparent: true, depthWrite: false });
  const glass = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 40), glassMat);
  glass.renderOrder = 10;               // despues de la cabeza (opaca)
  body.add(glass);

  // collar: aro blanco grueso en la base de la cupula, con vivo naranja y banda gris
  const ringY = -0.8, ringR = Math.sqrt(1 - ringY * ringY);       // radio de la esfera a esa altura
  const collar = new THREE.Mesh(new THREE.TorusGeometry(ringR + 0.03, 0.14, 24, 72), white);
  collar.rotation.x = Math.PI / 2; collar.position.y = ringY; body.add(collar);
  const band = new THREE.Mesh(new THREE.TorusGeometry(ringR + 0.03, 0.155, 12, 72, Math.PI * 2), gray);
  band.rotation.x = Math.PI / 2; band.position.y = ringY - 0.06; band.scale.set(1, 1, 0.34); body.add(band);
  const vivo = new THREE.Mesh(new THREE.TorusGeometry(ringR + 0.03, 0.022, 8, 72), glowOrange);
  vivo.rotation.x = Math.PI / 2; vivo.position.y = ringY + 0.15; body.add(vivo);

  // marco del visor: aro delgado al frente (el rostro queda dentro)
  const z0 = 0.62, frameR = Math.sqrt(1 - z0 * z0);
  const frame = new THREE.Mesh(new THREE.TorusGeometry(frameR + 0.005, 0.05, 16, 80), white);
  frame.position.z = z0; body.add(frame);
  const frameIn = new THREE.Mesh(new THREE.TorusGeometry(frameR - 0.045, 0.012, 8, 80), glowCyan);
  frameIn.position.z = z0 + 0.005; body.add(frameIn);

  // modulos laterales (comunicaciones): cilindro blanco con anillo luminoso
  for (const side of [-1, 1]) {
    const mod = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.16, 32), white);
    mod.rotation.z = Math.PI / 2; mod.position.set(side * 0.99, 0.02, 0); body.add(mod);
    const lens = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.02, 8, 32), glowCyan);
    lens.rotation.y = Math.PI / 2; lens.position.set(side * 1.075, 0.02, 0); body.add(lens);
  }
  // lampara superior
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.1, 24), white);
  lamp.position.set(0, 0.99, 0.1); lamp.rotation.x = -0.25; body.add(lamp);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), glowOrange);
  bulb.position.set(0, 1.04, 0.12); bulb.rotation.x = -0.25; body.add(bulb);

  // todos los materiales se desvanecen con la aparicion
  const fadeMats = [white, gray, glowCyan, glowOrange];
  for (const m of fadeMats) m.transparent = true;
  group.visible = false;
  let target = 0, t = 0;
  return {
    group, radius: R,
    setAmount(v) { target = v ? 1 : 0; },
    /** llamar cada cuadro */
    update(dt) {
      t += (target - t) * (1 - Math.exp(-dt * 5));
      if (Math.abs(target - t) < 0.002) t = target;
      group.visible = t > 0.003;
      if (!group.visible) return;
      group.scale.setScalar(Math.max(0.001, 0.5 + 0.5 * easeOutBack(Math.min(1, t))));
      const o = Math.min(1, t * 1.3);
      glassMat.uniforms.uOpacity.value = o;
      for (const m of fadeMats) m.opacity = o;
    },
  };
}
