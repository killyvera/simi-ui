// exe-card.js: ficha del modo ExE a la derecha del globo, con la misma pieza visual que la ficha normal (ent-card, cty-*):
// panel con inclinación, rótulo, título y corte, y debajo el contenido. Arriba del contenido van el diagnóstico (con anterior /
// siguiente y buscador) y los filtros; abajo, el nivel elegido: país (casos y estados principales) o estado (su escala).
import { use3D, FOLLOW_POINTER } from './ui-mode.js';
import { mouseOnly } from './map-touch.js';
import { RISK_LABELS, riskColor, formatScaleLine } from './exe-virality.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const int = (v) => (v == null || !Number.isFinite(Number(v)) ? '—' : Math.round(Number(v)).toLocaleString('es-MX'));
const pct = (v) => (v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toLocaleString('es-MX', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%');
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const periodoLabel = (p) => { const s = String(p || ''); return /^\d{6}$/.test(s) ? `${MONTHS[Number(s.slice(4)) - 1]} ${s.slice(0, 4)}` : s; };
const SEXOS = [['', 'Sexo: todos'], ['MUJER', 'Mujer'], ['HOMBRE', 'Hombre'], ['INTERSEXUAL', 'Intersexual']];
const EDADES = [['', 'Edad: todas'], ['0-17', '0 a 17'], ['18-25', '18 a 25'], ['26-35', '26 a 35'], ['36-50', '36 a 50'], ['50+', '50 o más']];

const tile = (color, icon, label, value) =>
  `<div class="cty-tile" style="--t:${color}"><i class="ti ti-${icon}" aria-hidden="true"></i><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
const row = (label, value, chip) =>
  `<p><span>${esc(label)}</span><b>${chip ? `<i class="exe-chip" style="--c:${chip}" aria-hidden="true"></i>` : ''}${esc(value)}</b></p>`;

/**
 * hooks: onDiag(nombre), onDiagStep(±1), onSearch(term) → Promise<rows>, onFiltro({ periodo|sexo|rangoEdad }), onEstado(nombre),
 * onMunicipio(cve), onViz(clave), onBack() (sube un nivel), onGo('pais'|'estado'|'municipio'), onZoom(±1), onFrame().
 */
export function createExeCard(hooks) {
  const el = document.createElement('aside');
  el.className = 'ent-card exe-card';
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', 'ExE diagnósticos');
  el.innerHTML = `
    <div class="ent-tilt">
    <div class="ent-panel">
      <span class="ent-sheen" aria-hidden="true"></span>
      <header>
        <div><nav class="ent-crumbs" aria-label="Ruta" hidden></nav><span class="ent-kicker"></span><h3></h3><small class="ent-periodo"></small></div>
        <button type="button" class="ent-x" hidden aria-label="Volver al país" title="Volver al país"><i class="ti ti-arrow-back-up" aria-hidden="true"></i></button>
        <button type="button" class="ent-close" hidden aria-label="Cerrar mapa" title="Cerrar mapa"><i class="ti ti-x" aria-hidden="true"></i></button>
      </header>
      <div class="exe-diag">
        <button type="button" class="exe-step" data-step="-1" aria-label="Diagnóstico anterior" title="Diagnóstico anterior"><i class="ti ti-chevron-left" aria-hidden="true"></i></button>
        <button type="button" class="exe-diag-name" aria-expanded="false" aria-controls="exeDiagPop"><span>Diagnóstico</span><b>—</b></button>
        <button type="button" class="exe-step" data-step="1" aria-label="Diagnóstico siguiente" title="Diagnóstico siguiente"><i class="ti ti-chevron-right" aria-hidden="true"></i></button>
      </div>
      <div class="exe-diag-pop" id="exeDiagPop" hidden>
        <input type="search" placeholder="Buscar diagnóstico…" aria-label="Buscar diagnóstico" autocomplete="off" spellcheck="false">
        <ul role="listbox" aria-label="Diagnósticos"></ul>
      </div>
      <div class="exe-filtros">
        <select data-f="periodo" aria-label="Periodo"></select>
        <select data-f="sexo" aria-label="Sexo">${SEXOS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
        <select data-f="rangoEdad" aria-label="Rango de edad">${EDADES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
      </div>
      <div class="exe-viz" role="radiogroup" aria-label="Vista del mapa"></div>
      <div class="ent-rows"></div>
      <div class="exe-detalle" hidden></div>
      <p class="ent-note"></p>
    </div>
    <div class="ent-views" role="group" aria-label="Controles del mapa">
      <button type="button" class="ent-act" data-act="zoomin" style="--vc:var(--data-view-action)" aria-label="Acercar" title="Acercar"><span class="ent-ic" aria-hidden="true"><i class="ti ti-zoom-in"></i></span><span class="ent-lb" aria-hidden="true">Acercar</span></button>
      <button type="button" class="ent-act" data-act="zoomout" style="--vc:var(--data-view-action)" aria-label="Alejar" title="Alejar"><span class="ent-ic" aria-hidden="true"><i class="ti ti-zoom-out"></i></span><span class="ent-lb" aria-hidden="true">Alejar</span></button>
      <button type="button" class="ent-act" data-act="frame" style="--vc:var(--data-view-action)" aria-label="Encuadrar" title="Encuadrar"><span class="ent-ic" aria-hidden="true"><i class="ti ti-focus-centered"></i></span><span class="ent-lb" aria-hidden="true">Encuadrar</span></button>
    </div>
    </div>`;
  const $ = (s) => el.querySelector(s);
  const kicker = $('.ent-kicker'), title = $('h3'), when = $('.ent-periodo'), rows = $('.ent-rows'), note = $('.ent-note');
  const back = $('.ent-x'), crumbs = $('.ent-crumbs');
  const diagName = $('.exe-diag-name b'), diagBtn = $('.exe-diag-name'), pop = $('.exe-diag-pop');
  const search = pop.querySelector('input'), list = pop.querySelector('ul');
  const perSel = $('select[data-f="periodo"]');

  back.addEventListener('click', () => hooks.onBack());
  crumbs.addEventListener('click', (e) => { const b = e.target.closest('button[data-go]'); if (b) hooks.onGo(b.dataset.go); });
  el.querySelectorAll('.exe-step').forEach((b) => b.addEventListener('click', () => hooks.onDiagStep(Number(b.dataset.step))));
  $('.ent-views').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    if (b.dataset.act === 'frame') hooks.onFrame(); else hooks.onZoom(b.dataset.act === 'zoomin' ? 1 : -1);
  });
  // perfil y medicamento (país y estado): barras de edad y sexo que filtran, tratamientos, ventas y unidades
  const detalleEl = $('.exe-detalle');
  detalleEl.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-filtro]');
    if (b) hooks.onFiltro({ [b.dataset.filtro]: b.getAttribute('aria-pressed') === 'true' ? null : b.dataset.valor });
  });
  const money = (v) => (Number.isFinite(Number(v)) ? Number(v).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }) : '—');
  const bars = (items, filtro, activo) => {
    const max = Math.max(1, ...items.map((i) => i.total));
    const sum = items.reduce((s, i) => s + i.total, 0) || 1;
    return `<ul class="exe-bars">${items.map((i) => `<li><button type="button" data-filtro="${filtro}" data-valor="${esc(i.valor)}" aria-pressed="${i.valor === activo}"
      title="${i.valor === activo ? 'Quitar filtro' : 'Filtrar por ' + esc(i.label)}"><span>${esc(i.label)}</span><i style="--w:${((i.total / max) * 100).toFixed(1)}%" aria-hidden="true"></i>
      <b>${int(i.total)}</b><em>${pct((i.total / sum) * 100)}</em></button></li>`).join('')}</ul>`;
  };
  const vizEl = $('.exe-viz');
  vizEl.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-viz]');
    if (b && b.getAttribute('aria-checked') !== 'true') hooks.onViz(b.dataset.viz);
  });
  el.querySelectorAll('.exe-filtros select').forEach((s) => s.addEventListener('change', () => {
    const v = s.value || null;
    hooks.onFiltro({ [s.dataset.f]: s.dataset.f === 'periodo' && v ? Number(v) : v });
  }));
  // lista del buscador: sin texto, el top del alcance; con 2 letras o más, la búsqueda en la base
  let top = [], searchSeq = 0, searchTimer = 0;
  const paintList = (items, empty) => {
    list.innerHTML = items.length
      ? items.map((d) => `<li role="option" tabindex="-1" data-d="${esc(d.diagnostico)}"><span>${esc(d.diagnostico)}</span><b>${int(d.casos)}</b></li>`).join('')
      : `<li class="exe-empty">${esc(empty)}</li>`;
  };
  const openPop = (on) => {
    pop.hidden = !on;
    diagBtn.setAttribute('aria-expanded', String(on));
    if (on) { search.value = ''; paintList(top, 'Sin diagnósticos en este corte.'); search.focus(); }
  };
  diagBtn.addEventListener('click', () => openPop(pop.hidden));
  list.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-d]');
    if (!li) return;
    openPop(false);
    hooks.onDiag(li.dataset.d);
  });
  search.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); openPop(false); diagBtn.focus(); } });
  search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    const term = search.value.trim();
    if (term.length < 2) { paintList(top, 'Sin diagnósticos en este corte.'); return; }
    const seq = ++searchSeq;
    list.innerHTML = '<li class="exe-empty">Buscando…</li>';
    searchTimer = setTimeout(() => {
      hooks.onSearch(term).then((r) => { if (seq === searchSeq) paintList(r, 'Ningún diagnóstico coincide.'); },
        () => { if (seq === searchSeq) paintList([], 'No se pudo buscar.'); });
    }, 300);
  });

  // la ficha se inclina hacia el ratón como la normal (cartas en 3D)
  const tilt = $('.ent-tilt'), panel = $('.ent-panel');
  tilt.addEventListener('pointermove', (e) => {
    if (!FOLLOW_POINTER || !mouseOnly(e) || !use3D('cards') || e.target.closest('.exe-diag-pop, select')) return;
    const r = panel.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    tilt.style.setProperty('--ry', (x * 10).toFixed(2) + 'deg');
    tilt.style.setProperty('--rx', (-y * 8).toFixed(2) + 'deg');
    tilt.style.setProperty('--mx', ((x + 0.5) * 100).toFixed(1) + '%');
  });
  tilt.addEventListener('pointerleave', () => { for (const v of ['--ry', '--rx', '--mx']) tilt.style.removeProperty(v); });

  // path: niveles de arriba [{ go, label }] (México › Estado); sin niveles no hay ruta ni flecha
  const head = ({ accent, kick, name, periodo, path = [] }) => {
    el.style.setProperty('--acc', accent);
    kicker.textContent = kick;
    title.textContent = name;
    when.textContent = periodo ? 'Corte ' + periodoLabel(periodo) : '';
    back.hidden = !path.length;
    $('.ent-close').hidden = !!path.length;   // cerrar el mapa: solo a nivel pais
    back.title = path.length ? 'Volver a ' + path[path.length - 1].label : '';
    back.setAttribute('aria-label', back.title || 'Volver');
    crumbs.hidden = !path.length;
    crumbs.innerHTML = path.map((c) => `<button type="button" data-go="${c.go}" title="Ir a ${esc(c.label)}">${esc(c.label)}</button>`).join('<i aria-hidden="true">›</i>');
  };
  // lista de municipios de la ficha de estado: cada fila lleva a su municipio (si tiene polígono)
  const muniList = (munis) => (munis?.length ? `<h5 class="exe-sub">Municipios con más casos</h5>
    <div class="cty-list exe-top">${munis.map((m) => `<p>${m.cve
      ? `<button type="button" data-cve="${esc(m.cve)}"><i class="exe-chip" style="--c:${riskColor(m.risk)}" aria-hidden="true"></i>${esc(m.nombre)}</button>`
      : `<span><i class="exe-chip" style="--c:${riskColor(m.risk)}" aria-hidden="true"></i>${esc(m.nombre)}</span>`}<b>${int(m.casos)}</b></p>`).join('')}</div>` : '');
  const bindMunis = () => rows.querySelectorAll('button[data-cve]').forEach((b) => b.addEventListener('click', () => hooks.onMunicipio(b.dataset.cve)));

  return {
    el,
    show(on) { el.classList.toggle('on', on); if (!on) openPop(false); },
    setDiagnostico(nombre) { diagName.textContent = nombre || '—'; diagBtn.title = nombre || ''; },
    setTop(items) { top = items || []; if (!pop.hidden && search.value.trim().length < 2) paintList(top, 'Sin diagnósticos en este corte.'); },
    setPeriodos(periodos, actual) {
      perSel.innerHTML = periodos.map((p) => `<option value="${p}"${Number(p) === Number(actual) ? ' selected' : ''}>${esc(periodoLabel(p))}</option>`).join('');
    },
    /**
     * Perfil y medicamento del diagnóstico en el alcance (país o estado). d = null lo oculta; d.loading muestra "cargando".
     * d: { edades, sexos, sexo, rangoEdad, tratamientos, ventas, unidades, casosFiltrados, filtrado, error }
     */
    setDetalle(d) {
      detalleEl.hidden = !d;
      if (!d) { detalleEl.innerHTML = ''; return; }
      if (d.loading) { detalleEl.innerHTML = '<h5 class="exe-sub">Perfil del diagnóstico</h5><p class="exe-more">Cargando perfil y medicamento…</p>'; return; }
      const trat = d.tratamientos || [];
      const v = d.ventas;   // undefined: cargando; null: sin producto; { error }; { importe, piezas, skus, periodo }
      const hay = v && !v.error && (Number(v.importe) || Number(v.piezas));
      const ventasRows = hay ? row('Venta del producto principal', money(v.importe)) + row('Piezas vendidas', int(v.piezas)) : '';
      const ventasNota = hay
        ? `Referencia nacional · México · periodo ${periodoLabel(v.periodo || d.periodo)}${Number(v.skus) > 1 ? ` · ${int(v.skus)} SKUs` : ''} (aprox., sin filtro estatal).`
        : v === undefined ? 'Cargando ventas…'
          : v && v.error ? 'No se pudo cargar la referencia de ventas.'
            : 'Sin coincidencias en ventas nacionales para este tratamiento.';
      detalleEl.innerHTML = `
        <h5 class="exe-sub">Edad de los pacientes</h5>
        ${d.edades?.length ? bars(d.edades, 'rangoEdad', d.rangoEdad) : '<p class="exe-more">Sin datos de edad.</p>'}
        <h5 class="exe-sub">Sexo</h5>
        ${d.sexos?.length ? bars(d.sexos, 'sexo', d.sexo) : '<p class="exe-more">Sin datos de sexo.</p>'}
        ${d.filtrado ? `<div class="cty-list">${row('Casos con los filtros', int(d.casosFiltrados))}</div>` : ''}
        <h5 class="exe-sub">Medicamento</h5>
        <div class="cty-list">
          ${row('Producto principal', trat[0] ? trat[0].tratamiento : '—')}
          ${trat.slice(1, 4).map((t) => row('Adicional', t.tratamiento)).join('')}
        </div>
        <h5 class="exe-sub">Ventas y logística</h5>
        <div class="cty-list">${row('Unidades que atendieron', int(d.unidades))}${ventasRows}</div>
        <p class="exe-more">${esc(ventasNota)}</p>
        ${d.error ? `<p class="exe-more exe-err">${esc(d.error)}</p>` : ''}`;
    },
    /** Botones de vista: options [[clave, rótulo, icono]], la activa resaltada. */
    setViz(options, active) {
      vizEl.innerHTML = options.map(([k, label, icon]) =>
        `<button type="button" role="radio" data-viz="${k}" aria-checked="${k === active}"><i class="ti ti-${icon}" aria-hidden="true"></i>${esc(label)}</button>`).join('');
    },
    setFiltros({ sexo, rangoEdad }) {
      $('select[data-f="sexo"]').value = sexo || '';
      $('select[data-f="rangoEdad"]').value = rangoEdad || '';
    },
    /** Cargando o error: el contenido se atenúa y la nota lo dice. */
    status(text, kind = '') {
      el.classList.toggle('exe-busy', kind === 'busy');
      note.textContent = text || '';
      note.classList.toggle('exe-err', kind === 'error');
    },
    /** Nivel país: total de casos, mosaicos y los estados con más casos (cada fila lleva a su estado). */
    showPais({ periodo, annotated }) {
      const total = annotated.reduce((s, r) => s + r._viralidad.casos, 0);
      const sorted = [...annotated].sort((a, b) => b._viralidad.casos - a._viralidad.casos);
      const altos = annotated.filter((r) => r._viralidad.risk >= 2).length;
      const first = sorted[0]?._viralidad;
      head({ accent: 'var(--data-exe-accent)', kick: 'ExE · Diagnósticos', name: 'México', periodo });
      rows.innerHTML = `
        <div class="cty-hero"><span class="cty-label">Casos del diagnóstico</span><strong class="cty-big">${int(total)}</strong>
          <span class="cty-delta">${esc(formatScaleLine(annotated[0]?._viralidad.scale))}</span></div>
        <div class="cty-tiles">
          ${tile('var(--data-exe-risk-0)', 'map-2', 'Estados con casos', int(annotated.filter((r) => r._viralidad.casos > 0).length))}
          ${tile('var(--data-exe-risk-3)', 'alert-triangle', 'Viralidad alta o muy alta', int(altos))}
          ${tile('var(--data-exe-accent)', 'trophy', 'Más casos', first ? first.nombre : '—')}
          ${tile('var(--data-exe-risk-1)', 'percentage', 'Su parte del total', first ? pct(first.pctDelTotal) : '—')}
        </div>
        <div class="cty-list exe-top">${sorted.slice(0, 8).map((r) => `<p><button type="button" data-ent="${esc(r.estadoinegi)}"><i class="exe-chip" style="--c:${riskColor(r._viralidad.risk)}" aria-hidden="true"></i>${esc(r._viralidad.nombre)}</button><b>${int(r._viralidad.casos)}</b></p>`).join('')}</div>`;
      rows.querySelectorAll('button[data-ent]').forEach((b) => b.addEventListener('click', () => hooks.onEstado(b.dataset.ent)));
      note.textContent = annotated.length ? 'Toca un estado para ver su detalle.' : 'Sin casos de este diagnóstico en el corte.';
      el.classList.add('on');
    },
    /** Nivel estado: sus casos, su escala de viralidad (color de la matriz) y su lugar en el país. */
    showEstado({ periodo, nombre, row: r, rank, of, munis, munisStatus }) {
      const v = r?._viralidad;
      head({ accent: v ? riskColor(v.risk) : 'var(--data-band-none)', kick: 'Estado · ExE', name: nombre, periodo, path: [{ go: 'pais', label: 'México' }] });
      rows.innerHTML = v ? `
        <div class="cty-hero"><span class="cty-label">Casos del diagnóstico</span><strong class="cty-big">${int(v.casos)}</strong>
          <span class="cty-delta"><i class="exe-chip" style="--c:${riskColor(v.risk)}" aria-hidden="true"></i>Viralidad ${esc(RISK_LABELS[v.risk].toLowerCase())}</span></div>
        <div class="cty-tiles">
          ${tile(riskColor(v.risk), 'flame', 'Escala', `${v.probLabel} · ${v.impLabel}`)}
          ${tile('var(--data-exe-accent)', 'percentage', 'Parte del total nacional', pct(v.pctDelTotal))}
          ${tile('var(--data-exe-risk-1)', 'list-numbers', 'Lugar nacional', `${rank} de ${of}`)}
          ${tile('var(--data-exe-risk-0)', 'chart-bar', 'Promedio por estado', int(v.scale.avg))}
        </div>
        <div class="cty-list">${row('Probabilidad', v.probLabel, riskColor(v.risk))}${row('Importancia', v.impLabel)}${row('Percentil entre estados', pct(v.pctProb))}</div>
        ${muniList(munis)}`
        : '<div class="cty-hero"><span class="cty-label">Casos del diagnóstico</span><strong class="cty-big">0</strong></div>';
      bindMunis();
      note.textContent = !v ? 'Este estado no tiene casos del diagnóstico en el corte.' : munisStatus || 'Toca un municipio para ver su detalle.';
      el.classList.add('on');
    },
    /** Punto de incidencia (CP o unidad): sus casos, su escala entre los puntos de la vista y, en un CP, sus farmacias. */
    showPunto({ periodo, punto: p, path, rank, of, diagnostico }) {
      const v = p._viralidad;
      const cp = p.kind === 'cp';
      head({ accent: v ? riskColor(v.risk) : 'var(--data-band-none)', kick: cp ? 'Código postal · ExE' : (p.div === 'FRA' ? 'Franquicia · ExE' : p.div === 'SUC' ? 'Sucursal · ExE' : 'Unidad · ExE'),
        name: cp ? 'CP ' + p.label : p.label, periodo, path });
      const farm = cp && p.farmacias?.length
        ? `<h5 class="exe-sub">Farmacias donde se atendieron</h5><div class="cty-list">${p.farmacias.slice(0, 6).map((f) => row(f.label, int(f.total))).join('')}</div>`
          + (p.farmacias.length > 6 ? `<p class="exe-more">y ${p.farmacias.length - 6} más</p>` : '')
        : '';
      rows.innerHTML = `
        <div class="cty-hero"><span class="cty-label">Casos del diagnóstico</span><strong class="cty-big">${int(p.total)}</strong>
          ${v ? `<span class="cty-delta"><i class="exe-chip" style="--c:${riskColor(v.risk)}" aria-hidden="true"></i>Viralidad ${esc(RISK_LABELS[v.risk].toLowerCase())}</span>` : ''}</div>
        <div class="cty-tiles">
          ${tile(v ? riskColor(v.risk) : 'var(--data-band-none)', 'flame', 'Escala', v ? `${v.probLabel} · ${v.impLabel}` : '—')}
          ${tile('var(--data-exe-accent)', 'percentage', 'Parte de la vista', v ? pct(v.pctDelTotal) : '—')}
          ${tile('var(--data-exe-risk-1)', 'list-numbers', cp ? 'Lugar entre los CP' : 'Lugar entre las unidades', rank ? `${rank} de ${of}` : '—')}
          ${tile('var(--data-exe-risk-0)', cp ? 'building-store' : 'id', cp ? 'Farmacias' : 'Clave', cp ? int(p.farmacias?.length) : p.key)}
        </div>
        <div class="cty-list">${row('Diagnóstico', diagnostico || '—')}</div>
        ${farm}`;
      note.textContent = '';
      el.classList.add('on');
    },
    /** Nivel municipio: sus casos y su escala entre los municipios del estado. */
    showMunicipio({ periodo, nombre, estadoNombre, row: r, rank, of, estadoCasos }) {
      const v = r?._viralidad;
      head({ accent: v ? riskColor(v.risk) : 'var(--data-band-none)', kick: 'Municipio · ExE', name: nombre, periodo,
        path: [{ go: 'pais', label: 'México' }, { go: 'estado', label: estadoNombre }] });
      rows.innerHTML = v ? `
        <div class="cty-hero"><span class="cty-label">Casos del diagnóstico</span><strong class="cty-big">${int(v.casos)}</strong>
          <span class="cty-delta"><i class="exe-chip" style="--c:${riskColor(v.risk)}" aria-hidden="true"></i>Viralidad ${esc(RISK_LABELS[v.risk].toLowerCase())} en el estado</span></div>
        <div class="cty-tiles">
          ${tile(riskColor(v.risk), 'flame', 'Escala', `${v.probLabel} · ${v.impLabel}`)}
          ${tile('var(--data-exe-accent)', 'percentage', 'Parte del estado', estadoCasos ? pct((v.casos / estadoCasos) * 100) : '—')}
          ${tile('var(--data-exe-risk-1)', 'list-numbers', 'Lugar en el estado', `${rank} de ${of}`)}
          ${tile('var(--data-exe-risk-0)', 'chart-bar', 'Promedio por municipio', int(v.scale.avg))}
        </div>
        <div class="cty-list">${row('Probabilidad', v.probLabel, riskColor(v.risk))}${row('Importancia', v.impLabel)}${row('Nombre en la base', r.municipioinegi || '—')}</div>`
        : '<div class="cty-hero"><span class="cty-label">Casos del diagnóstico</span><strong class="cty-big">0</strong></div>';
      note.textContent = v ? '' : 'Este municipio no tiene casos del diagnóstico en el corte.';
      el.classList.add('on');
    },
  };
}
