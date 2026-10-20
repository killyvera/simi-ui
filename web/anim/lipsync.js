// Lipsync del animador: la misma tabla de visemas y fonemas que web/index.html, pero como funcion pura
// (texto -> curva por cuadro) para poder previsualizarla en la linea de tiempo y hornearla en fotogramas clave.
import * as THREE from 'three';

// objetivos de visema: sy/sx escalan el interior de la boca, jaw/tongue son angulos, lip/corner son desplazamientos
export const VIS = {
  v_rest: { sy: 0.15, sx: 1.00, jaw: 0.00,  lip: 0.000,  corner: 0.000, tongue: 0.00, round: 0, arc: 0, open: 0 },
  v_mbp:  { sy: 0.02, sx: 1.00, jaw: 0.00,  lip: -0.006, corner: 0.000, tongue: 0.00, open: 0 },
  v_aa:   { sy: 2.00, sx: 1.08, jaw: 0.21,  lip: 0.000,  corner: 0.000, tongue: 0.20, open: 1 },
  v_ee:   { sy: 1.00, sx: 1.16, jaw: 0.10,  lip: 0.000,  corner: 0.010, tongue: -0.10, open: 1 },
  v_oo:   { sy: 1.50, sx: 0.60, jaw: 0.11,  lip: -0.012, corner: 0.000, tongue: 0.10, round: 0.5, arc: 1, open: 1 },
  v_uu:   { sy: 0.90, sx: 0.45, jaw: 0.07,  lip: -0.012, corner: 0.000, tongue: 0.05, open: 1 },
  v_fv:   { sy: 0.45, sx: 1.20, jaw: 0.06,  lip: -0.010, corner: 0.000, tongue: 0.00, open: 0.6 },
  v_ltd:  { sy: 0.70, sx: 1.20, jaw: 0.07,  lip: 0.000,  corner: 0.000, tongue: -0.35, open: 0.7 },
  v_ss:   { sy: 0.60, sx: 1.30, jaw: 0.08,  lip: 0.000,  corner: 0.000, tongue: -0.20, open: 0.7 },
};
export const REST = VIS.v_rest;
export const VIS_LABELS = { v_rest: 'Reposo', v_mbp: 'M B P', v_aa: 'A', v_ee: 'E / I', v_oo: 'O', v_uu: 'U', v_fv: 'F V', v_ltd: 'L T D', v_ss: 'S' };

const VOW = {
  a: ['v_aa', 150, 1], á: ['v_aa', 175, 1.15], e: ['v_ee', 150, 1], é: ['v_ee', 175, 1.15],
  i: ['v_ee', 130, 0.85], í: ['v_ee', 155, 1.1], o: ['v_oo', 150, 1], ó: ['v_oo', 175, 1.15],
  u: ['v_uu', 140, 1], ú: ['v_uu', 165, 1.1], ü: ['v_uu', 140, 1],
};
const CONS = {
  b: ['v_mbp', 60], p: ['v_mbp', 60], m: ['v_mbp', 85], f: ['v_fv', 105], v: ['v_fv', 105],
  s: ['v_ss', 105], z: ['v_ss', 105], x: ['v_ss', 110], j: ['v_ss', 105],
  t: ['v_ltd', 60], d: ['v_ltd', 60], n: ['v_ltd', 85], l: ['v_ltd', 80], r: ['v_ltd', 80],
  k: ['v_ltd', 60], q: ['v_ltd', 60], g: ['v_ltd', 60], c: ['v_ltd', 60], ñ: ['v_ltd', 85],
  y: ['v_ee', 70], w: ['v_uu', 70], h: ['v_rest', 40],
};
const PAUSE = { space: 90, comma: 220, end: 380, newline: 340 };

export function phonemes(text) {
  const s = text.toLowerCase();
  const out = [];
  let seed = 7;                                  // jitter determinista: el mismo texto suena igual
  const jitter = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return 0.92 + 0.16 * (seed / 0x7fffffff); };
  const push = (v, ms, extra = {}) => out.push({ v, ms: ms * jitter(), amp: 1, ...extra });
  let i = 0;
  while (i < s.length) {
    const ch = s[i], nx = s[i + 1] || '', pair = ch + nx;
    if (ch === '\n') { push('v_rest', PAUSE.newline); i++; continue; }
    if (/\s/.test(ch)) { if (out.length && out[out.length - 1].v !== 'v_rest') push('v_rest', PAUSE.space); i++; continue; }
    if ('.!?…'.includes(ch)) { push('v_rest', PAUSE.end, { emph: ch === '!' ? 'x' : ch === '?' ? 'q' : null }); i++; continue; }
    if (',;:'.includes(ch)) { push('v_rest', PAUSE.comma); i++; continue; }
    if (VOW[ch]) { const [v, ms, amp] = VOW[ch]; push(v, ms, { amp }); i++; continue; }
    if (pair === 'ch') { push('v_ss', 110); i += 2; continue; }
    if (pair === 'll') { push('v_ltd', 80); i += 2; continue; }
    if (pair === 'rr') { push('v_ltd', 110); i += 2; continue; }
    if (pair === 'qu') { push('v_ltd', 60); i += 2; continue; }
    if (pair === 'gu' && 'eéií'.includes(s[i + 2] || '')) { push('v_ltd', 60); i += 2; continue; }
    if ((ch === 'c' || ch === 'g') && 'eéií'.includes(nx)) { push('v_ss', 105); i++; continue; }
    if (CONS[ch]) { const [v, ms] = CONS[ch]; push(v, ms); i++; continue; }
    i++;
  }
  return out;
}

