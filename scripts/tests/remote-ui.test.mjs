import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatIndicator } from '../../web/remote/remote-format.js';

const NB = ' ';
const base = { title: 'México', projected: 4832.6e6, goal: 5e9, cump: 0.966, vsPrev: 0.074, currency: 'MXN' };

test('formatIndicator: importes compactos con moneda, cumplimiento y variación', () => {
  const f = formatIndicator(base);
  assert.equal(f.title, 'México');
  assert.equal(f.projected, `$4,832.6 M${NB}MXN`);
  assert.equal(f.goal, `$5,000.0 M${NB}MXN`);
  assert.equal(f.cumpPct, '96.6%');
  assert.equal(f.vsPrev, '+7.4%');
});

test('formatIndicator: la diferencia vs. meta es proyectado - meta, con signo', () => {
  assert.equal(formatIndicator(base).gap, `−$167.4 M${NB}MXN`);
  assert.equal(formatIndicator({ ...base, projected: 5.2e9 }).gap, `+$200.0 M${NB}MXN`);
});

test('formatIndicator: variación negativa con signo menos', () => {
  assert.equal(formatIndicator({ ...base, vsPrev: -0.031 }).vsPrev, '−3.1%');
});

test('formatIndicator: valores nulos salen como guion', () => {
  const f = formatIndicator({ title: 'X', projected: null, goal: null, cump: null, vsPrev: null, currency: null });
  assert.deepEqual([f.projected, f.goal, f.cumpPct, f.gap, f.vsPrev], ['—', '—', '—', '—', '—']);
  assert.equal(formatIndicator({ ...base, goal: null }).gap, '—');
  assert.equal(formatIndicator({ ...base, projected: null }).gap, '—');
  assert.equal(formatIndicator(null).title, '');
});

test('formatIndicator: sin moneda usa MXN', () => {
  assert.equal(formatIndicator({ ...base, currency: null }).projected, `$4,832.6 M${NB}MXN`);
});

import { kpiView } from '../../web/remote/remote-format.js';

test('kpiView: ventas sin indicador muestra solo el aviso de vacío', () => {
  assert.deepEqual(kpiView({ exe: false, hasIndicator: false }), { empty: true, body: false, exeNote: false });
});
test('kpiView: ventas con indicador muestra solo el cuerpo', () => {
  assert.deepEqual(kpiView({ exe: false, hasIndicator: true }), { empty: false, body: true, exeNote: false });
});
test('kpiView: ExE muestra solo la nota, con o sin indicador', () => {
  const only = { empty: false, body: false, exeNote: true };
  assert.deepEqual(kpiView({ exe: true, hasIndicator: false }), only);
  assert.deepEqual(kpiView({ exe: true, hasIndicator: true }), only);
});
test('kpiView: ventas+indicador -> ExE -> ventas+indicador termina solo con el cuerpo', () => {
  const steps = [{ exe: false, hasIndicator: true }, { exe: true, hasIndicator: true }, { exe: false, hasIndicator: true }].map(kpiView);
  assert.deepEqual(steps[0], { empty: false, body: true, exeNote: false });
  assert.deepEqual(steps[1], { empty: false, body: false, exeNote: true });
  assert.deepEqual(steps[2], { empty: false, body: true, exeNote: false });
});

// ---- estructura de la interfaz del celular (index.html y remote.css, leídos como texto) ----
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { panelKey } from '../../web/remote/remote-touchpad.js';

