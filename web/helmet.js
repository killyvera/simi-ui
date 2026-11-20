// helmet.js: casco de astronauta procedural para la cabeza flotante de Simi (tema Espacio).
// Casco BLANCO sólido: esfera con un hueco circular al frente (equivale a restar una esfera, con borde de grosor visible) y,
// insertado en el hueco, el CRISTAL del visor, que refleja una galaxia procedural (textura equirectangular que deriva despacio;
// la misma textura da un reflejo suave en el casco blanco). Collar inclinado hacia el frente con tres botones luminosos
// (azul, rojo, azul), borde del visor y dos módulos laterales con luz.
// El casco cuelga de un ancla que solo sigue posición y escala de Simi (simi-lite.js). La cúpula y el visor siguen la
// rotación de la cabeza con un ligero retardo; el collar y los botones quedan fijos (no giran con la cara).
// setAmount(0..1) lo hace aparecer / desaparecer con una animación suave.
// Colores: el casco es parte del disfraz de Simi y no cambia con el modo; la galaxia que refleja el visor sale de los tokens --galaxy-*
// (en claro, mas tenue) y se vuelve a dibujar al cambiar de tema o de modo (onModeChange). El casco vive lo que la pagina: no se suelta.
import * as THREE from 'three';
import { token, tokenNumber, tokenList, tokenAlpha, onModeChange } from './theme-tokens.js';

