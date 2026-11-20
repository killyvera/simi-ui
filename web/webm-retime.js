// webm-retime.js: corrige el WebM que entrega MediaRecorder para que se pueda usar como bucle exacto (simi-video.js).
// MediaRecorder sella cada cuadro con la hora real de captura (con tirones), deja el Segment y los Cluster con tamano desconocido y
// no escribe duracion ni indice. retimeWebm reescribe el archivo: un solo Cluster con Timecode 0, el cuadro i en round(i*1000/fps) ms,
// Info con Duration y un Cues con un punto en 0. Los bloques (SimpleBlock o BlockGroup con el alfa en BlockAdditions) se copian tal
// cual salvo su marca de tiempo. Sin dependencias; readWebm es la lectura que usan las pruebas.

const ID = {
  EBML: 0x1a45dfa3, Segment: 0x18538067, SeekHead: 0x114d9b74, Info: 0x1549a966, TimecodeScale: 0x2ad7b1, Duration: 0x4489,
  Tracks: 0x1654ae6b, TrackEntry: 0xae, TrackNumber: 0xd7, Cluster: 0x1f43b675, Timecode: 0xe7, SimpleBlock: 0xa3, BlockGroup: 0xa0,
  Block: 0xa1, BlockAdditions: 0x75a1, Cues: 0x1c53bb6b, CuePoint: 0xbb, CueTime: 0xb3, CueTrackPositions: 0xb7, CueTrack: 0xf7,
  CueClusterPosition: 0xf1, Position: 0xa7, PrevSize: 0xab, Void: 0xec,
};
const CLUSTER_CHILD = new Set([ID.Timecode, ID.SimpleBlock, ID.BlockGroup, ID.Position, ID.PrevSize, ID.Void]);

function vint(b, p, keepMarker) {
  const first = b[p];
  if (first === undefined || first === 0) throw new Error('webm: vint invalido en ' + p);
  let len = 1;
  while (!(first & (0x80 >> (len - 1)))) len++;
  let v = keepMarker ? first : first & (0xff >> len), ones = (first & (0xff >> len)) === (0xff >> len);
  for (let i = 1; i < len; i++) { v = v * 256 + b[p + i]; if (b[p + i] !== 255) ones = false; }
  return { v, len, unknown: !keepMarker && ones };
}

/** Elemento en p: { id, start, data, size (-1 = desconocido), end (= fin de datos, o del archivo si es desconocido) }. */
function element(b, p, limit) {
  const id = vint(b, p, true), sz = vint(b, p + id.len, false), data = p + id.len + sz.len;
  const size = sz.unknown ? -1 : sz.v;
  return { id: id.v, start: p, data, size, end: size < 0 ? limit : data + size };
}

/** Hijos de [from, to). Un Cluster de tamano desconocido termina en el primer elemento que no puede ser su hijo. */
function children(b, from, to) {
  const out = [];
  for (let p = from; p < to;) {
    const e = element(b, p, to);
    if (e.id === ID.Cluster && e.size < 0) {
      let q = e.data;
      while (q < to) { const c = element(b, q, to); if (!CLUSTER_CHILD.has(c.id)) break; q = c.end; }
      e.end = q;
    }
    out.push(e);
    p = e.end;
  }
  return out;
}

const readUint = (b, e) => { let v = 0; for (let i = e.data; i < e.end; i++) v = v * 256 + b[i]; return v; };
const readFloat = (b, e) => { const dv = new DataView(b.buffer, b.byteOffset + e.data, e.end - e.data); return e.end - e.data === 4 ? dv.getFloat32(0) : dv.getFloat64(0); };

function parse(b) {
  if (!(b instanceof Uint8Array)) b = new Uint8Array(b);
  const top = children(b, 0, b.length);
  if (top[0]?.id !== ID.EBML) throw new Error('webm: no es un archivo WebM');
  const seg = top.find((e) => e.id === ID.Segment);
  if (!seg) throw new Error('webm: sin Segment');
  const r = { b, header: top[0], info: null, tracks: null, clusters: [], cues: null, blocks: [], scale: 1000000, duration: null };
  for (const e of children(b, seg.data, seg.end)) {
    if (e.id === ID.Info) r.info = e;
    else if (e.id === ID.Tracks) r.tracks = e;
    else if (e.id === ID.Cues) r.cues = e;
    else if (e.id === ID.Cluster) r.clusters.push(e);
  }
  if (r.info) for (const c of children(b, r.info.data, r.info.end)) {
    if (c.id === ID.TimecodeScale) r.scale = readUint(b, c);
    if (c.id === ID.Duration) r.duration = readFloat(b, c);
  }
  for (const cl of r.clusters) {
    let base = 0;
    for (const c of children(b, cl.data, cl.end)) {
      if (c.id === ID.Timecode) base = readUint(b, c);
      else if (c.id === ID.SimpleBlock || c.id === ID.BlockGroup) {
        let blk = c, additions = false;
        if (c.id === ID.BlockGroup) {
          const kids = children(b, c.data, c.end);
          blk = kids.find((k) => k.id === ID.Block);
          additions = kids.some((k) => k.id === ID.BlockAdditions);
          if (!blk) continue;
        }
        const track = vint(b, blk.data, false), at = blk.data + track.len;   // posicion del int16 de la marca relativa
        const rel = (b[at] << 24 >> 16) | b[at + 1];
        r.blocks.push({ el: c, at: at - c.start, time: base + rel, kind: c.id === ID.SimpleBlock ? 'simple' : 'group', additions, track: track.v, data: b.subarray(at + 3, blk.end) });
      }
    }
  }
  return r;
}

