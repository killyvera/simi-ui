// helmet.js: casco de astronauta procedural para la cabeza flotante de Simi (tema Espacio).
// Casco BLANCO sólido: una esfera con un hueco esférico circular al frente (equivale a restar una esfera: el casco es la
// esfera menos un casquete frontal, con borde de grosor visible) y, insertado en ese hueco, el CRISTAL del visor. Además:
// collar con vivo naranja, borde del visor, dos módulos laterales con luz y una lámpara superior.
// Se dimensiona con la caja de la cabeza (Box3) y cuelga del modelo, así que gira con el avatar.
// setAmount(0..1) lo hace aparecer / desaparecer con una animación suave.
import * as THREE from 'three';

const GLASS_VERT = `
  varying vec3 vN; varying vec3 vV;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;
// cristal del visor: casi transparente al centro, azulado y mas opaco en el borde (fresnel), con destellos especulares
const GLASS_FRAG = `
  uniform float uOpacity; varying vec3 vN; varying vec3 vV;
  void main() {
    vec3 N = normalize(vN), V = normalize(vV);
    float f = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.4);
    vec3 H1 = normalize(normalize(vec3(-0.45, 0.65, 0.6)) + V);
    vec3 H2 = normalize(normalize(vec3(0.7, -0.15, 0.5)) + V);
    float s1 = pow(max(dot(N, H1), 0.0), 70.0);
    float s2 = pow(max(dot(N, H2), 0.0), 35.0) * 0.5;
    vec3 tint = mix(vec3(0.50, 0.78, 1.0), vec3(0.85, 0.72, 1.0), clamp(N.y * 0.5 + 0.5, 0.0, 1.0));   // ligero tornasol azul violeta
    vec3 col = mix(tint, vec3(0.96, 1.0, 1.0), f) + s1 + s2;
    float a = (0.07 + f * 0.5 + s1 * 0.9 + s2 * 0.5) * uOpacity;
    gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
  }`;

const easeOutBack = (t) => { const c = 1.5; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

/** Esfera de radio 1 con un casquete frontal (+Z) de semiangulo `alpha` quitado (`keepCap` = solo ese casquete). */
function sphereWithFrontHole(alpha, keepCap = false) {
  const g = keepCap
    ? new THREE.SphereGeometry(1, 64, 40, 0, Math.PI * 2, 0, alpha)
    : new THREE.SphereGeometry(1, 64, 48, 0, Math.PI * 2, alpha, Math.PI - alpha);
  g.rotateX(Math.PI / 2);   // el polo +Y pasa a +Z: el hueco queda al frente
  return g;
}

/** @param {THREE.Box3} box caja de la cabeza (espacio del modelo) */
export function createHelmet(box, { factor = 1.17, lower = 0.035 } = {}) {
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  const R = 0.5 * Math.max(size.x, size.y, size.z) * factor;   // radio del casco: ajustado a la cabeza (compacto)
  const ALPHA = THREE.MathUtils.degToRad(64);                 // semiangulo del hueco frontal: deja ver todo el rostro
  const T = 0.075;                                            // grosor de la pared (en unidades de radio)

  // El casco NO gira con la cara: cuelga de un ancla que solo sigue la posicion y la escala de Simi (ver simi-lite.js). Su centro
  // queda un poco ARRIBA del centro de la cabeza (lower * R), asi la cabeza se ve algo mas abajo dentro del visor.
  const group = new THREE.Group();      // su escala anima la aparicion
  group.position.set(0, lower * R, 0);
  const body = new THREE.Group();       // geometria en unidades de radio (1 = casco), escalada por R
  body.scale.setScalar(R);
  group.add(body);

  const white = new THREE.MeshPhysicalMaterial({ color: 0xf4f6fb, roughness: 0.36, metalness: 0.05, clearcoat: 0.55, clearcoatRoughness: 0.25 });
  const inner = new THREE.MeshStandardMaterial({ color: 0x8fa0bd, roughness: 0.6, metalness: 0.1, side: THREE.BackSide });
  const gray = new THREE.MeshStandardMaterial({ color: 0x9aa6b8, roughness: 0.4, metalness: 0.5 });
  const glowCyan = new THREE.MeshBasicMaterial({ color: 0x7fe3ff });
  const glowOrange = new THREE.MeshBasicMaterial({ color: 0xff8a3d });

  // casco: pared exterior blanca + pared interior (se ve a traves del cristal) + borde del hueco con grosor
  body.add(new THREE.Mesh(sphereWithFrontHole(ALPHA), white));
  const wall = new THREE.Mesh(sphereWithFrontHole(ALPHA), inner);
  wall.scale.setScalar(1 - T);
  body.add(wall);
  const edgeR = Math.sin(ALPHA), edgeZ = Math.cos(ALPHA);          // circulo del borde del hueco
  const rim = new THREE.Mesh(new THREE.TorusGeometry(edgeR * (1 - T / 2), T * 0.62, 16, 96), white);
  rim.position.z = edgeZ * (1 - T / 2); body.add(rim);
  const rimGlow = new THREE.Mesh(new THREE.TorusGeometry(edgeR * (1 - T * 1.2), T * 0.16, 8, 96), glowCyan);
  rimGlow.position.z = edgeZ * (1 - T * 1.2) + 0.012; body.add(rimGlow);

  // cristal: casquete esferico insertado en el hueco, un pelo por fuera de la pared para que se vea al frente
  const glassMat = new THREE.ShaderMaterial({ uniforms: { uOpacity: { value: 0 } }, vertexShader: GLASS_VERT, fragmentShader: GLASS_FRAG, transparent: true, depthWrite: false });
  const glass = new THREE.Mesh(sphereWithFrontHole(ALPHA + 0.045, true), glassMat);
  glass.scale.setScalar(1.015);
  glass.renderOrder = 10;               // despues de la cabeza (opaca)
  body.add(glass);

  // collar en la base: aro blanco con banda gris y vivo naranja
  const ringY = -0.8, ringR = Math.sqrt(1 - ringY * ringY);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(ringR + 0.02, 0.13, 24, 72), white);
  collar.rotation.x = Math.PI / 2; collar.position.y = ringY; body.add(collar);
  const band = new THREE.Mesh(new THREE.TorusGeometry(ringR + 0.02, 0.145, 12, 72), gray);
  band.rotation.x = Math.PI / 2; band.position.y = ringY - 0.055; band.scale.set(1, 1, 0.32); body.add(band);
  const vivo = new THREE.Mesh(new THREE.TorusGeometry(ringR + 0.02, 0.02, 8, 72), glowOrange);
  vivo.rotation.x = Math.PI / 2; vivo.position.y = ringY + 0.14; body.add(vivo);

  // modulos laterales (comunicaciones): cilindro blanco con anillo luminoso
  for (const side of [-1, 1]) {
    const mod = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.15, 32), white);
    mod.rotation.z = Math.PI / 2; mod.position.set(side * 1.0, 0.02, -0.05); body.add(mod);
    const lens = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.02, 8, 32), glowCyan);
    lens.rotation.y = Math.PI / 2; lens.position.set(side * 1.08, 0.02, -0.05); body.add(lens);
  }
  // lampara superior
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.1, 24), white);
  lamp.position.set(0, 0.98, 0.1); lamp.rotation.x = -0.25; body.add(lamp);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.078, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), glowOrange);
  bulb.position.set(0, 1.03, 0.12); bulb.rotation.x = -0.25; body.add(bulb);

  // todos los materiales se desvanecen con la aparicion
  const fadeMats = [white, inner, gray, glowCyan, glowOrange];
  for (const m of fadeMats) m.transparent = true;
  group.visible = false;
  let target = 0, t = 0;
  return {
    group, radius: R, headCenter: center,
    setAmount(v) { target = v ? 1 : 0; },
    amount: () => t,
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
