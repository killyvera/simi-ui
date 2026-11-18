// chat-data.js: el Chat con datos. Una pregunta sobre unidades, entidades o brechas se contesta con cifras del contrato (report-data.js)
// y abre su carta en el panel de cartas apiladas; lo demas lo contesta la IA, con un resumen de los datos como contexto.
import { fmt, NA, normName, COUNTRIES, getScopeIso, setScopeIso, loadReport, BANDS } from './report-data.js';
import { tile, gauge, donut, table, callout, tone } from './viz.js';
import { RESUMEN, ESTRATEGIAS, tc } from './report-sections.js';
import { serverRespond } from './chat.js';

const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const per = (a, b) => (b > 0 ? a / b : null);
const bandColor = (r) => (r == null ? tone().mute : BANDS[r >= 1.05 ? 0 : r >= 1.03 ? 1 : r >= 1 ? 2 : r >= 0.97 ? 3 : 4].color);
const src = (text) => { const p = document.createElement('p'); p.className = 'rp-src'; p.textContent = text; return p; };

// ---- cartas del panel de datos del chat (cada una acepta params del chat) ----
const SLOT = { chat: 0, panorama: 1, entidad: 2, unidades: 3, brechas: 4, cobertura: 5 };
let chatLog = null;
/** El chat entrega su lista de mensajes: es la primera carta del panel. */
export function setChatLog(el) { chatLog = el; }
function conversacion(host) {
  host.classList.add('rp-chat');
  if (chatLog) host.append(chatLog);
  requestAnimationFrame(() => { if (chatLog) chatLog.scrollTop = chatLog.scrollHeight; });
}

function panorama(host, S) {
  const o = S.official;
  const g = document.createElement('div');
  g.className = 'vz-grid6';
  g.append(
    tile({ label: 'Farmacias', icon: 'building-store', v: o.farmacias, format: fmt.int, text: fmt.int(o.farmacias), sub: `${fmt.int(S.units.n)} unidades en el mapa`, delay: 300 }),
    tile({ label: 'Importe proyectado', icon: 'coins', v: o.importe, format: fmt.money, text: fmt.money(o.importe), sub: `Meta ${fmt.money(o.meta)}`, delay: 420 }),
    tile({ label: 'Crecimiento vs. año ant.', icon: 'trending-up', v: o.crec, format: fmt.signedPct, text: fmt.signedPct(o.crec), sub: o.crec == null ? 'Sin dato' : 'Todas las unidades', tone: o.crec == null ? 'mute' : o.crec >= 0 ? 'good' : 'bad', delay: 540 }),
    tile({ label: 'Con meta ≥ 100 %', icon: 'target-arrow', v: per(S.units.enMeta, S.units.nMeta), format: fmt.pct, text: fmt.pct(per(S.units.enMeta, S.units.nMeta)), sub: `de ${fmt.int(S.units.nMeta)} unidades con meta`, tone: 'info', delay: 660 }),
  );
  host.append(gauge({ ratio: o.cumpl, text: fmt.pct(o.cumpl), format: fmt.pct, label: `Cumplimiento · ${S.name}`, color: bandColor(o.cumpl) }), g, src(`Fuente: Digital Room, corte ${S.periodo}. Cifras en ${S.currency}.`));
}