// Simula la boca de index.html (updateLipsync) a paso fijo y devuelve el estado de cada cuadro.
//  segments: [{expr, intensity, text}] de Emotive.parseEmotiveText (o un solo segmento sin etiqueta)
//  opts: rate (velocidad), gain (amplitud de la boca), fps (muestras por segundo)
export function simulate(segments, { rate = 0.9, gain = 1, fps = 60, tail = 0.35 } = {}) {
  const seq = [], marks = [];
  let ms = 0;
  for (const sg of segments) {
    const list = phonemes(sg.text);
    if (!list.length) continue;
    marks.push({ t: ms / (1000 * rate), expr: sg.expr, intensity: sg.intensity });
    for (const p of list) { p.start = ms; ms += p.ms; p.end = ms; seq.push(p); }
  }
  const speechDur = ms / (1000 * rate);
  const dur = seq.length ? speechDur + tail : 0;
  const n = Math.ceil(dur * fps) + 1;
  const dt = 1 / fps;
  const cur = { ...REST };
  let lipW = 0, emph = 0, qTilt = 0, pos = 0, clock = 0, tSpeak = 0;
  const frames = [];
  for (let i = 0; i < n; i++) {
    let target = REST, amp = 1, lipT = 0, emphT = 0, qT = 0;
    const speaking = seq.length && pos < seq.length;
    if (speaking) {
      clock += dt * 1000 * rate;
      tSpeak += dt;
      while (pos < seq.length && clock >= seq[pos].end) pos++;
      if (pos < seq.length) {
        const p = seq[pos];
        target = VIS[p.v]; amp = p.amp;
        lipT = p.v === 'v_rest' ? 0 : 1;
        if (p.emph === 'x') emphT = 1; else if (p.emph === 'q') { emphT = 0.6; qT = 1; }
      }
    }
    lipW += (lipT - lipW) * (1 - Math.exp(-dt * (lipT ? 12 : 30)));
    emph += (emphT - emph) * (1 - Math.exp(-dt * 8));
    qTilt += (qT - qTilt) * (1 - Math.exp(-dt * 8));
    const k = 1 - Math.exp(-dt * 18);
    const tg = {
      sy: REST.sy + (target.sy - REST.sy) * amp * gain, sx: REST.sx + (target.sx - REST.sx) * amp * gain,
      jaw: target.jaw * amp * gain, lip: target.lip * gain, corner: target.corner * gain, tongue: target.tongue * gain,
      round: target.round || 0, arc: target.arc || 0, open: target.open === undefined ? 1 : target.open,
    };
    for (const key of Object.keys(tg)) cur[key] += (tg[key] - (cur[key] || 0)) * k;
    frames.push({ lipW, emph, qTilt, bob: Math.sin(tSpeak * Math.PI * 2 * 2.4) * 0.02 * lipW, ...cur });
  }
  return { dur, fps, frames, marks, seq: seq.map((p) => ({ v: p.v, t0: p.start / (1000 * rate), t1: p.end / (1000 * rate) })) };
}

export function sampleLip(sim, t) {
  if (!sim || !sim.frames.length || t < 0) return null;
  const i = Math.min(sim.frames.length - 1, Math.round(t * sim.fps));
  return sim.frames[i];
}

const AX = new THREE.Vector3(1, 0, 0), AZ = new THREE.Vector3(0, 0, 1);
const _dq = new THREE.Quaternion(), _rel = new THREE.Quaternion(), _ov = new THREE.Vector3(), _pq = new THREE.Quaternion();
const clamp01 = (x) => Math.min(1, Math.max(0, x));

const _pq2 = new THREE.Quaternion(), _ov2 = new THREE.Vector3();
function addWorldUp(bone, dz) {   // desplazamiento vertical del mundo en el espacio del padre del hueso
  if (!bone || !bone.parent || !dz) return;
  bone.parent.updateWorldMatrix(true, false);
  bone.parent.getWorldQuaternion(_pq2).invert();
  bone.position.add(_ov2.set(0, dz, 0).applyQuaternion(_pq2));
}

