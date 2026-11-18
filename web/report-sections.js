// report-sections.js: contenido de Resumen y Estrategias, armado SOLO con el contrato de datos (report-data.js) y los componentes de viz.js.
// "Dato" = cifra del contrato con su base; "Sugerencia" = lectura de reglas simples sobre esas cifras (se rotula aparte).
import { fmt, NA, BANDS, COUNTRIES, periodoText, setScopeIso } from './report-data.js';
import { tile, gauge, donut, bars, pareto, quad, table, callout, list, tone as vizTone } from './viz.js';
import { mountCountryMap } from './report-map.js';

const SMALL = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e']);
/** NOMBRE EN MAYUSCULAS -> Nombre Propio (los numerales romanos de las regiones de Chile se conservan). */
export function tc(s) {
  return String(s || '').toLowerCase().split(' ').map((w, i) => (/^[ivx]+$/.test(w) ? w.toUpperCase() : i && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
}
const bandColor = (r) => (r == null ? vizTone().mute : BANDS[r >= 1.05 ? 0 : r >= 1.03 ? 1 : r >= 1 ? 2 : r >= 0.97 ? 3 : 4].color);
const tone = (r) => (r == null ? 'mute' : r >= 1 ? 'good' : r >= 0.97 ? 'warn' : 'bad');
const per = (a, b) => (b > 0 ? a / b : null);
const src = (text) => { const p = document.createElement('p'); p.className = 'rp-src'; p.textContent = text; return p; };
const money1 = (v) => (v == null ? NA : '$' + fmt.dec(v, 1));
const official = (S) => `Fuente: Digital Room, corte ${S.periodo}. Cifras en ${S.currency}.`;
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function sec(def) { return def; }

// ------------------------------------------------------------------ RESUMEN
export const RESUMEN = [
  sec({
    icon: 'map', kicker: 'Portada', title: 'Reporte de ventas', sub: (S) => `Corte ${S.periodo} · ${fmt.int(S.units.n)} unidades en el mapa`,
    build(host, S) {
      const o = S.official;
      const flag =`https://flagcdn.com/w80/${S.iso.toLowerCase()}.png`;
      const options = COUNTRIES.map((c) => `<option value="${c.iso}"${c.iso === S.iso ? ' selected' : ''}>${c.name}</option>`).join('');
      const pct = o.cumpl == null ? 0 : Math.max(0, Math.min(o.cumpl, 1)) * 100;
      const gap = S.gapOfficial ?? 0;
      const munCount = new Set(S.all.map((u) => u.mun).filter(Boolean)).size;
      const delta = o.crec == null ? '' : `<span class="rp-hero-delta ${o.crec >= 0 ? 'up' : 'down'}">${fmt.signedPct(o.crec)} <em>vs. año anterior</em></span>`;
      const head = document.createElement('header');
      head.className = 'rp-head';
      head.innerHTML = `
        <div class="rp-head-title">
          <div class="rp-name"><img class="rp-hero-flag" src="${flag}" alt=""><span>${esc(S.name)}</span></div>
        </div>
        <div class="rp-head-side">
          <label class="rp-pick"><span class="sr-only">País</span><select>${options}</select></label>
          <ul class="rp-stats">
            <li><b>${fmt.int(o.farmacias)}</b><span>Farmacias</span></li>
            <li><b>${fmt.int(S.ents.length)}</b><span>${esc(S.levelPl)}</span></li>
            <li><b>${fmt.int(munCount)}</b><span>Municipios con unidades</span></li>
          </ul>
        </div>`;
      const hero = document.createElement('div');
      hero.className = 'rp-hero';
      hero.innerHTML = `
        <div class="rp-hero-lb">Importe proyectado</div>
        <strong class="rp-hero-val">${o.importe == null ? NA : '$' + fmt.int(o.importe)}<small>${S.currency}</small></strong>
        ${delta}
        <div class="rp-hero-meter" aria-hidden="true"><i style="width:${pct.toFixed(1)}%"></i></div>
        <div class="rp-hero-meta"><span>${fmt.pct(o.cumpl)} del objetivo</span><span>Meta <b>${o.meta == null ? NA : '$' + fmt.int(o.meta)}</b></span></div>
        <div class="rp-hero-meta"><span>Diferencia</span><b class="${gap > 0 ? 'down' : 'up'}">${S.gapOfficial == null ? NA : (gap > 0 ? '−' : '+') + '$' + fmt.int(Math.abs(gap))}</b></div>`;
      head.querySelector('select').addEventListener('change', (e) => setScopeIso(e.target.value));
      const map = document.createElement('div');
      map.className = 'rm-map';
      map.setAttribute('role', 'img');
      map.setAttribute('aria-label', `Mapa de ${S.name} con ${fmt.int(S.units.n)} unidades`);
      head.prepend(map);
      const legend = document.createElement('ul');
      legend.className = 'rm-legend';
      legend.innerHTML = [...S.units.bands.map((b) => ({ label: b.label, n: b.n, color: b.color })), { label: 'Sin meta', n: S.units.nSinMeta, color: vizTone().mute }]
        .map((b) => `<li><i style="--c:${b.color}"></i>${b.label} <b>${fmt.int(b.n)}</b></li>`).join('');
      const g = document.createElement('div');
      g.className = 'vz-grid6';
      g.append(
        tile({ label: 'Farmacias', icon: 'building-store', v: o.farmacias, format: fmt.int, text: fmt.int(o.farmacias), sub: 'Puntos de venta', delay: 0 }),
        tile({ label: 'Tickets', icon: 'receipt', v: o.tickets, format: fmt.int, text: fmt.int(o.tickets), sub: 'Acumulado', delay: 120 }),
        tile({ label: 'Promedio por farmacia', icon: 'file-invoice', v: o.pxf, format: fmt.money, text: fmt.money(o.pxf), sub: 'Venta promedio', delay: 240 }),
        tile({ label: 'Promedio por nota', icon: 'coins', v: o.pxn, format: (v) => fmt.dec(v, 1), text: o.pxn == null ? NA : '$' + fmt.dec(o.pxn, 1), sub: 'Ticket promedio', delay: 360 }),
      );
      host.append(head, hero, legend, g, src(official(S)));
      mountCountryMap(map, S);
    },
  }),
  sec({
    icon: 'chart-bar', kicker: 'Indicadores', title: 'El mes, en seis cifras',
    sub: (S) => `${S.name} · ${S.periodo}`,
    build(host, S) {
      const o = S.official;
      const gap = S.gapOfficial;
      const grid = document.createElement('div');
      grid.className = 'vz-grid6';
      grid.append(
        tile({ label: 'Farmacias', icon: 'building-store', v: o.farmacias, format: fmt.int, text: fmt.int(o.farmacias), sub: `${fmt.int(S.units.n)} unidades en el mapa`, delay: 0 }),
        tile({ label: 'Importe proyectado', icon: 'coins', v: o.importe, format: fmt.money, text: fmt.money(o.importe), sub: `Meta ${fmt.money(o.meta)}`, delay: 120 }),
        tile({ label: 'Cumplimiento de meta', icon: 'target-arrow', v: o.cumpl, format: fmt.pct, text: fmt.pct(o.cumpl), sub: 'Importe ÷ meta (oficial)', tone: tone(o.cumpl), bar: o.cumpl == null ? null : { ratio: o.cumpl, color: bandColor(o.cumpl) }, delay: 240 }),
        tile({ label: 'Crecimiento vs. año ant.', icon: 'trending-up', v: o.crec, format: fmt.signedPct, text: fmt.signedPct(o.crec), sub: o.crec == null ? 'Sin dato en Digital Room' : 'Todas las unidades', tone: o.crec == null ? 'mute' : o.crec >= 0 ? 'good' : 'bad', delay: 360 }),
        gap == null ? tile({ label: 'Brecha a meta', icon: 'gauge', v: null, text: NA, sub: 'Sin dato', delay: 480 })
          : tile({ label: gap > 0 ? 'Brecha a meta' : 'Excedente sobre meta', icon: 'gauge', v: Math.abs(gap), format: fmt.money, text: fmt.money(Math.abs(gap)), sub: gap > 0 ? 'Meta − importe proyectado' : 'Importe − meta', tone: gap > 0 ? 'warn' : 'good', delay: 480 }),
        tile({ label: 'Tickets', icon: 'receipt', v: o.tickets, format: fmt.int, text: fmt.int(o.tickets), sub: o.pxn == null ? 'Sin promedio por nota' : `Promedio por nota ${money1(o.pxn)}`, delay: 600 }),
      );
      host.append(grid, src(official(S)));
    },
  }),
  sec({
    icon: 'chart-pie', kicker: 'Composición', title: 'Cómo cumplen las unidades',
    sub: (S) => `${fmt.int(S.units.nMeta)} de ${fmt.int(S.units.n)} unidades tienen meta`,
    build(host, S) {
      const u = S.units;
      const segs = u.bands.map((b) => ({ label: b.label, n: b.n, text: fmt.int(b.n), share: fmt.pct(b.share), color: b.color }));
      segs.push({ label: 'Sin meta', n: u.nSinMeta, text: fmt.int(u.nSinMeta), share: '', color: vizTone().mute });
      host.append(
        donut({ segments: segs, center: { text: fmt.pct(per(u.enMeta, u.nMeta)), label: 'en meta (≥ 100 %)' } }),
        src(`Base: unidades con meta, que juntas cumplen ${fmt.pct(u.cumpl)}. El oficial del país (${fmt.pct(S.official.cumpl)}) incluye también unidades sin meta y farmacias fuera del mapa. Toca una banda para resaltarla.`),
      );
    },
  }),
  sec({
    icon: 'map-pin', kicker: 'Territorio', title: (S) => `${S.levelPl} frente a la meta`, sub: (S) => `Cumplimiento oficial por ${lower(S.level)}`,
    build(host, S) {
      const withData = S.entsWith.slice().sort((a, b) => a.cumpl - b.cumpl);
      const max = Math.max(1.1, ...withData.map((e) => e.cumpl)) * 1.02;
      const row = (e) => ({ label: tc(e.nombre), ratio: e.cumpl, text: fmt.pct(e.cumpl), sub: `${fmt.int(e.farmacias)} farmacias`, color: bandColor(e.cumpl) });
      const rows = [];
      if (withData.length <= 9) rows.push(...withData.map(row));
      else {
        rows.push({ sep: 'Más rezagadas' }, ...withData.slice(0, 5).map(row), { sep: 'Mejor cumplimiento' }, ...withData.slice(-3).reverse().map(row));
      }
      host.append(bars({ rows, scaleMax: max, mark: 1 }));
      const sinDato = S.entsSinDato.map((e) => tc(e.nombre));
      host.append(src(`La línea punteada es 100 %. ${withData.length} de ${S.ents.length} ${lower(S.levelPl)} con cifras${sinDato.length ? ` (sin dato: ${sinDato.join(', ')})` : ''}. ${official(S)}`));
    },
  }),
  sec({
    icon: 'building-store', kicker: 'Formato', title: 'Sucursales y franquicias', sub: (S) => `${S.name}: unidades con meta`,
    build(host, S) {
      const f = Object.values(S.units.formats);
      if (!f.length) { host.append(callout({ kind: 'alerta', text: 'Sin división (sucursal o franquicia) en los datos.' })); return; }
      host.append(bars({
        rows: f.map((x) => ({ label: x.name, ratio: x.cumpl, text: fmt.pct(x.cumpl), sub: `${fmt.int(x.nMeta)} con meta`, color: bandColor(x.cumpl) })),
        scaleMax: Math.max(1.1, ...f.map((x) => x.cumpl || 0)) * 1.02, mark: 1, gap: true,
      }));
      host.append(table({
        cols: [{ key: 'f', label: 'Formato', w: '31%' }, { key: 'n', label: 'Unidades', align: 'r', w: '25%' }, { key: 'm', label: 'En meta', align: 'r', w: '22%' }, { key: 'c', label: 'Crecen', align: 'r', w: '22%' }],
        rows: f.map((x) => ({ f: x.name, n: fmt.int(x.n), m: fmt.pct(per(x.enMeta, x.nMeta)), c: x.nCrec ? fmt.pct(per(x.crecen, x.nCrec)) : NA })),
        delay: 500,
      }));
      if (f.length === 2 && f[0].cumpl != null && f[1].cumpl != null) {
        const [a, b] = f[0].cumpl >= f[1].cumpl ? [f[0], f[1]] : [f[1], f[0]];
        host.append(callout({ kind: 'dato', text: `${a.name} cumple ${fmt.pp(a.cumpl - b.cumpl).replace('+', '')} más que ${lower(b.name)}.`, delay: 900 }));
      }
      host.append(src('En meta = unidades con cumplimiento ≥ 100 % sobre las que tienen meta. Crecen = crecimiento vs. año anterior ≥ 0 sobre las que tienen dato.'));
    },
  }),
  sec({
    icon: 'alert-triangle', kicker: 'Atención', title: 'Lo que hay que vigilar', sub: (S) => `Reglas fijas sobre los datos de ${S.name}`,
    build(host, S) {
      const u = S.units;
      const lvl = (share, hi, mid) => (share == null ? 'Bajo' : share >= hi ? 'Alto' : share >= mid ? 'Medio' : 'Bajo');
      const belowShare = per(u.below.length, u.nMeta);
      const entsBelow = S.entsWith.filter((e) => e.cumpl < 0.97).sort((a, b) => a.cumpl - b.cumpl);
      const noMeta = per(u.nSinMeta, u.n);
      const cover = S.official.farmacias ? 1 - u.n / S.official.farmacias : null;
      const items = [
        { title: `${fmt.int(u.below.length)} unidades bajo 97 %`, text: `${fmt.pct(belowShare)} de las que tienen meta; brecha de ${fmt.money(u.belowGap)} contra su meta.`, level: lvl(belowShare, 0.5, 0.25) },
        { title: `${entsBelow.length} de ${S.entsWith.length} ${lower(S.levelPl)} bajo 97 %`, text: entsBelow.length ? `La más baja: ${tc(entsBelow[0].nombre)} con ${fmt.pct(entsBelow[0].cumpl)}.` : 'Ninguna por debajo del umbral.', level: lvl(per(entsBelow.length, S.entsWith.length), 0.5, 0.25) },
        { title: `${fmt.int(u.nSinMeta)} unidades sin meta`, text: `${fmt.pct(noMeta)} de las unidades; su importe proyectado (${fmt.money(u.sinMetaImp)}) no se mide contra meta.`, level: lvl(noMeta, 0.1, 0.03) },
        { title: `Cobertura del mapa: ${fmt.pct(per(u.n, S.official.farmacias))}`, text: cover > 0 ? `Faltan ${fmt.int(S.official.farmacias - u.n)} farmacias del total oficial.` : 'Todas las farmacias oficiales están en el mapa.', level: lvl(cover, 0.1, 0.01) },
      ];
      host.append(list({ items }), src('Nivel Alto: ≥ 50 % de unidades o entidades bajo 97 %, ≥ 10 % sin meta, ≥ 10 % fuera del mapa. Medio: ≥ 25 %, ≥ 3 %, ≥ 1 %.'));
    },
  }),
  sec({
    icon: 'shield-check', kicker: 'Cobertura', title: 'Qué tan completos están los datos', sub: (S) => `Oficial frente a unidades · ${S.periodo}`,
    build(host, S, ctx) {
      const o = S.official, u = S.units;
      const cov = (a, b) => fmt.pct(per(a, b));
      host.append(table({
        cols: [{ key: 'c', label: 'Concepto', wrap: true, w: '33%' }, { key: 'o', label: 'Oficial', align: 'r', w: '23%' }, { key: 'u', label: 'Unidades', align: 'r', w: '23%' }, { key: 'p', label: 'Cobert.', align: 'r', w: '21%', cls: (r) => r.tone }],
        rows: [
          { c: 'Farmacias', o: fmt.int(o.farmacias), u: fmt.int(u.n), p: cov(u.n, o.farmacias), tone: u.n / o.farmacias >= 0.99 ? 'good' : 'warn' },
          { c: 'Importe', o: fmt.money(o.importe), u: fmt.money(u.imp), p: cov(u.imp, o.importe), tone: u.imp / o.importe >= 0.99 ? 'good' : 'warn' },
          { c: 'Meta', o: fmt.money(o.meta), u: fmt.money(u.meta), p: cov(u.meta, o.meta), tone: u.meta / o.meta >= 0.99 ? 'good' : 'warn' },
          { c: S.levelPl + ' con cifras', o: fmt.int(S.ents.length), u: fmt.int(S.entsWith.length), p: cov(S.entsWith.length, S.ents.length), tone: S.entsWith.length === S.ents.length ? 'good' : 'warn' },
          { c: `Importe en ${lower(S.levelPl)}`, o: fmt.money(o.importe), u: fmt.money(S.entsWith.reduce((s, e) => s + e.imp, 0)), p: fmt.pct(S.entsCover), tone: S.entsCover >= 0.99 ? 'good' : 'warn' },
        ],
      }));
      const notes = [];
      if (u.huerfanas) notes.push(`${fmt.int(u.huerfanas)} unidades con ${lower(S.level)} vacío o que no coincide con ninguno (p. ej. errores de captura).`);
      if (S.entsSinDato.length) notes.push(`${S.entsSinDato.length} ${lower(S.level)} sin cifras en el corte.`);
      notes.push(ctx.issues.length ? 'Verificación: ' + ctx.issues.join('; ') + '.' : 'Verificación: bandas suman las unidades con meta y cada cumplimiento es importe ÷ meta, sin diferencias.');
      host.append(callout({ kind: ctx.issues.length ? 'alerta' : 'dato', text: notes.join(' '), delay: 700 }));
      host.append(src(`Oficial: Digital Room (${periodoText(S.periodo)}). Unidades: suma de las filas del mapa. Cobertura = unidades ÷ oficial.`));
    },
  }),
];

// ------------------------------------------------------------------ ESTRATEGIAS
const unitRows = (S, units, cols = 5) => units.slice(0, cols).map((x) => ({
  n: x.name.replace(/^d+-/, ''), e: tc(x.estado || 'Sin estado'), c: fmt.pct(x.cump), f: fmt.money(S.gapOf(x)), tone: x.cump >= 1 ? 'good' : x.cump >= 0.97 ? 'warn' : 'bad',
}));
const UNIT_COLS = [
  { key: 'n', label: 'Unidad', sub: 'e', w: '54%' },
  { key: 'c', label: 'Cumpl.', align: 'r', w: '21%', cls: (r) => r.tone }, { key: 'f', label: 'Faltan', align: 'r', w: '25%' },
];

export const ESTRATEGIAS = [
  sec({
    icon: 'target-arrow', kicker: 'Rápidas', title: 'Unidades a un paso de la meta',
    sub: (S) => `${fmt.int(S.units.near.length)} unidades entre 97 % y 99.9 %`,
    build(host, S) {
      const u = S.units, o = S.official;
      if (!u.near.length) { host.append(callout({ kind: 'dato', text: 'No hay unidades en esa franja.' })); return; }
      const after = o.importe != null && o.meta ? (o.importe + u.nearGap) / o.meta : null;
      const g = document.createElement('div');
      g.className = 'vz-grid6';
      g.append(
        tile({ label: 'Brecha por cerrar', icon: 'coins', v: u.nearGap, format: fmt.money, text: fmt.money(u.nearGap), sub: `${fmt.money(u.nearGap / u.near.length)} por unidad en promedio`, tone: 'warn', delay: 0 }),
        tile({ label: 'Cumplimiento oficial', icon: 'target-arrow', v: after, format: fmt.pct, text: fmt.pct(after), sub: `Hoy ${fmt.pct(o.cumpl)} · ${fmt.pp(after - o.cumpl)}`, tone: 'good', bar: after == null ? null : { ratio: after, color: bandColor(after) }, delay: 140 }),
      );
      host.append(g, table({ cols: UNIT_COLS, rows: unitRows(S, u.near, 3), delay: 400 }));
      host.append(callout({ kind: 'idea', title: 'Sugerencia:', text: `empezar por estas ${fmt.int(u.near.length)}: cerrar su brecha mueve el cumplimiento oficial ${fmt.pp(after - o.cumpl).replace('+', '')}.`, delay: 1000 }));
      host.append(src('(Importe oficial + brecha de estas) ÷ meta oficial. Tabla: las 3 de mayor brecha.'));
    },
  }),
  sec({
    icon: 'chart-dots', kicker: 'Concentración',
    title: (S) => { const u = S.units, n = u.below.length; if (!n) return 'Sin brecha en unidades'; const k = u.cum.findIndex((c) => c >= 0.5) + 1; return `La mitad de la brecha está en ${fmt.pct(k / n, 0)} de las unidades`; },
    sub: (S) => `${fmt.int(S.units.below.length)} unidades bajo 97 % · brecha ${fmt.money(S.units.belowGap)}`,
    build(host, S) {
      const u = S.units, n = u.below.length;
      if (!n) { host.append(callout({ kind: 'dato', text: 'Ninguna unidad bajo 97 %.' })); return; }
      const step = Math.max(1, Math.round(n / 60));
      const pts = [{ k: 0, share: 0 }];
      for (let k = step; k < n; k += step) pts.push({ k, share: u.cum[k - 1] });
      pts.push({ k: n, share: 1 });
      const at = (p) => Math.max(1, Math.ceil(n * p));
      const ks = [0.1, 0.25, 0.5].map((p) => ({ p, k: at(p) }));
      host.append(pareto({ points: pts, n, marks: ks.map(({ p, k }) => ({ k, share: u.cum[k - 1], text: `${fmt.pct(p, 0)} → ${fmt.pct(u.cum[k - 1], 0)}` })), xLabel: 'unidades', yLabel: 'Brecha' }));
      const top = ks[0], spread = u.cum[top.k - 1] < 0.4;
      host.append(callout({ kind: 'dato', text: `Las ${fmt.int(top.k)} unidades de mayor brecha (${fmt.pct(top.p, 0)}) suman ${fmt.pct(u.cum[top.k - 1], 0)} de los ${fmt.money(u.belowGap)}.`, delay: 900 }));
      host.append(callout({ kind: 'idea', title: 'Sugerencia:', text: spread ? 'la brecha está repartida: conviene combinar la lista de mayores con acciones por territorio (carta anterior), no un plan de pocas unidades.' : `un plan con esas ${fmt.int(top.k)} unidades ataca la mayor parte de la brecha.`, delay: 1100 }));
      host.append(src('Curva: brecha acumulada (meta − importe) de unidades bajo 97 %, de mayor a menor. Marcas: % de unidades → % de la brecha.'));
    },
  }),
  sec({
    icon: 'map-pin', kicker: 'Territorio', title: (S) => `${S.levelPl} con mayor brecha`, sub: (S) => `Meta − importe, oficial por ${lower(S.level)}`,
    build(host, S) {
      const gaps = S.entsWith.filter((e) => e.gap > 0).sort((a, b) => b.gap - a.gap);
      if (!gaps.length) { host.append(callout({ kind: 'dato', text: 'Ninguna entidad por debajo de su meta.' })); return; }
      const top = gaps.slice(0, 6);
      const total = gaps.reduce((s, e) => s + e.gap, 0);
      host.append(bars({ rows: top.map((e) => ({ label: tc(e.nombre), ratio: e.gap / top[0].gap, text: fmt.money(e.gap), sub: `cumpl. ${fmt.pct(e.cumpl)}`, color: bandColor(e.cumpl) })), scaleMax: 1 }));
      const t3 = top.slice(0, 3).reduce((s, e) => s + e.gap, 0);
      host.append(callout({ kind: 'dato', text: `Las 3 primeras suman ${fmt.pct(t3 / total, 0)} de la brecha de ${gaps.length} ${lower(S.levelPl)} bajo meta (${fmt.money(total)}).`, delay: 800 }));
      host.append(callout({ kind: 'idea', title: 'Sugerencia:', text: `concentrar visitas y seguimiento en ${top.slice(0, 3).map((e) => tc(e.nombre)).join(', ')}.`, delay: 1000 }));
      host.append(src(official(S)));
    },
  }),
  sec({
    icon: 'trending-up', kicker: 'Ritmo', title: 'Crecen, pero no llegan', sub: (S) => (S.units.quad ? `${fmt.int(S.units.quad.n)} unidades con meta y crecimiento` : 'Sin crecimiento por unidad'),
    build(host, S) {
      const q = S.units.quad;
      if (!q) { host.append(callout({ kind: 'alerta', text: `${S.name} no trae crecimiento vs. año anterior por unidad; esta lectura no está disponible.` })); return; }
      const sh = (n) => `${fmt.pct(n / q.n)} de ${fmt.int(q.n)}`;
      host.append(quad({
        yLabel: 'Crecimiento vs. año ant.', xLabel: 'Cumplimiento de meta',
        cells: [
          { v: q.upBelow, format: fmt.int, label: 'Crecen, bajo meta', sub: sh(q.upBelow), tone: 'warn' },
          { v: q.upMeta, format: fmt.int, label: 'Crecen y cumplen', sub: sh(q.upMeta), tone: 'good' },
          { v: q.downBelow, format: fmt.int, label: 'Caen y no cumplen', sub: sh(q.downBelow), tone: 'bad' },
          { v: q.downMeta, format: fmt.int, label: 'Cumplen aunque caen', sub: sh(q.downMeta), tone: 'info' },
        ],
      }));
      host.append(
        callout({ kind: 'idea', title: 'Sugerencia:', text: `las ${fmt.int(q.upBelow)} que crecen pero no llegan sugieren revisar si su meta es exigente; las ${fmt.int(q.downBelow)} que caen y no cumplen son la prioridad de rescate.`, delay: 900 }),
        src('Izquierda = cumplimiento < 100 %; arriba = crecimiento ≥ 0. Base: unidades con meta y con dato de crecimiento.'),
      );
    },
  }),
  sec({
    icon: 'building-store', kicker: 'Formato', title: 'El potencial por formato', sub: (S) => `${S.name}: sucursales y franquicias`,
    build(host, S) {
      const f = Object.values(S.units.formats).filter((x) => x.cumpl != null).sort((a, b) => a.cumpl - b.cumpl);
      if (f.length < 2) { host.append(callout({ kind: 'alerta', text: 'Se necesitan sucursales y franquicias con meta para comparar.' })); return; }
      const [low, high] = [f[0], f[f.length - 1]];
      const extra = (high.cumpl - low.cumpl) * low.meta;
      host.append(bars({ rows: f.map((x) => ({ label: x.name, ratio: x.cumpl, text: fmt.pct(x.cumpl), sub: `${fmt.int(x.nMeta)} con meta`, color: bandColor(x.cumpl) })), scaleMax: Math.max(1.1, high.cumpl) * 1.02, mark: 1, gap: true }));
      const g = document.createElement('div');
      g.className = 'vz-grid6';
      g.append(
        tile({ label: `Si ${lower(low.name)} igualan`, icon: 'scale', v: extra, format: fmt.money, text: fmt.money(extra), sub: `a ${lower(high.name)} (${fmt.pct(high.cumpl)})`, tone: 'good', delay: 300 }),
        tile({ label: 'Diferencia', icon: 'arrows-diff', v: high.cumpl - low.cumpl, format: (v) => fmt.pp(v).replace('+', ''), text: fmt.pp(high.cumpl - low.cumpl).replace('+', ''), sub: `entre ${lower(high.name)} y ${lower(low.name)}`, tone: 'warn', delay: 450 }),
      );
      host.append(g, callout({ kind: 'idea', title: 'Sugerencia:', text: `llevar a ${lower(low.name)} al nivel de ${lower(high.name)} equivale a ${fmt.money(extra)} de importe sobre su meta de ${fmt.money(low.meta)}.`, delay: 900 }));
      host.append(src('Importe adicional = diferencia de cumplimiento × meta del formato más bajo (unidades con meta).'));
    },
  }),
  sec({
    icon: 'clipboard-check', kicker: 'Gestión', title: 'Metas y datos por completar', sub: (S) => `${fmt.int(S.units.nSinMeta)} unidades sin meta`,
    build(host, S) {
      const u = S.units, o = S.official;
      const items = [];
      if (u.nSinMeta) items.push({ title: `Asignar meta a ${fmt.int(u.nSinMeta)} unidades`, text: `Hoy su importe proyectado de ${fmt.money(u.sinMetaImp)} no se mide contra meta.` });
      if (o.farmacias != null && o.farmacias > u.n) items.push({ title: `Ubicar ${fmt.int(o.farmacias - u.n)} farmacias`, text: 'Están en el total oficial pero no en el mapa de unidades.' });
      if (u.huerfanas) items.push({ title: `Corregir ${lower(S.level)} en ${fmt.int(u.huerfanas)} unidades`, text: 'Vacío o con un nombre que no coincide con ninguno de la lista oficial.' });
      if (!u.quad) items.push({ title: 'Cargar crecimiento por unidad', text: `${S.name} no lo trae; sin él no se puede separar quién crece de quién cae.` });
      if (S.entsSinDato.length) items.push({ title: `Completar ${S.entsSinDato.length} ${lower(S.level)} sin cifras`, text: S.entsSinDato.map((e) => tc(e.nombre)).join(', ') + '.' });
      if (!items.length) items.push({ title: 'Datos completos', text: 'No hay pendientes de captura en este corte.' });
      const shown = items.slice(0, 4);
      host.append(list({ items: shown, numbered: true }));
      const top = S.all.filter((x) => x.meta == null).sort((a, b) => (b.imp || 0) - (a.imp || 0)).slice(0, 3);
      if (top.length && shown.length <= 3) host.append(table({ cols: [{ key: 'n', label: 'Mayor importe sin meta', w: '46%' }, { key: 'e', label: 'Entidad', w: '30%' }, { key: 'i', label: 'Importe', align: 'r', w: '24%' }], rows: top.map((x) => ({ n: x.name, e: tc(x.estado || 'Sin estado'), i: fmt.money(x.imp) })), delay: 700 }));
      host.append(src('Datos pendientes, no recomendaciones de negocio: salen de comparar el total oficial con las filas de unidades.'));
    },
  }),
];
