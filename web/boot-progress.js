// boot-progress.js: progreso ponderado de la pantalla de carga (boot.js). Sin DOM: se prueba en node (scripts/tests/).
// Cada elemento pesa lo que se estima que ocupa (bytes). Cuando llega el tamano real (Content-Length) lo sustituye; la barra
// nunca retrocede aunque el total cambie: lo que se ve es el maximo alcanzado.

export function createProgress(items = []) {
  const map = new Map();   // id -> { weight, loaded, total, state }
  let shown = 0;

  function add({ id, weight = 50_000 }) {
    if (map.has(id)) return map.get(id);
    const it = { id, weight: Math.max(1, weight), loaded: 0, total: null, state: 'pending' };
    map.set(id, it);
    return it;
  }
  for (const it of items) add(it);

  const sizeOf = (it) => (it.total != null && it.total > 0 ? it.total : it.weight);
  const partOf = (it) => {
    if (it.state === 'done' || it.state === 'fail') return 1;
    return Math.min(1, it.loaded / sizeOf(it));
  };

  /** 0..1, monotono. */
  function fraction() {
    let sum = 0, got = 0;
    for (const it of map.values()) { const s = sizeOf(it); sum += s; got += s * partOf(it); }
    const f = sum ? got / sum : 1;
    shown = Math.max(shown, Math.min(1, f));
    return shown;
  }

  /** Bytes recibidos y, si se conoce, el tamano total. */
  function update(id, loaded, total) {
    const it = map.get(id) || add({ id });
    if (it.state !== 'pending') return;
    fraction();   // el maximo alcanzado se anota antes de que cambie el total: la barra no retrocede
    it.loaded = Math.max(it.loaded, loaded || 0);
    if (total != null && total > 0) it.total = total;
  }
  function done(id) { const it = map.get(id) || add({ id }); it.state = 'done'; it.loaded = sizeOf(it); }
  function fail(id) { const it = map.get(id) || add({ id }); it.state = 'fail'; }
  const state = (id) => map.get(id)?.state;
  const remaining = () => [...map.values()].filter((it) => it.state === 'pending');
  function summary() {
    const s = { total: map.size, done: 0, failed: 0, pending: 0 };
    for (const it of map.values()) { if (it.state === 'done') s.done++; else if (it.state === 'fail') s.failed++; else s.pending++; }
    return s;
  }
  return { add, update, done, fail, state, fraction, remaining, summary };
}