/** Lectura para pruebas: tiempos de los bloques (en unidades de TimecodeScale), duracion, cues y conteos. */
export function readWebm(bytes) {
  const r = parse(bytes);
  const cues = [];
  if (r.cues) for (const p of children(r.b, r.cues.data, r.cues.end)) for (const c of children(r.b, p.data, p.end)) if (c.id === ID.CueTime) cues.push(readUint(r.b, c));
  const tracks = r.tracks ? children(r.b, r.tracks.data, r.tracks.end).filter((e) => e.id === ID.TrackEntry).length : 0;
  return { duration: r.duration, timecodeScale: r.scale, clusters: r.clusters.length, cues, tracks, blocks: r.blocks.map(({ time, kind, additions, data }) => ({ time, kind, additions, data })) };
}

const idBytes = (id) => { const o = []; while (id) { o.unshift(id & 255); id = Math.floor(id / 256); } return o; };
function sizeBytes(n) {
  for (let len = 1; len <= 8; len++) if (n < 2 ** (7 * len) - 1) {
    const o = new Array(len); let v = n;
    for (let i = len - 1; i >= 0; i--) { o[i] = v & 255; v = Math.floor(v / 256); }
    o[0] |= 0x80 >> (len - 1);
    return o;
  }
  throw new Error('webm: elemento demasiado grande');
}
function concat(parts) {
  let n = 0; for (const p of parts) n += p.length;
  const out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const el = (id, parts) => { const body = concat(parts); return concat([Uint8Array.from([...idBytes(id), ...sizeBytes(body.length)]), body]); };
const uintEl = (id, n) => { const o = []; do { o.unshift(n & 255); n = Math.floor(n / 256); } while (n); return el(id, [Uint8Array.from(o)]); };
const floatEl = (id, x) => { const a = new Uint8Array(8); new DataView(a.buffer).setFloat64(0, x); return el(id, [a]); };

/** WebM de MediaRecorder -> WebM con el cuadro i en round(i*1000/fps) ms, Duration y Cues.
 *  stamps: hora (ms, desde el primero) en que se entrego cada cuadro i al grabador. MediaRecorder a veces DESCARTA cuadros: con
 *  stamps cada bloque se asigna al cuadro de hora mas cercana a la suya, asi un cuadro perdido solo deja el anterior un cuadro mas
 *  en pantalla y el resto conserva su instante. Sin stamps, el bloque k es el cuadro k.
 *  total: cuadros del bucle (por defecto, los bloques). closeLoop: agrega al final una copia del primer bloque (es clave: vale
 *  solo) en total/fps. Chrome toma como duracion la marca del ultimo cuadro: sin esta copia el bucle duraria (total-1)/fps y se
 *  adelantaria un cuadro en cada vuelta. */
export function retimeWebm(bytes, fps, { closeLoop = false, stamps = null, total = null } = {}) {
  const r = parse(bytes);
  if (!r.info || !r.tracks || !r.blocks.length) throw new Error('webm: faltan Info, Tracks o cuadros');
  const unit = r.scale / 1e6;   // ms por unidad de TimecodeScale
  const n = total ?? (stamps ? stamps.length : r.blocks.length);
  const t0 = r.blocks[0].time;
  let prev = -1;
  const index = r.blocks.map((blk, k) => {
    if (!stamps) return k;
    const ms = (blk.time - t0) * unit + stamps[0];
    let best = Math.max(prev + 1, 0);
    for (let i = best; i < stamps.length; i++) if (Math.abs(stamps[i] - ms) < Math.abs(stamps[best] - ms)) best = i;
    prev = best;
    return best;
  });
  const list = r.blocks.map((blk, k) => [blk, index[k]]);
  if (closeLoop) list.push([r.blocks[0], n]);
  const blocks = list.map(([blk, i]) => {
    const raw = r.b.slice(blk.el.start, blk.el.end);
    const t = Math.round(Math.round((i * 1000) / fps) / unit);
    if (t > 32767) throw new Error('webm: el bucle no cabe en un Cluster');
    raw[blk.at] = (t >> 8) & 255; raw[blk.at + 1] = t & 255;
    return raw;
  });
  const infoKids = children(r.b, r.info.data, r.info.end).filter((c) => c.id !== ID.Duration).map((c) => r.b.subarray(c.start, c.end));
  const info = el(ID.Info, [...infoKids, floatEl(ID.Duration, (n * 1000) / fps / unit)]);
  const tracks = r.b.subarray(r.tracks.start, r.tracks.end);
  const cluster = el(ID.Cluster, [uintEl(ID.Timecode, 0), ...blocks]);
  const cues = el(ID.Cues, [el(ID.CuePoint, [uintEl(ID.CueTime, 0), el(ID.CueTrackPositions, [uintEl(ID.CueTrack, r.blocks[0].track), uintEl(ID.CueClusterPosition, info.length + tracks.length)])])]);
  return concat([r.b.subarray(r.header.start, r.header.end), el(ID.Segment, [info, tracks, cluster, cues])]);
}