const GLASS_VERT = `
  varying vec3 vWN; varying vec3 vWP;
  void main() {
    vWN = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWP = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
// cristal: casi transparente, azulado en el borde (fresnel), destellos especulares y REFLEJO DE GALAXIA (equirectangular)
const GLASS_FRAG = `
  uniform float uOpacity; uniform float uTime; uniform sampler2D uGalaxy; varying vec3 vWN; varying vec3 vWP;
  void main() {
    vec3 N = normalize(vWN), V = normalize(cameraPosition - vWP);
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float f = pow(1.0 - ndv, 2.4);
    vec3 H1 = normalize(normalize(vec3(-0.45, 0.65, 0.6)) + V);
    vec3 H2 = normalize(normalize(vec3(0.7, -0.15, 0.5)) + V);
    float s1 = pow(max(dot(N, H1), 0.0), 70.0);
    float s2 = pow(max(dot(N, H2), 0.0), 35.0) * 0.5;
    vec3 tint = mix(vec3(0.50, 0.78, 1.0), vec3(0.85, 0.72, 1.0), clamp(N.y * 0.5 + 0.5, 0.0, 1.0));
    // reflejo: direccion reflejada -> coordenadas equirectangulares, con deriva lenta
    vec3 Rf = reflect(-V, N);
    vec2 uv = vec2(atan(Rf.z, Rf.x) / 6.2831853 + 0.5 + uTime * 0.006, asin(clamp(Rf.y, -1.0, 1.0)) / 3.1415927 + 0.5);
    vec3 gal = texture2D(uGalaxy, uv).rgb * (0.9 + 1.6 * f);
    float gl = dot(gal, vec3(0.299, 0.587, 0.114));
    vec3 col = mix(tint, vec3(0.96, 1.0, 1.0), f) + s1 + s2 + gal * 2.6;
    float a = (0.06 + f * 0.5 + s1 * 0.9 + s2 * 0.5 + gl * 2.4) * uOpacity;
    gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
  }`;

const easeOutBack = (t) => { const c = 1.5; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

/** Dibuja la galaxia en el canvas `c` con los tokens --galaxy-* del tema y modo actuales. */
function drawGalaxy(c) {
  const W = c.width, H = c.height;
  const g = c.getContext('2d');
  const rnd = (a, b) => a + Math.random() * (b - a);
  const k = Number.isFinite(tokenNumber('--galaxy-k')) ? tokenNumber('--galaxy-k') : 1;   // atenuacion de todo lo que brilla
  const [band1, band2] = tokenList('--galaxy-band'), neb = tokenList('--galaxy-nebula'), [bright1, bright2] = tokenList('--galaxy-bright');
  const dust = token('--galaxy-dust'), star = token('--galaxy-star'), star2 = token('--galaxy-star-2');
  g.globalAlpha = 1; g.filter = 'none';
  g.fillStyle = token('--galaxy-bg'); g.fillRect(0, 0, W, H);
  g.globalAlpha = k;
  const bandY = (x) => H * (0.5 + 0.17 * Math.sin((x / W) * Math.PI * 2 + 0.6));   // la banda sube y baja y cierra en el borde (sin costura)
  const blob = (x, y, r, stops) => {
    for (const dx of [-W, 0, W]) {     // se repite a izquierda y derecha para que no haya costura
      const gr = g.createRadialGradient(x + dx, y, 0, x + dx, y, r);
      stops.forEach(([o, col]) => gr.addColorStop(o, col));
      g.fillStyle = gr; g.beginPath(); g.arc(x + dx, y, r, 0, Math.PI * 2); g.fill();
    }
  };
  g.filter = 'blur(26px)';
  for (let i = 0; i < 60; i++) { const x = (i / 60) * W, r = rnd(110, 250); blob(x, bandY(x) + rnd(-40, 40), r, [[0, band1], [0.5, band2], [1, 'transparent']]); }
  for (let i = 0; i < 22; i++) { const x = rnd(0, W); blob(x, bandY(x) + rnd(-170, 170), rnd(80, 220), [[0, neb[i % neb.length]], [1, 'transparent']]); }
  g.filter = 'blur(14px)';                                           // carril de polvo oscuro
  for (let i = 0; i < 26; i++) { const x = (i / 26) * W + rnd(-30, 30); blob(x, bandY(x) + rnd(-12, 12), rnd(40, 90), [[0, dust], [1, 'transparent']]); }
  g.filter = 'none';
  for (let i = 0; i < 3600; i++) {                                    // estrellas, mas densas cerca de la banda
    const x = rnd(0, W), nearBand = i % 2 === 0;
    const y = nearBand ? Math.min(H - 1, Math.max(0, bandY(x) + rnd(-150, 150))) : rnd(0, H);
    g.globalAlpha = k * rnd(0.25, 1); g.fillStyle = Math.random() < 0.2 ? star2 : star;
    const s = rnd(0.5, 1.7); g.fillRect(x, y, s, s);
  }
  g.globalAlpha = k;
  for (let i = 0; i < 40; i++) { const x = rnd(0, W), y = rnd(0, H); blob(x, y, rnd(6, 16), [[0, bright1], [0.3, bright2], [1, 'transparent']]); }   // estrellas brillantes
  g.globalAlpha = 1;
}

/** Textura equirectangular de una galaxia: banda con polvo, nebulosas de color y estrellas (en un canvas; redraw() la repinta). */
function makeGalaxyTexture() {
  const c = document.createElement('canvas');
  c.width = 2048; c.height = 1024;
  drawGalaxy(c);
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.userData.redraw = () => { drawGalaxy(c); tex.needsUpdate = true; };
  return tex;
}

/** Halo de luz suave para los botones (sprite aditivo). */
function makeGlowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, tokenAlpha('--hi', 1)); gr.addColorStop(0.25, tokenAlpha('--hi', 0.55)); gr.addColorStop(1, tokenAlpha('--hi', 0));   // mascara blanca: la tine el sprite
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

const T = 0.075;   // grosor de la pared (en unidades de radio)

/** Esfera de radio 1 con un casquete frontal (+Z) de semiangulo `alpha` quitado (`keepCap` = solo ese casquete). */
function sphereWithFrontHole(alpha, keepCap = false) {
  const g = keepCap
    ? new THREE.SphereGeometry(1, 64, 40, 0, Math.PI * 2, 0, alpha)
    : new THREE.SphereGeometry(1, 64, 48, 0, Math.PI * 2, alpha, Math.PI - alpha);
  g.rotateX(Math.PI / 2);   // el polo +Y pasa a +Z: el hueco queda al frente
  return g;
}

/**
 * @param {{center: THREE.Vector3, reach: number}} fit  centro de la cabeza y distancia maxima de cualquier vertice (pelitos incluidos)
 * @param {{margin?: number, lower?: number, tilt?: number}} opts  margin: holgura sobre el ajuste exacto; lower: cuanto se sube el
 *        casco respecto a la cabeza (unidades del modelo); tilt: inclinacion de la base hacia el frente (grados)
 */
export function createHelmet(fit, { margin = 1.0, lower = 0.02, tilt = 25 } = {}) {
  const center = fit.center;
  const R = (fit.reach / (1 - T)) * margin;       // la pared interior queda justo por fuera del punto mas lejano (los pelitos)
  const ALPHA = THREE.MathUtils.degToRad(62);     // semiangulo del hueco frontal
  const ringY = -0.74;

  const group = new THREE.Group();                 // su escala anima la aparicion
  group.position.set(0, lower, 0);
  const rotShell = new THREE.Group();              // cúpula: sigue la cabeza con retardo
  const body = new THREE.Group();                  // geometria en unidades de radio (1 = casco), escalada por R
  body.scale.setScalar(R);
  rotShell.add(body);
  group.add(rotShell);
  const baseMount = new THREE.Group();             // collar y botones: sin giro de cabeza
  baseMount.scale.setScalar(R);
  baseMount.position.y = ringY * R;
  group.add(baseMount);

  const white = new THREE.MeshPhysicalMaterial({ color: 0xf4f6fb, roughness: 0.34, metalness: 0.05, clearcoat: 0.6, clearcoatRoughness: 0.22, envMapIntensity: 0.0 });
  const inner = new THREE.MeshStandardMaterial({ color: 0x8fa0bd, roughness: 0.6, metalness: 0.1, side: THREE.BackSide });
  const gray = new THREE.MeshStandardMaterial({ color: 0x9aa6b8, roughness: 0.4, metalness: 0.5 });
  const glowCyan = new THREE.MeshBasicMaterial({ color: 0x7fe3ff });

  // casco: pared exterior blanca + pared interior + borde del hueco con grosor
  body.add(new THREE.Mesh(sphereWithFrontHole(ALPHA), white));
  const wall = new THREE.Mesh(sphereWithFrontHole(ALPHA), inner);
  wall.scale.setScalar(1 - T);
  body.add(wall);
  const edgeR = Math.sin(ALPHA), edgeZ = Math.cos(ALPHA);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(edgeR * (1 - T / 2), T * 0.62, 16, 96), white);
  rim.position.z = edgeZ * (1 - T / 2); body.add(rim);
  const rimGlow = new THREE.Mesh(new THREE.TorusGeometry(edgeR * (1 - T * 1.2), T * 0.16, 8, 96), glowCyan);
  rimGlow.position.z = edgeZ * (1 - T * 1.2) + 0.012; body.add(rimGlow);

  // cristal del visor (casquete insertado en el hueco, un pelo por fuera de la pared)
  const glassMat = new THREE.ShaderMaterial({ uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 }, uGalaxy: { value: null } }, vertexShader: GLASS_VERT, fragmentShader: GLASS_FRAG, transparent: true, depthWrite: false });
  const glass = new THREE.Mesh(sphereWithFrontHole(ALPHA + 0.045, true), glassMat);
  glass.scale.setScalar(1.015);
  glass.renderOrder = 10;
  body.add(glass);

  // base: collar inclinado hacia el frente (tilt grados); botones en baseMount (no giran con la cabeza)
  const ringR = Math.sqrt(1 - ringY * ringY), tube = 0.13;
  const base = new THREE.Group();
  base.rotation.x = THREE.MathUtils.degToRad(tilt);   // + = el frente baja
  base.scale.setScalar(0.97);                          // base 3 % mas pequena
  baseMount.add(base);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(ringR + 0.02, tube, 24, 72), white);
  collar.rotation.x = Math.PI / 2; base.add(collar);
  const band = new THREE.Mesh(new THREE.TorusGeometry(ringR + 0.02, tube + 0.015, 12, 72), gray);
  band.rotation.x = Math.PI / 2; band.position.y = -0.055; band.scale.set(1, 1, 0.32); base.add(band);

  // tres botones luminosos (azul, rojo, azul) sobre el frente del collar, con un halo de luz que late
  const glowTex = makeGlowTexture();
  const buttons = [];
  const palette = [0x3aa0ff, 0xff3b3b, 0x3aa0ff];
  [-0.24, 0, 0.24].forEach((az, i) => {
    const rho = ringR + 0.02 + tube * Math.cos(Math.PI / 4), y = tube * Math.sin(Math.PI / 4);   // sobre el hombro exterior del toro
    const n = new THREE.Vector3(Math.sin(az) * Math.SQRT1_2, Math.SQRT1_2, Math.cos(az) * Math.SQRT1_2);   // normal de la superficie ahi
    const pos = new THREE.Vector3(Math.sin(az) * rho, y, Math.cos(az) * rho);
    const mat = new THREE.MeshBasicMaterial({ color: palette[i] });
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.042, 0.032, 20), mat);
    btn.position.copy(pos).addScaledVector(n, 0.01);
    btn.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    base.add(btn);
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.01, 8, 24), gray);
    bezel.position.copy(pos).addScaledVector(n, 0.006);
    bezel.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    base.add(bezel);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: palette[i], transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.position.copy(pos).addScaledVector(n, 0.032); halo.scale.setScalar(0.2);
    base.add(halo);
    buttons.push({ mat, halo, red: i === 1, k: i });
  });

  // modulos laterales (comunicaciones): cilindro blanco con anillo luminoso
  for (const side of [-1, 1]) {
    const mod = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.15, 32), white);
    mod.rotation.z = Math.PI / 2; mod.position.set(side * 1.0, 0.02, -0.05); body.add(mod);
    const lens = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.02, 8, 32), glowCyan);
    lens.rotation.y = Math.PI / 2; lens.position.set(side * 1.08, 0.02, -0.05); body.add(lens);
  }

  // todos los materiales se desvanecen con la aparicion
  const fadeMats = [white, inner, gray, glowCyan, ...buttons.map((b) => b.mat)];
  for (const m of fadeMats) m.transparent = true;
  group.visible = false;
  let target = 0, t = 0, time = 0, galaxy = null;
  onModeChange(() => galaxy?.userData.redraw());   // la galaxia sigue al modo (si ya se dibujo)
  const headQ = new THREE.Quaternion();
  return {
    group, radius: R, headCenter: center,
    amount: () => t,
    setLower(y) { group.position.y = y; },
    setHeadRotation(q) { headQ.copy(q); },
    setAmount(v) {
      target = v ? 1 : 0;
      if (v && !galaxy) {   // la galaxia se dibuja la primera vez que se muestra el casco (no cuesta nada en otros temas)
        galaxy = makeGalaxyTexture();
        glassMat.uniforms.uGalaxy.value = galaxy;
        white.envMap = galaxy; white.envMapIntensity = 0.5; white.needsUpdate = true;
      }
    },
    /** llamar cada cuadro. cycleT (s, opcional): reloj del bucle de 4 s del video del mapa (simi-video.js); con el, los pulsos
     *  usan periodos que dividen 4 s y la galaxia queda quieta, asi el casco se repite igual en el video y en el 3D. */
    update(dt, cycleT) {
      const looped = cycleT !== undefined;
      time = looped ? cycleT : time + dt;
      t += (target - t) * (1 - Math.exp(-dt * 5));
      if (Math.abs(target - t) < 0.002) t = target;
      group.visible = t > 0.003;
      if (!group.visible) { rotShell.quaternion.identity(); return; }
      rotShell.quaternion.slerp(headQ, 1 - Math.exp(-dt * 4.2));
      group.scale.setScalar(Math.max(0.001, 0.5 + 0.5 * easeOutBack(Math.min(1, t))));
      const o = Math.min(1, t * 1.3);
      glassMat.uniforms.uOpacity.value = o;
      glassMat.uniforms.uTime.value = looped ? 0 : time;
      for (const m of fadeMats) m.opacity = o;
      const wr = looped ? Math.PI : 2.6, wb = looped ? Math.PI / 2 : 1.7;
      for (const b of buttons) {   // luz ligera: el rojo late despacio, los azules respiran con desfase
        const pulse = b.red ? 0.45 + 0.55 * Math.max(0, Math.sin(time * wr)) : 0.72 + 0.28 * Math.sin(time * wb + b.k * 1.3);
        b.halo.material.opacity = o * pulse * 0.9;
      }
    },
  };
}