function entidad(host, S, ctx) {
  const name = ctx.params.entidad;
  const e = name ? S.ents.find((x) => normName(x.nombre) === normName(name)) : null;
  if (!e) { RESUMEN[2].build(host, S, ctx); return; }
  if (!e.has) { host.append(callout({ kind: 'alerta', title: tc(e.nombre) + ':', text: 'no tiene cifras en este corte.' })); return; }
  const g = document.createElement('div');
  g.className = 'vz-grid6';
  g.append(
    tile({ label: 'Cumplimiento', icon: 'target-arrow', v: e.cumpl, format: fmt.pct, text: fmt.pct(e.cumpl), sub: `${fmt.int(e.farmacias)} farmacias · ${fmt.int(e.unidades.n)} en el mapa`, tone: e.cumpl >= 1 ? 'good' : e.cumpl >= 0.97 ? 'warn' : 'bad', bar: { ratio: e.cumpl, color: bandColor(e.cumpl) }, delay: 0 }),
    tile({ label: e.gap > 0 ? 'Brecha a meta' : 'Excedente', icon: 'gauge', v: Math.abs(e.gap), format: fmt.money, text: fmt.money(Math.abs(e.gap)), sub: `Meta ${fmt.money(e.meta)} · crece ${fmt.signedPct(e.crec)}`, tone: e.gap > 0 ? 'warn' : 'good', delay: 160 }),
  );
  host.append(g);
  const list = e.list.filter((u) => u.meta != null && u.cump != null);
  if (list.length) {
    const segs = BANDS.map((b, i) => {
      const n = list.filter((u) => (u.cump >= 1.05 ? 0 : u.cump >= 1.03 ? 1 : u.cump >= 1 ? 2 : u.cump >= 0.97 ? 3 : 4) === i).length;
      return { label: b.label, n, text: fmt.int(n), share: fmt.pct(per(n, list.length)), color: b.color };
    });
    const d = donut({ segments: segs, center: { text: fmt.int(list.length), label: 'unidades' }, delay: 500 });
    d.classList.add('compact');
    host.append(d);
  }
  host.append(src(`Oficial: Digital Room, ${S.periodo}. Anillo: unidades con meta.`));
}

const FILTERS = {
  near: { title: 'A un paso de la meta (97–99.9 %)', pick: (S) => S.units.near },
  below: { title: 'Mayor brecha (bajo 97 %)', pick: (S) => S.units.below },
  sinMeta: { title: 'Sin meta, por importe', pick: (S) => S.all.filter((u) => u.meta == null).sort((a, b) => (b.imp || 0) - (a.imp || 0)) },
  top: { title: 'Mayor cumplimiento', pick: (S) => S.all.filter((u) => u.cump != null).sort((a, b) => b.cump - a.cump) },
};

function unidades(host, S, ctx) {
  const kind = FILTERS[ctx.params.kind] ? ctx.params.kind : 'below';
  const f = FILTERS[kind];
  let list = f.pick(S);
  const ent = ctx.params.entidad && S.ents.find((x) => normName(x.nombre) === normName(ctx.params.entidad));
  if (ent) list = list.filter((u) => normName(u.estado) === normName(ent.nombre));
  const shown = list.slice(0, 5);
  const g = document.createElement('div');
  g.className = 'vz-grid6';
  const gap = list.reduce((s, u) => s + (u.meta != null ? S.gapOf(u) : 0), 0);
  g.append(
    tile({ label: 'Unidades', icon: 'building-store', v: list.length, format: fmt.int, text: fmt.int(list.length), sub: ent ? `en ${tc(ent.nombre)}` : `en ${S.name}`, delay: 0 }),
    kind === 'sinMeta'
      ? tile({ label: 'Importe sin meta', icon: 'coins', v: list.reduce((s, u) => s + (u.imp || 0), 0), format: fmt.money, text: fmt.money(list.reduce((s, u) => s + (u.imp || 0), 0)), sub: 'No se mide contra meta', tone: 'warn', delay: 140 })
      : tile({ label: 'Brecha a meta', icon: 'gauge', v: Math.max(0, gap), format: fmt.money, text: fmt.money(Math.max(0, gap)), sub: 'Σ (meta − importe)', tone: 'warn', delay: 140 }),
  );
  host.append(g);
  if (!shown.length) { host.append(callout({ kind: 'dato', text: 'No hay unidades con ese criterio.' })); return; }
  host.append(table({
    cols: [{ key: 'n', label: f.title, sub: 'e', w: '56%' }, { key: 'c', label: 'Cumpl.', align: 'r', w: '20%', cls: (r) => r.tone }, { key: 'f', label: kind === 'sinMeta' ? 'Importe' : 'Faltan', align: 'r', w: '24%' }],
    rows: shown.map((u) => ({
      n: u.name.replace(/^\d+-/, ''), e: tc(u.estado || 'Sin estado'),
      c: u.cump == null ? NA : fmt.pct(u.cump), tone: u.cump == null ? '' : u.cump >= 1 ? 'good' : u.cump >= 0.97 ? 'warn' : 'bad',
      f: kind === 'sinMeta' ? fmt.money(u.imp) : fmt.money(u.meta != null ? S.gapOf(u) : null),
    })),
    delay: 400,
  }));
  host.append(src(`Se muestran ${shown.length} de ${fmt.int(list.length)}. Corte ${S.periodo}.`));
}