// Aplica un cuadro de lipsync sobre la pose de la expresion (regla de index.html applyControls, sin los sliders manuales).
// rig: { bone(name), rest(name) -> {p,q,s}, names: [todos los huesos] }
export function applyLip(rig, f, { gestures = true } = {}) {
  if (!f) return;
  const jaw = rig.bone('jaw'), tongue = rig.bone('tongue'), lipU = rig.bone('lip_U'), mouth = rig.bone('mouth');
  const cL = rig.bone('corner_L'), cR = rig.bone('corner_R');
  const w = f.lipW;
  const openAmt = w * clamp01(f.open === undefined ? 1 : f.open);
  if (openAmt > 0) for (const n of ['lip_U', 'lip_UL', 'lip_UR', 'lip_D', 'lip_DL', 'lip_DR']) {
    const b = rig.bone(n); if (b) b.position.lerp(rig.rest(n).p, openAmt);
  }
  if (mouth) { mouth.scale.x = mouth.scale.x * (1 - w) + f.sx * w; mouth.scale.y = mouth.scale.y * (1 - w) + f.sy * w; }
  const held = (bone, rest) => { _rel.copy(rest).invert().multiply(bone.quaternion); const s = _rel.w < 0 ? -1 : 1; return 2 * Math.atan2(s * _rel.x, s * _rel.w); };
  if (jaw) { const r = rig.rest('jaw').q; jaw.quaternion.copy(r).multiply(_dq.setFromAxisAngle(AX, held(jaw, r) * (1 - w) + f.jaw * w)); }
  if (tongue) { const r = rig.rest('tongue').q; tongue.quaternion.copy(r).multiply(_dq.setFromAxisAngle(AX, held(tongue, r) * (1 - w) + f.tongue * w)); }
  if (lipU) lipU.position.y += f.lip * w;
  addWorldUp(rig.bone('lip_UL'), f.lip * w); addWorldUp(rig.bone('lip_UR'), f.lip * w);   // el labio superior se mueve entero (sus ejes locales no son la vertical)
  if (cL) cL.position.y += f.corner * w;
  if (cR) cR.position.y += f.corner * w;
  if (gestures) {
    const bL = rig.bone('brow_L'), bR = rig.bone('brow_R'), head = rig.bone('head');
    if (bL) bL.position.y += 0.025 * f.emph;
    if (bR) bR.position.y += 0.025 * f.emph;
    if (head) { head.quaternion.multiply(_dq.setFromAxisAngle(AX, f.bob)); head.quaternion.multiply(_dq.setFromAxisAngle(AZ, 0.07 * f.qTilt)); }
  }
}

// Shape keys de la boca (oval, pucker, wide, cerrar, arco, abierto): se derivan de la mandibula y la escala de la boca,
// igual que shapeMouthOval en index.html, asi que valen para una pose horneada o en vivo.
const OVAL_JAW = 0.45, CLOSE_JAW = 0.04;
export class MouthShapes {
  constructor(model, rig) {
    this.rig = rig; this.meshes = [];
    model.traverse((o) => { if (o.isMesh && o.morphTargetDictionary && o.morphTargetDictionary.oval !== undefined) this.meshes.push(o); });
  }
  update(f) {
    const jaw = this.rig.bone('jaw'), mouth = this.rig.bone('mouth');
    if (!jaw) return;
    const r = this.rig.rest('jaw').q;
    _rel.copy(r).invert().multiply(jaw.quaternion);
    const s = _rel.w < 0 ? -1 : 1;
    const a = Math.max(0, 2 * Math.atan2(s * _rel.x, s * _rel.w));
    const w = f ? f.lipW : 0;
    const infl = clamp01(Math.max(clamp01(a / OVAL_JAW), (f ? f.round || 0 : 0) * w));
    const arc = clamp01((f ? f.arc || 0 : 0) * w);
    const cl = clamp01(1 - a / CLOSE_JAW);
    const sx = mouth ? mouth.scale.x : 1;
    const pu = clamp01(Math.max(0, 1 - sx) / 0.45), wi = clamp01(Math.max(0, sx - 1) / 0.3);
    const open = clamp01(a / OVAL_JAW), puc = pu;
    for (const m of this.meshes) {
      const d = m.morphTargetDictionary, inf = m.morphTargetInfluences, set = (k, v) => { if (d[k] !== undefined) inf[d[k]] = v; };
      set('oval', infl); set('arco', arc); set('cerrar', cl); set('pucker', pu); set('wide', wi);
      set('abierto', open * (1 - puc)); set('abierto_pu', open * puc);
    }
  }
}