const REMOTE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'remote');
const html = fs.readFileSync(path.join(REMOTE, 'index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const css = fs.readFileSync(path.join(REMOTE, 'remote.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const attr = (tag, name) => { const m = new RegExp(String.raw`\s${name}="([^"]*)"`).exec(tag); return m ? m[1] : null; };
const text = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
/** Botones: { tag (etiqueta de apertura), name (aria-label o texto visible) }. */
const buttons = [...html.matchAll(/(<button\b[^>]*>)([\s\S]*?)<\/button>/g)].map((m) => ({ tag: m[1], name: attr(m[1], 'aria-label') || text(m[2]) }));
const byId = (id) => { const m = new RegExp(String.raw`<[a-z]+\b[^>]*\sid="${id}"[^>]*>`).exec(html); return m && m[0]; };

test('interfaz: cinco pestañas (Buscar, Micrófono, Control, Dashboards, Ajustes) con aria-controls válidos y Control por omisión', () => {
  assert.match(html, /role="tablist"/);
  const tabs = buttons.filter((b) => attr(b.tag, 'role') === 'tab');
  assert.deepEqual(tabs.map((t) => t.name), ['Buscar', 'Control', 'Dashboards', 'Ajustes', 'Micrófono']);
  for (const t of tabs) {
    const panel = byId(attr(t.tag, 'aria-controls'));
    assert.ok(panel, `${t.name}: aria-controls no apunta a nada`);
    assert.equal(attr(panel, 'role'), 'tabpanel');
    assert.equal(attr(panel, 'aria-labelledby'), attr(t.tag, 'id'));
    const on = t.name === 'Control';
    assert.equal(attr(t.tag, 'aria-selected'), String(on));
    assert.equal(attr(t.tag, 'tabindex'), on ? '0' : '-1');
    assert.equal(/\shidden(\s|>)/.test(panel), !on, `${t.name}: panel visible solo si está seleccionada`);
  }
});

test('interfaz: panel táctil enfocable con nombre, botones de navegación y zoom con nombre accesible', () => {
  const tp = byId('tp');
  assert.ok(tp, 'falta el panel #tp');
  assert.ok(attr(tp, 'aria-label'), 'el panel necesita aria-label');
  assert.equal(attr(tp, 'tabindex'), '0');
  const nav = (action) => buttons.filter((b) => attr(b.tag, 'data-nav') === action).map((b) => b.name);
  assert.ok(nav('back').includes('Regresar'));
  assert.ok(nav('home').includes('Inicio'));
  assert.ok(nav('showMap').includes('Ver mapa'));
  assert.ok(nav('frame').includes('Ajustar vista'));
  assert.ok(nav('zoomIn').includes('Acercar'));
  assert.ok(nav('zoomOut').includes('Alejar'));
  for (const a of ['panLeft', 'panRight', 'panUp', 'panDown']) {
    assert.equal(nav(a).length, 1, `falta la flecha ${a}`);
    assert.ok(nav(a)[0].length > 3, `la flecha ${a} no tiene nombre accesible`);
  }
  // aviso del mapa cerrado (RF-214) y estado de los comandos en la pestaña Control
  assert.match(byId('ctl-status'), /aria-live="polite"/);
  assert.ok(byId('pad-off') && byId('pad-show'));
  assert.match(byId('pad-off'), /role="status"/);   // el aviso se anuncia
});

test('interfaz: Dashboards con tarjetas Ventas y ExE (aria-pressed) y sin secciones fuera de alcance', () => {
  const cards = buttons.filter((b) => attr(b.tag, 'data-mode'));
  assert.deepEqual(cards.map((c) => [attr(c.tag, 'data-mode'), c.name]), [['ventas', 'Ventas'], ['exe', 'ExE']]);
  for (const c of cards) assert.match(attr(c.tag, 'aria-pressed'), /^(true|false)$/);
  for (const word of ['SIMIPET', 'Cafeter[ií]as', 'Log[ií]stica', 'Metas']) {
    assert.doesNotMatch(html, new RegExp(word, 'i'), `${word} está fuera de alcance`);
  }
});

test('interfaz: encabezado con X, nombre de la pantalla con estado en texto y botón de apagar con aria-pressed', () => {
  const top = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
  const order = [...top.matchAll(/<button\b[^>]*\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(order, ['leave-x', 'pill', 'power']);
  const name = buttons.find((b) => attr(b.tag, 'id') === 'pill');
  assert.match(html, /id="screen-name"[^>]*>Mapa Presidencia</);   // nombre por omisión
  assert.match(html, /id="pill-text"[^>]*class="sr"|class="sr"[^>]*id="pill-text"/);   // estado en texto oculto
  assert.ok(name.tag.includes(' data-soon'), 'el triángulo avisa Próximamente');
  const power = buttons.find((b) => attr(b.tag, 'id') === 'power');
  assert.equal(power.name, 'Poner la pantalla en reposo');
  assert.equal(attr(power.tag, 'aria-pressed'), 'false');
});

const block = (open, close) => { const i = html.indexOf(open); return html.slice(i, html.indexOf(close, i)); };
test('interfaz: filas Regresar/Inicio/Ver mapa y Actualizar/Filtros/Ajustar vista/Pantalla completa; Próximamente en una región aria-live', () => {
  const rows = (cls) => [...block(`<div class="${cls}">`, '</div>').matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].map((b) => text(b[1]));
  assert.deepEqual(rows('row3'), ['Regresar', 'Inicio', 'Ver mapa']);
  assert.deepEqual(rows('row4'), ['Actualizar', 'Filtros', 'Ajustar vista', 'Pantalla completa']);
  const soon = buttons.filter((b) => b.tag.includes(' data-soon')).map((b) => b.name);
  for (const n of ['Actualizar', 'Filtros', 'Pantalla completa', 'Ajustes']) assert.ok(soon.includes(n), `${n} sin aviso Próximamente`);
  assert.equal((html.match(/id="soon"/g) || []).length, 1);
  assert.match(byId('soon'), /aria-live="polite"/);
  const mic = block('<section id="p-mic"', '</form>');
  assert.match(mic, /<button id="rec-btn"[^>]*aria-pressed="false"/, 'Micrófono: botón de grabar con aria-pressed');
  assert.match(mic, /id="rec-live"[^>]*aria-live="polite"/);
  assert.match(mic, /<form id="rec-form"[^>]*hidden/);
});

test('interfaz: la X del encabezado abre un <dialog> de confirmación; ya no hay botón #leave suelto', () => {
  const x = buttons.find((b) => b.name === 'Desconectar de la pantalla');
  assert.ok(x, 'falta la X "Desconectar de la pantalla"');
  assert.equal(attr(x.tag, 'id'), 'leave-x');
  assert.match(html, /<dialog\b[^>]*id="leave-dlg"[\s\S]*¿Desconectar de la pantalla\?[\s\S]*Cancelar[\s\S]*Desconectar[\s\S]*<\/dialog>/);
  assert.equal(byId('leave'), null);
});

test('interfaz: tema morado y panel sin gestos del navegador', () => {
  assert.match(html, /<html\b[^>]*data-app="remote"/);
  const rule = (sel) => { const m = new RegExp(String.raw`(?:^|\})\s*${sel.replace(/[.[\]]/g, '\\$&')}\s*\{([^}]*)\}`, 'm').exec(css); return m ? m[1] : ''; };
  const tp = rule('.tp');
  for (const d of ['touch-action:none', 'overscroll-behavior:none', 'user-select:none']) assert.ok(tp.replace(/\s/g, '').includes(d), `.tp sin ${d}`);
  // objetivos táctiles >= 44 px (WCAG 2.5.8 con margen): toda altura mínima en px
  const mins = [...css.matchAll(/min-height:\s*(\d+)px/g)].map((m) => Number(m[1]));
  assert.ok(mins.length > 5);
  for (const v of mins) assert.ok(v >= 44, `min-height ${v}px < 44`);
  for (const sel of ['.tl', '.ar', '.zm', '.dc', '.x', '.name', '.pwr', '.tabs [role="tab"]']) assert.match(rule(sel), /min-height:\s*(4[4-9]|[5-9]\d|\d{3})px/, `${sel} sin min-height >= 44px`);
});

test('panelKey: flechas mueven la vista hacia la flecha; + y − acercan y alejan', () => {
  assert.deepEqual(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].map(panelKey), ['panLeft', 'panRight', 'panUp', 'panDown']);
  assert.deepEqual(['+', '=', '-', '−'].map(panelKey), ['zoomIn', 'zoomIn', 'zoomOut', 'zoomOut']);
  assert.equal(panelKey('a'), null);
  assert.equal(panelKey('toString'), null);
});

// ---- tarjeta de la consulta: vigencia por ref ----
import { aplicarTarjeta, terminarConsulta, TARJETA_VACIA } from '../../web/remote/remote-format.js';

const TJ = { titulo: 'Venta Jalisco', cifra: { etiqueta: 'Venta', valor: 1000, moneda: 'MXN' } };

test('aplicarTarjeta: cargando muestra "Consultando…" y lo anuncia', () => {
  const s = aplicarTarjeta(TARJETA_VACIA, { ref: 'q1', estado: 'cargando', pregunta: 'venta' }, 'q1');
  assert.equal(s.estado, 'cargando');
  assert.equal(s.anuncio, 'Consultando…');
  assert.match(s.html, /Consultando…/);
});

test('aplicarTarjeta: lista pone el HTML y anuncia solo el título', () => {
  const s = aplicarTarjeta(TARJETA_VACIA, { ref: 'q1', estado: 'lista', tarjeta: TJ }, 'q1');
  assert.equal(s.estado, 'lista');
  assert.equal(s.anuncio, 'Venta Jalisco');
  assert.match(s.html, /datos-cifra/);
});

test('aplicarTarjeta: la tarjeta de un ref viejo se ignora', () => {
  const actual = aplicarTarjeta(TARJETA_VACIA, { ref: 'q2', estado: 'cargando', pregunta: 'b' }, 'q2');
  assert.equal(aplicarTarjeta(actual, { ref: 'q1', estado: 'lista', tarjeta: TJ }, 'q2'), actual);
});

test('aplicarTarjeta: sin consulta enviada en esta carga adopta la que reenvía la pantalla', () => {
  assert.equal(aplicarTarjeta(TARJETA_VACIA, { ref: 'q9', estado: 'lista', tarjeta: TJ }, null).ref, 'q9');
});

test('aplicarTarjeta: mensajes inválidos no cambian nada', () => {
  assert.equal(aplicarTarjeta(TARJETA_VACIA, null, null), TARJETA_VACIA);
  assert.equal(aplicarTarjeta(TARJETA_VACIA, { ref: 'q1', estado: 'lista' }, 'q1'), TARJETA_VACIA);
});

test('terminarConsulta: una consulta sin tarjeta vacía "Consultando…"; una tarjeta lista se queda', () => {
  const carg = aplicarTarjeta(TARJETA_VACIA, { ref: 'q1', estado: 'cargando', pregunta: 'x' }, 'q1');
  assert.equal(terminarConsulta(carg, 'q1'), TARJETA_VACIA);
  assert.equal(terminarConsulta(carg, 'q0'), carg);
  const lista = aplicarTarjeta(carg, { ref: 'q1', estado: 'lista', tarjeta: TJ }, 'q1');
  assert.equal(terminarConsulta(lista, 'q1'), lista);
});

test('un "cargando" adoptado al reconectar (ultimoRef null) se limpia con terminarConsulta', () => {
  const s = aplicarTarjeta(TARJETA_VACIA, { ref: 'q7', estado: 'cargando', pregunta: 'x' }, null);
  assert.equal(s.estado, 'cargando');
  assert.equal(s.ref, 'q7');
  assert.equal(terminarConsulta(s, 'q7'), TARJETA_VACIA);
});

test('interfaz: fondo Simi Space con capa fija y vidrio con blur de 4 px (con prefijo -webkit-) en encabezado, pestañas, botones, panel y tarjetas', () => {
  assert.match(css, /body::before\s*\{[^}]*position:\s*fixed[^}]*var\(--remote-veil\)[^}]*var\(--remote-bg-img\)/);
  assert.doesNotMatch(css, /background-attachment/);
  const rule = (sel) => { const m = new RegExp(String.raw`(?:^|\})\s*${sel.replace(/[.[\]]/g, '\\$&')}\s*\{([^}]*)\}`, 'm').exec(css); return m ? m[1] : ''; };
  for (const sel of ['.top', '.tabs-g', '.card', '.tl', '.tp', '.ar', '.zm', '.dc', '.dlg', '.rec', '.ghost']) {
    const r = rule(sel);
    assert.match(r, /var\(--remote-glass(-strong)?\)/, `${sel} sin vidrio`);
    assert.match(r, /var\(--remote-glass-line\)/, `${sel} sin borde de vidrio`);
    assert.match(r, /[^-]backdrop-filter:\s*var\(--remote-glass-blur\)/, `${sel} sin backdrop-filter`);
    assert.match(r, /-webkit-backdrop-filter:\s*var\(--remote-glass-blur\)/, `${sel} sin -webkit-backdrop-filter`);
  }
  // vidrio líquido: sin color de fondo; la opción activa (pestaña, dashboard, reposo, grabando) es una gota azul
  for (const sel of ['#tab-mic[data-rec]', '.dc[aria-pressed="true"]', '.pwr[aria-pressed="true"]', '.rec[aria-pressed="true"]']) {
    assert.match(rule(sel), /background:var\(--remote-drop\)/, `${sel} sin gota`);
    assert.match(rule(sel), /var\(--remote-drop-edge\)/, `${sel} sin filo de gota`);
  }
  assert.doesNotMatch(css, /background:[^;]*var\(--accent-3\)|background:[^;]*var\(--accent-deep\)/, 'ningún componente lleva fondo de color');
  for (const sel of ['.top', '.tabs-g', '.card', '.tl', '.ar', '.zm', '.dc', '.rec', '.primary']) assert.match(rule(sel), /var\(--remote-glass-shine\)/, `${sel} sin filos del vidrio`);
  const rt = css.slice(css.indexOf('@media (prefers-reduced-transparency: reduce)'));
  const none = (/\n\s*([^{}\n]+)\{[^}]*backdrop-filter:\s*none/.exec(rt) || ['', ''])[1].split(',').map((x) => x.trim());
  assert.ok(rt.startsWith('@media'), 'falta @media (prefers-reduced-transparency: reduce)');
  for (const sel of ['.top', '.tabs-g', '.card', '.ghost', '.tl', '.tp', '.ar', '.zm', '.pad-off', '.dc', '.dlg', '.rec']) assert.ok(none.includes(sel), `${sel} sin backdrop-filter:none con transparencia reducida`);
  // un solo vidrio: los controles dentro de una tarjeta (.ghost) van transparentes, solo con borde
  assert.match(rule('.card .ghost'), /background:\s*transparent/);
  assert.match(rule('.pwr'), /color:\s*var\(--bad\)/, 'el botón de apagar sigue rojo');
});

test('pestañas: barra inferior fija (Buscar, Control, Dashboards, Ajustes) y micrófono aparte a la derecha', () => {
  const lista = html.slice(html.indexOf('role="tablist"'));
  const grupos = lista.split('class="tabs-g').slice(1).map((g) => [...g.matchAll(/id="(tab-[a-z]+)"/g)].map((m) => m[1]));
  assert.deepEqual(grupos.slice(0, 2), [['tab-buscar', 'tab-control', 'tab-dash', 'tab-ajustes'], ['tab-mic']]);
  assert.match(html, /class="tabs-g tabs-mic"/);
  // la pestaña elegida es una perilla de vidrio monocromo
  assert.match(css, /\.tabs \[role="tab"\]\[aria-selected="true"\] \{[^}]*var\(--remote-knob\)[^}]*var\(--remote-knob-edge\)/);
  // el micrófono se mantiene pulsado: sin gestos del navegador ni menú
  assert.match(css, /#tab-mic \{[^}]*touch-action:none/);
  assert.match(byId('tab-mic'), /aria-describedby="tab-mic-hint"/);
  // el menú va después de los paneles (orden de lectura) y queda fijo abajo
  assert.ok(html.indexOf('role="tablist"') > html.lastIndexOf('role="tabpanel"'), 'el tablist va después de los paneles');
  assert.match(css, /\.tabs \{[^}]*position:fixed[^}]*bottom:0/);
  assert.match(css, /\.tabs-g \{[^}]*border-radius:999px/);
  // el contenido deja espacio para el menú
  assert.match(css, /\.app \{[^}]*calc\(96px \+ env\(safe-area-inset-bottom\)\)/);
});