export const CHAT_SECTIONS = [
  { icon: 'message-circle', kicker: 'Chat', title: 'Conversación', sub: (S) => `Dr. Simi · datos de ${S.name}`, build: conversacion },
  { icon: 'gauge', kicker: 'Panorama', title: 'Cómo va el país', sub: (S) => `${S.name} · ${S.periodo}`, build: panorama },
  { icon: 'map-pin', kicker: 'Entidad', title: (S) => S.level, sub: (S) => `Cumplimiento por ${lower(S.level)}`, build: entidad },
  { icon: 'building-store', kicker: 'Unidades', title: 'Unidades', sub: (S) => `Lista de ${S.name}`, build: unidades },
  { icon: 'target-arrow', kicker: 'Brechas', title: 'Dónde está la brecha', sub: (S) => `Meta − importe en ${S.name}`, build(host, S, ctx) { (ctx.params.kind === 'pareto' ? ESTRATEGIAS[1] : ESTRATEGIAS[2]).build(host, S, ctx); } },
  { icon: 'shield-check', kicker: 'Cobertura', title: 'Qué tan completos están los datos', sub: (S) => `Oficial frente a unidades · ${S.periodo}`, build: (host, S, ctx) => RESUMEN[5].build(host, S, ctx) },
];

export const CHAT_CHIPS = ['¿Cómo va México?', '¿Qué estados están más rezagados?', 'Unidades cerca de la meta', 'Dónde está la brecha', '¿Qué tan completos están los datos?'];

// ---- intenciones ----
const has = (t, re) => re.test(t);
function findEntity(report, t) {
  let best = null;
  for (const c of COUNTRIES) {
    for (const e of report[c.iso].ents) {
      const n = normName(e.nombre).toLowerCase();
      const short = n.replace(/^[ivx]+ (de(l)? )?/, '');   // "VII DEL MAULE" -> "maule"
      for (const k of [n, short]) {
        if (k.length >= 4 && t.includes(k) && (!best || k.length > best.len)) best = { iso: c.iso, ent: e, len: k.length };
      }
    }
  }
  return best;
}