test('medidas del diseño iOS (pt = px CSS): encabezado, filas, panel, micrófono, dashboards y campo', () => {
  const r = (sel) => (new RegExp(String.raw`(?:^|\n)${sel.replace(/[.[\]()"=]/g, '\$&')} \{([^}]*)\}`).exec(css) || [])[1] || '';
  assert.match(r('.top'), /min-height:56px/);
  for (const sel of ['.x', '.pwr', '.zm']) assert.match(r(sel), /width:48px; height:48px/, sel);
  assert.match(r('.ar'), /width:52px; height:52px/);
  assert.match(r('.row4 .tl'), /min-height:80px/);
  assert.match(r('.tl'), /min-height:72px/);
  assert.match(r('.dc'), /min-height:90px/);
  assert.match(r('.rec'), /min-height:80px/);
  assert.match(r('.field'), /min-height:60px/);
  assert.match(r('.pad'), /clamp\(260px, 42dvh, 360px\)/);
});

test('pestañas: una gota viaja por la barra a la pestaña elegida (decorativa, sin bloquear toques)', () => {
  assert.match(html, /<div class="tabs-g" role="none">\s*<span class="tabs-drop" aria-hidden="true"><\/span>/);
  assert.match(css, /\.tabs-drop \{[^}]*position:absolute[^}]*pointer-events:none[^}]*var\(--remote-knob\)/);
  // con la gota, la pestaña elegida de la barra no pinta su propio fondo
  assert.match(css, /\.tabs-drop ~ \[role="tab"\]\[aria-selected="true"\] \{[^}]*background:none/);
  const js = fs.readFileSync(path.join(REMOTE, 'remote.js'), 'utf8');
  assert.match(js, /prefers-reduced-motion: reduce/, 'sin animación con movimiento reducido');
});