/** Devuelve { reply, panel: { i, params } } o null si la pregunta no es de datos. */
export async function dataRespond(history, q) {
  const report = await loadReport();
  const t = normName(q).toLowerCase();
  let iso = getScopeIso();
  const mentioned = COUNTRIES.find((c) => t.includes(normName(c.name).toLowerCase()));
  const found = findEntity(report, t);
  if (found) iso = found.iso; else if (mentioned) iso = mentioned.iso;
  const S = report[iso];
  const switched = iso !== getScopeIso();
  const done = (res) => { if (switched) setScopeIso(iso); return res; };
  const entName = found ? found.ent.nombre : null;

  if (found && !has(t, /cerca|casi|paso|sin meta|peor|bajo|brecha/)) {
    const e = found.ent;
    if (!e.has) return done({ reply: `[pensativo] ${tc(e.nombre)} no tiene cifras en este corte.`, panel: { i: SLOT.entidad, params: { entidad: entName } } });
    return done({ reply: `[${e.cumpl >= 1 ? 'feliz' : 'pensativo'}] ${tc(e.nombre)} cumple ${fmt.pct(e.cumpl)} de su meta, con ${fmt.int(e.farmacias)} farmacias y ${e.gap > 0 ? 'una brecha de ' + fmt.money(e.gap) : 'un excedente de ' + fmt.money(-e.gap)}. Te muestro su detalle.`, panel: { i: SLOT.entidad, params: { entidad: entName } } });
  }
  if (has(t, /cerca|casi|a un paso|por llegar/)) {
    const list = entName ? S.units.near.filter((u) => normName(u.estado) === normName(entName)) : S.units.near;
    return done({ reply: `[feliz] Hay ${fmt.int(list.length)} unidades entre 97 y 99.9 por ciento${entName ? ' en ' + tc(entName) : ''}. Son las más fáciles de llevar a meta; te muestro las de mayor brecha.`, panel: { i: SLOT.unidades, params: { kind: 'near', entidad: entName } } });
  }
  if (has(t, /sin meta/)) {
    return done({ reply: `[pensativo] ${fmt.int(S.units.nSinMeta)} unidades de ${S.name} no tienen meta; su importe proyectado suma ${fmt.money(S.units.sinMetaImp)}.`, panel: { i: SLOT.unidades, params: { kind: 'sinMeta', entidad: entName } } });
  }
  if (has(t, /cobertura|calidad|completos|confiable|datos faltan|faltan datos/)) {
    return done({ reply: `[pensativo] Te muestro qué tan completos están los datos de ${S.name}: oficial contra unidades, con las diferencias a la vista.`, panel: { i: SLOT.cobertura, params: {} } });
  }
  if (has(t, /pareto|concentra|repartida/)) {
    return done({ reply: `[pensativo] Esta es la curva de la brecha de las unidades bajo 97 por ciento en ${S.name}.`, panel: { i: SLOT.brechas, params: { kind: 'pareto' } } });
  }
  if (has(t, /brecha|falta|faltante/)) {
    const gaps = S.entsWith.filter((e) => e.gap > 0).sort((a, b) => b.gap - a.gap);
    const top = gaps[0];
    return done({ reply: top ? `[pensativo] En ${S.name} la mayor brecha está en ${tc(top.nombre)}: ${fmt.money(top.gap)}. Te muestro el ranking.` : '[feliz] Ninguna entidad está por debajo de su meta.', panel: { i: SLOT.brechas, params: {} } });
  }
  if (has(t, /peor|bajo|rezagad|critic|menor cumpl|abajo|ultimos/) && has(t, /unidad|farmacia|sucursal|franquicia/)) {
    return done({ reply: `[pensativo] Hay ${fmt.int(S.units.below.length)} unidades bajo 97 por ciento en ${S.name}. Te muestro las de mayor brecha${entName ? ' en ' + tc(entName) : ''}.`, panel: { i: SLOT.unidades, params: { kind: 'below', entidad: entName } } });
  }
  if (has(t, /estado|region|departamento|entidad|rezagad|ranking|peor|mejor/)) {
    const w = S.entsWith.slice().sort((a, b) => a.cumpl - b.cumpl)[0];
    return done({ reply: `[pensativo] En ${S.name}, ${w ? tc(w.nombre) + ' es la más baja con ' + fmt.pct(w.cumpl) : 'no hay datos por entidad'}. Te muestro el ranking.`, panel: { i: SLOT.entidad, params: {} } });
  }
  if (mentioned || has(t, /resumen|panorama|como va|como vamos|cumplimiento|general|meta|indicador|kpi/)) {
    const o = S.official;
    return done({ reply: `[feliz] ${S.name} cumple ${fmt.pct(o.cumpl)} de su meta: ${fmt.money(o.importe)} proyectados contra ${fmt.money(o.meta)}. Te muestro el panorama.`, panel: { i: SLOT.panorama, params: {} } });
  }
  return null;
}

/** Resumen compacto para la IA: que cite estas cifras y no invente otras. */
export async function contextFor() {
  try {
    const report = await loadReport();
    const S = report[getScopeIso()];
    const worst = S.entsWith.slice().sort((a, b) => a.cumpl - b.cumpl).slice(0, 3).map((e) => `${tc(e.nombre)} ${fmt.pct(e.cumpl)}`).join(', ');
    return `Datos de ${S.name}, corte ${S.periodo} (${S.currency}): ${fmt.int(S.official.farmacias)} farmacias; importe proyectado ${fmt.money(S.official.importe)} contra meta ${fmt.money(S.official.meta)} (cumplimiento oficial ${fmt.pct(S.official.cumpl)}). `
      + `${fmt.int(S.units.nMeta)} unidades con meta: ${fmt.int(S.units.enMeta)} en meta, ${fmt.int(S.units.near.length)} entre 97 y 99.9 %, ${fmt.int(S.units.below.length)} bajo 97 %; ${fmt.int(S.units.nSinMeta)} sin meta. ${S.levelPl} más bajos: ${worst}. Usa solo estas cifras.`;
  } catch (e) { return ''; }
}

/** Para createChat: primero los datos; si la pregunta no es de datos, la IA con el resumen como contexto. */
export async function chatRespond(history, q) {
  const local = await dataRespond(history, q);
  if (local) return local;
  return serverRespond(history, await contextFor());
}
