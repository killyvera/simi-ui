# Capa de competencia en el globo: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mostrar en el globo de simiagente-3d las farmacias de la competencia (México y Chile) como pines con el logo de su cadena, con un botón de vista y con aparición automática y latido dentro del radio de la unidad elegida.

**Architecture:** Un script de build convierte `Z:/JSON_Comp.json` en `web/map/competencia.geojson`. Un módulo nuevo, `web/map-competencia.js`, es dueño de fuentes, imágenes, capas, foco, conjunto del radio y latido; recibe el estado de la unidad elegida por un observador nuevo en `map-proteccion.js` y el foco desde `map-unidades.js`. El botón entra en el selector de vistas existente.

**Tech Stack:** JavaScript ES modules sin bundler, Mapbox GL JS 3.9.0, Node 22 (`node:test`, `node:assert/strict`), sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-11-12-capa-competencia-design.md`. Léelo completo antes de empezar; este plan no repite sus tablas ni sus valores de pintura.

## Global Constraints

- Se trabaja solo en el worktree `C:\code\simiagente-3d-competencia`, rama `feature/capa-competencia`. No se toca `C:\code\simiagente-3d` (lo usa otra sesión). No se hace push ni merge a `main`.
- Sin dependencias npm nuevas. Los scripts de Node no importan módulos de `web/` salvo `web/map-competencia.js`, `web/map-proteccion.js` y `web/app-files.js`.
- `web/map-competencia.js` importa solo `./map-proteccion.js` y `./assets.js`. Nada de `matchMedia`, `document`, `window` ni Mapbox al nivel superior del módulo.
- Las capas de competencia nunca entran en `unidadesPointerLayers()`, `POINT_IDS` ni `CLUSTER_IDS`, y el módulo no registra manejadores de clic ni de cursor.
- Ids fijos: fuentes `competencia` y `competencia-radio`; capas `competencia-pins`, `competencia-halo`, `competencia-radio-pins`; imágenes `comp-<slug>`.
- Slugs: `guadalajara`, `ahorro`, `benavides`, `femsa`, `sanpablo`, `cruzverde`, `salcobrand`, `ahumada`, `f`.
- Color de competencia: `#ff5d73`.
- Comentarios y mensajes de commit en español, con el estilo del repo. Cada commit termina con `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.
- Para probar en navegador: `PORT=8140 MAPBOX_TOKEN=<token pk. de C:\code\simiagente-3d\tools\geojson.io\.env> node web/serve.js` desde el worktree. El token no se escribe en ningún archivo del repo.
- Los números de línea de este plan son de 93c6ada; busca por el texto citado si cambiaron.

## Review Focus

1. **Datos que llegan después que las capas o la selección.** Si `competencia.geojson` resuelve cuando ya hay una unidad elegida y crecida, sus farmacias del radio deben aparecer (sin latido), no quedarse ocultas. Prueba en la Tarea 5 (paso 1, caso "datos tardíos").
2. **Clic repetido en el mismo pin de unidad.** El radio se reinicia; las farmacias deben ocultarse y volver al crecer, sin dos latidos a la vez. Prueba en la Tarea 5 (caso "misma cve, grown falso").
3. **Fila de origen con cadena en minúsculas o con espacios.** `" guadalajara "` debe salir con `cad: 'guadalajara'`, no descartarse. Prueba en la Tarea 1 (paso 1).
4. **Farmacia dentro del municipio elegido pero asignada a otro estado.** Debe verse. Prueba en la Tarea 2 (`focusFilter` con `mun`).
5. **Unidad elegida con Unidades apagada o fuera del foco.** El observador debe emitir `null` y no quedar pines colgados. Prueba en la Tarea 3 (caso "no viva").

---

### Task 1: Datos y logos (`build-competencia-geojson.mjs`)

**Files:**
- Create: `scripts/build-competencia-geojson.mjs`
- Create: `scripts/tests/build-competencia.test.mjs`
- Create (generados): `web/map/competencia.geojson`, `web/map/icons/comp-<slug>.png` (9)

**Interfaces:**
- Produces: `web/map/competencia.geojson`, `FeatureCollection` de `Point` con `properties: { pais: 'MX'|'CL', cad: <slug>, ent: string }`.
- Produces (exportadas por el script para pruebas, sin efectos al importar): `normEnt(s): string`, `slugOf(cadena): string|null`, `repair(row): { lon, lat, repaired: boolean }`, `inBox(pais, lon, lat): boolean`, `entOf(entidades, pais, lon, lat): { ent: string, near: boolean }`, `build(rows, entidadesGeo): { features, stats }`. El script solo lee y escribe archivos cuando se ejecuta directamente (`import.meta.url` igual al archivo invocado).

- [ ] **Step 1: Escribir la prueba que falla** en `scripts/tests/build-competencia.test.mjs` (`node:test`). Carga `web/map/entidades.geojson` real.

```js
test('slugOf normaliza y desconoce', () => {
  assert.equal(slugOf(' guadalajara '), 'guadalajara');
  assert.equal(slugOf('SAN  PABLO'), 'sanpablo');
  assert.equal(slugOf('F'), 'f');
  assert.equal(slugOf('OTRA'), null);
});
test('repair corrige Isla de Pascua y no toca lo demás', () => {
  assert.deepEqual(repair({ CompPais: 'CHILE', CompLatitud: -27.15, CompLongitud: -10.94 }), { lon: -109.4, lat: -27.15, repaired: true });
  assert.equal(repair({ CompPais: 'MEXICO', CompLatitud: 19.4, CompLongitud: -99.1 }).repaired, false);
});
test('inBox', () => {
  assert.equal(inBox('MX', -99.1, 19.4), true);
  assert.equal(inBox('CL', -10.94, -27.15), false);
  assert.equal(inBox('CL', -109.4, -27.15), true);
});
test('build: descarta duplicados, cadenas desconocidas y fuera de caja; asigna ent', () => {
  const rows = [
    { CompPais: 'MEXICO', CompLatitud: 19.4326, CompLongitud: -99.1332, CompCadena: 'AHORRO' },
    { CompPais: 'MEXICO', CompLatitud: 19.4326, CompLongitud: -99.1332, CompCadena: 'AHORRO' },   // duplicado
    { CompPais: 'MEXICO', CompLatitud: 19.4326, CompLongitud: -99.1332, CompCadena: 'OTRA' },     // desconocida
    { CompPais: 'MEXICO', CompLatitud: 0, CompLongitud: 0, CompCadena: 'AHORRO' },                // sin coordenada
    { CompPais: 'CHILE', CompLatitud: -33.45, CompLongitud: -70.66, CompCadena: 'cruzverde' },
  ];
  const { features, stats } = build(rows, entidades);
  assert.equal(features.length, 2);
  assert.deepEqual(features[0].properties, { pais: 'MX', cad: 'ahorro', ent: 'CIUDAD DE MEXICO' });
  assert.equal(features[1].properties.pais, 'CL');
  assert.ok(features[1].properties.ent.length > 0);
  assert.deepEqual(features[0].geometry.coordinates, [-99.1332, 19.4326]);
  assert.equal(stats.duplicadas, 1); assert.equal(stats.desconocidas, 1); assert.equal(stats.sinCoordenada, 1);
});
test('normEnt equivale a la segunda mitad de eid en todas las entidades', () => {
  for (const f of entidades.features) assert.equal(f.properties.eid.split('|')[1], normEnt(f.properties.nombre));
});
```

Antes de fijar `'CIUDAD DE MEXICO'`, lee el `eid` real de esa entidad en `web/map/entidades.geojson` y usa su segunda mitad.

- [ ] **Step 2: Ejecutar y ver que falla.** `node --test scripts/tests/build-competencia.test.mjs` → falla porque el módulo no existe.

- [ ] **Step 3: Implementar el script** según la sección "Datos" del spec. Decisiones que el spec no cierra:
  - `stats` tiene las claves `total`, `porPaisCadena` (objeto `'MX|ahorro': n`), `reparadas`, `sinCoordenada`, `duplicadas`, `desconocidas`, `fueraDeCaja`, `porCercania`, `sinEstado`.
  - `entOf` recorre anillos exteriores de `Polygon` y `MultiPolygon`; la distancia al borde es la mínima distancia punto-segmento en grados sobre esos anillos.
  - La línea de resumen sigue el formato de `build-unidades-geojson.mjs` (`console.log('competencia', n, '→', out, 'bytes', size)` más una línea con `stats`).
  - `--logos` copia según la tabla del spec con `fs.copyFileSync`; la carpeta de origen es la del JSON de entrada.

- [ ] **Step 4: Ejecutar las pruebas.** `node --test scripts/tests/build-competencia.test.mjs` → pasan.

- [ ] **Step 5: Generar datos y logos.** `node scripts/build-competencia-geojson.mjs --logos`. Esperado: unas 10,746 features (MX 5,974; CL 4,772), `reparadas: 3`, y 9 archivos `web/map/icons/comp-*.png`. Si las cifras se apartan más de unas decenas, detente y revisa antes de seguir.

- [ ] **Step 6: Commit.** `git add scripts/build-competencia-geojson.mjs scripts/tests/build-competencia.test.mjs web/map/competencia.geojson web/map/icons/comp-*.png` · mensaje: `Competencia: build de datos desde Digital Room y logos de cadena`.

---

### Task 2: Funciones puras de `map-competencia.js`

**Files:**
- Create: `web/map-competencia.js`
- Create: `scripts/check-competencia.mjs`

**Interfaces:**
- Consumes: `web/map/competencia.geojson` (Tarea 1).
- Produces:
  - `focusFilter(features, { ent, mun, grupo }): Feature[]` (regla en el spec, "Regla de `focusFilter`").
  - `inRadius(features, [lon, lat], metres): Feature[]` (caja en grados y haversine con radio terrestre 6,371,008.8 m; `metres <= 0` devuelve `[]`).
  - `beatAt(ms): { radius: number, opacity: number } | null`. Forma del latido: `null` fuera de `[0, 1800)`. Dos golpes: el primero de 0 a 700 ms con opacidad pico 0.9, el segundo de 800 a 1,800 ms con opacidad pico 0.5; en cada uno `radius = 6 + 20 * easeOutCubic(k)` y `opacity = pico * (1 - k)`, con `k` el avance del golpe. Entre 700 y 800 ms: `{ radius: 6, opacity: 0 }`.
  - Constantes exportadas `BEAT_MS = 1800`, `SLUGS` (los 9, en el orden de Global Constraints).

- [ ] **Step 1: Escribir `scripts/check-competencia.mjs`** con `node:assert/strict`, como los demás `scripts/check-*.mjs`, terminando con `console.log('check-competencia OK')`. Casos:
  - `inRadius`: a latitud 19 y a latitud -33, un punto desplazado 499 m al norte entra con radio 500 y uno a 501 m no; lo mismo desplazando al este; radio 0 devuelve `[]`.
  - `focusFilter`: sin filtro devuelve todo; `{ ent: 'A' }` devuelve solo `ent === 'A'`; `{ ent: 'A', mun: pred }` devuelve lo que cumple `pred` aunque su `ent` sea `'B'`; `{ grupo: true }` devuelve `[]`; lista vacía devuelve `[]`.
  - `beatAt`: `beatAt(-1) === null`, `beatAt(1800) === null`, `beatAt(0)` es `{ radius: 6, opacity: 0.9 }`, `beatAt(750).opacity === 0`, `beatAt(800).opacity === 0.5`, y el radio nunca pasa de 26.
  - Sobre `web/map/competencia.geojson` y `web/map/entidades.geojson`: las comprobaciones de datos listadas en la sección "Pruebas → Node" del spec.

- [ ] **Step 2: Ejecutar y ver que falla.** `node scripts/check-competencia.mjs` → falla al importar.

- [ ] **Step 3: Implementar** las tres funciones y las constantes en `web/map-competencia.js`. Todavía sin imports ni estado.

- [ ] **Step 4: Ejecutar.** `node scripts/check-competencia.mjs` → `check-competencia OK`.

- [ ] **Step 5: Commit.** Mensaje: `Competencia: filtro de foco, distancia al radio y forma del latido`.

---

### Task 3: Observador en `map-proteccion.js`

**Files:**
- Modify: `web/map-proteccion.js` (`refresh`, `pulse`, `growProteccion`, y la función nueva)
- Create: `scripts/tests/proteccion-observer.test.mjs`

**Interfaces:**
- Produces: `onProteccion(cb: (tipo: 'sel'|'grown'|'pulse', datos) => void): void`. Un solo módulo se suscribe; se guardan los callbacks en un arreglo.
  - `'sel'`: `datos` es `{ cve: string, c: [lon, lat], metres: number, grown: boolean }` o `null`. Se emite al final de `refresh` solo cuando `force` es verdadero y las capas existen. Es `null` salvo que `live` sea verdadero, haya `selectedCve` y esa `cve` esté en `current` (que solo tiene unidades con `metres > 0`). `grown` es `scale >= 1`.
  - `'grown'`: sin datos. En `growProteccion`, cuando `k` llega a 1 y en la rama de movimiento reducido después de `setScale(map, 1)`.
  - `'pulse'`: sin datos. En `pulse`, después de sus dos guardas y antes de arrancar la animación.

- [ ] **Step 1: Escribir la prueba que falla** (`node:test`). El módulo usa `matchMedia`, `performance` y `requestAnimationFrame` dentro de funciones: la prueba define `globalThis.matchMedia = () => ({ matches: true })` (movimiento reducido, para que `growProteccion` sea síncrono) antes de llamar. Mapa falso:

```js
const fakeMap = () => {
  const layers = new Set(), vis = {};
  return {
    getSource: (id) => (layers.has('src:' + id) ? { setData() {} } : undefined),
    addSource: (id) => layers.add('src:' + id),
    addLayer: (l) => { layers.add(l.id); vis[l.id] = l.layout?.visibility || 'visible'; },
    getLayer: (id) => (layers.has(id) ? {} : undefined),
    getZoom: () => 16, on() {},
    setFilter() {}, setPaintProperty() {},
    setLayoutProperty: (id, k, v) => { vis[id] = v; },
    getLayoutProperty: (id) => vis[id],
  };
};
const unit = (cve, prot) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [-99.1, 19.4] }, properties: { cve, prot } });
```

Casos (cada uno registra los eventos en un arreglo `ev`):
  - Tras `addProteccionLayers`, `setProteccionFocus(map, [unit('A', 500)])`, `setProteccionLive(map, true)` y `setProteccionSelected(map, 'A')`: el último `'sel'` es `{ cve: 'A', c: [-99.1, 19.4], metres: 500, grown: false }`.
  - `growProteccion(map)`: emite `'grown'`.
  - `setProteccionSelected(map, '')`: último `'sel'` es `null`.
  - **No viva:** con `'A'` elegida, `setProteccionLive(map, false)`: último `'sel'` es `null`.
  - **Fuera del foco:** con `'A'` elegida y viva, `setProteccionFocus(map, [unit('B', 500)])`: último `'sel'` es `null`.
  - **Sin radio:** `setProteccionFocus(map, [unit('C', 0)])` y `setProteccionSelected(map, 'C')`: último `'sel'` es `null`.

Añade `clearInterval(map.__proteccionPulse)` al final del archivo de prueba para que Node termine.

- [ ] **Step 2: Ejecutar y ver que falla.** `node --test scripts/tests/proteccion-observer.test.mjs` → `onProteccion` no existe.

- [ ] **Step 3: Implementar** `onProteccion` y las tres emisiones. No cambies ningún comportamiento existente del radio.

- [ ] **Step 4: Ejecutar.** `node --test scripts/tests/` → todo pasa (incluida la prueba de `app-files`).

- [ ] **Step 5: Commit.** Mensaje: `Protección: observador de unidad elegida, radio crecido y pulso`.

---

### Task 4: Capas, pines y botón de vista

**Files:**
- Modify: `web/map-competencia.js`
- Modify: `web/map-unidades.js` (`applyUnidadesFocus` ~L387, `hideUnidades` ~L497, `revealUnidades` ~L506, `loadUnidadesLayer` ~L617, y el import)
- Modify: `web/map-entidades.js` (`VIEWS` ~L48, ancla ~L868)
- Modify: `web/map-municipios.js` (ancla ~L198)
- Modify: `web/stage.js` (`views` ~L232, `setView` ~L245, import)
- Modify: `web/app-files.js`, `web/sw.js`, `scripts/tests/app-files.test.mjs`
- Modify si hace falta: `web/ui.css`

**Interfaces:**
- Consumes: `focusFilter`, `SLUGS` (Tarea 2); `getJson` de `./assets.js`.
- Produces:
  - `prefetchCompetencia(): Promise<{ byCountry: Record<string, Feature[]>, pins: Record<slug, { image: ImageData, pixelRatio: 2 }> }>`.
  - `addCompetenciaLayers(map): void` (síncrona, idempotente).
  - `setCompetenciaFocus(map, { iso, ent, mun, grupo }): void`.
  - `setCompetenciaLive(map, on): void`.
  - `setCompetenciaView(map, on): void`.
  - Para pruebas: `pinSize(logoW, logoH): { w, h, logoW, logoH }` en píxeles lógicos, con las reglas de "Imagen del pin" del spec (alto 38, punta 8, logo escalado por `min(60 / w, 22 / h, 1.5)`, ancho = logo escalado + 10 con mínimo 30).
  - `F.compIcons` en `web/app-files.js`: las 9 rutas `/map/icons/comp-<slug>.png` en el orden de `SLUGS`.

- [ ] **Step 1: Pruebas que fallan.**
  - En `scripts/check-competencia.mjs`: `pinSize(80, 18)` da `logoW: 60, logoH: 13.5, w: 70, h: 38`; `pinSize(17, 17)` da `logoW: 22, logoH: 22, w: 32, h: 38` (escala 22/17); `pinSize(22, 30)` da `logoH: 22`, `logoW` 16.13 con tolerancia de 0.01 y `w: 30` (mínimo).
  - En `scripts/tests/app-files.test.mjs`: añade `...F.compIcons` a las listas de "todo lo listado existe" y "sin repetidos", y una prueba nueva: `F.compIcons` es igual a `SLUGS.map((s) => '/map/icons/comp-' + s + '.png')` importando `SLUGS` de `web/map-competencia.js`.

- [ ] **Step 2: Ejecutar y ver que fallan.** `node scripts/check-competencia.mjs` y `node --test scripts/tests/`.

- [ ] **Step 3: `web/app-files.js` y `web/sw.js`.** Según la sección "Lista de archivos de la app y service worker" del spec. `weight` es el tamaño real de `web/map/competencia.geojson` en bytes. En `sw.js`, `VERSION` sube en uno respecto al valor actual del archivo y `PRECACHE_DATA` suma `...F.compIcons`.

- [ ] **Step 4: Implementar en `map-competencia.js`** el estado del módulo y las cinco funciones. Decisiones:
  - Estado privado: `view = false`, `live = false`, `focus = { iso: 'MX', ent: '', mun: null, grupo: false }`, `data = null` (lo que resuelve `prefetchCompetencia`), `compMap = null`.
  - `prefetchCompetencia` carga cada logo con `new Image()` y `decode()`, dibuja el pin en un canvas del doble de `pinSize` y guarda `getImageData`; si un logo falla, dibuja la inicial de la cadena en mayúscula (`sanpablo` → `S`, `f` → `F`).
  - Un `apply()` interno hace: `competencia-pins` visible si `view && live`; fuente `competencia` con `view && data ? focusFilter(data.byCountry[focus.iso] || [], focus) : []`. Lo llaman los tres setters y `addCompetenciaLayers` (al crear capas y otra vez al llegar los datos, solo si `map.getSource('competencia')` sigue existiendo).
  - Pintura y `layout` de las tres capas: sección "Markers → Capas" del spec, literal.
  - Un fallo de `prefetchCompetencia` se registra con `console.warn('[simi] competencia', e)`.

- [ ] **Step 5: Enganches.**
  - `map-unidades.js`: las cuatro llamadas de la sección "Dependencias" del spec, en esos sitios exactos.
  - `map-entidades.js` y `map-municipios.js`: el ancla nueva (bloque de código del spec, "Orden de capas").
  - `map-entidades.js`: entrada de `VIEWS` del spec. No se añade a `EXCLUSIVE`.
  - `stage.js`: `views` gana `competencia: false`; `setView` gana `else if (kind === 'competencia') setCompetenciaView(map, on);` antes del `else` final; actualiza los dos comentarios que dicen "tres vistas".

- [ ] **Step 6: Ejecutar pruebas de Node.** `node scripts/check-competencia.mjs` y `node --test scripts/tests/` → pasan.

- [ ] **Step 7: Verificar en navegador** (servidor de Global Constraints, sección Mapa). Pasos 1, 2, 3, 6, 8 y 9 de "Pruebas → Navegador" del spec. Además, en consola: `map.getStyle().layers.map((l) => l.id)` muestra el orden protección, `ent-*`, `mun-*` (tras elegir un estado), `competencia-*`, `unidades-*`. Si a 360 x 640 la columna pisa el selector de país o la leyenda, o la etiqueta no cabe, aplica el ajuste de `web/ui.css` descrito en el spec.

- [ ] **Step 8: Commit.** Mensaje: `Competencia: pines con logo y botón en el selector de vistas`.

---

### Task 5: Competencia dentro del radio y latido

**Files:**
- Modify: `web/map-competencia.js`
- Create: `scripts/tests/competencia-radio.test.mjs`

**Interfaces:**
- Consumes: `onProteccion` (Tarea 3); `inRadius`, `beatAt`, `BEAT_MS` (Tarea 2); estado y `apply()` de la Tarea 4.
- Produces (pura, para pruebas): `radioStep(state, event): { state, show: boolean, beat: boolean, recompute: boolean }`.
  - `state`: `{ cve: string, grown: boolean, shown: boolean }`; inicial `{ cve: '', grown: false, shown: false }`.
  - `event`: `{ type: 'sel', sel: {cve, grown}|null }`, `{ type: 'grown' }`, `{ type: 'pulse' }`, `{ type: 'data' }` (llegaron los datos) o `{ type: 'reset' }` (capas recreadas).
  - `show` es si las dos capas del radio deben quedar visibles; `beat` si se lanza un latido; `recompute` si hay que recalcular `inRadius`.

- [ ] **Step 1: Escribir la prueba que falla** (`node:test`), una aserción por fila, encadenando el estado devuelto:

| Estado previo | Evento | `show` | `beat` | `recompute` | Estado nuevo |
|---|---|---|---|---|---|
| inicial | `sel {A, grown:false}` | false | false | true | `{A, false, false}` |
| `{A, false, false}` | `grown` | true | true | false | `{A, true, true}` |
| `{A, true, true}` | `pulse` | true | true | false | igual |
| `{A, true, true}` | `sel {A, grown:false}` (misma cve) | false | false | false | `{A, false, false}` |
| `{A, true, true}` | `sel {A, grown:true}` | true | false | false | igual |
| `{A, true, false}` | `sel {A, grown:true}` | true | false | false | `{A, true, true}` |
| `{A, true, true}` | `sel {B, grown:false}` | false | false | true | `{B, false, false}` |
| inicial | `sel {A, grown:true}` | true | false | true | `{A, true, true}` |
| `{A, true, true}` | `sel null` | false | false | false | inicial |
| inicial | `grown` | false | false | false | inicial |
| inicial | `pulse` | false | false | false | inicial |
| `{A, true, false}` | `data` (datos tardíos) | true | false | true | `{A, true, true}` |
| `{A, false, false}` | `data` | false | false | true | igual |
| `{A, true, true}` | `reset` | false | false | false | inicial |

- [ ] **Step 2: Ejecutar y ver que falla.** `node --test scripts/tests/competencia-radio.test.mjs`.

- [ ] **Step 3: Implementar `radioStep`** y conectarlo:
  - `onProteccion` se suscribe una sola vez, al nivel de una función de inicialización llamada desde `addCompetenciaLayers` (no al importar el módulo).
  - Un `dispatch(event)` interno llama a `radioStep`, guarda el estado y aplica el resultado: con `recompute`, `inRadius(data.byCountry[focus.iso] || [], sel.c, sel.metres)` y `setData` en `competencia-radio` (si no hay datos, conjunto vacío); `show` es falso además cuando el conjunto está vacío; visibilidad de `competencia-halo` y `competencia-radio-pins`; con `beat`, lanza el latido.
  - `addCompetenciaLayers` despacha `reset` al crear las capas y `data` cuando resuelve `prefetchCompetencia`.
  - Latido: bucle `requestAnimationFrame` que pinta `beatAt(now - t0)` en `competencia-halo` y termina cuando devuelve `null`, dejando la opacidad en 0. Reglas del spec ("Latido"): token que se incrementa en cada latido nuevo y cuando `show` pasa a falso; un `beat` a menos de `BEAT_MS` del anterior se ignora; con `prefers-reduced-motion` no hay latido y `competencia-halo` no se muestra.
  - El último `sel` no nulo (`c`, `metres`) se guarda en el módulo para el recálculo del evento `data`.

- [ ] **Step 4: Ejecutar pruebas de Node.** `node --test scripts/tests/` y `node scripts/check-competencia.mjs` → pasan.

- [ ] **Step 5: Verificar en navegador.** Pasos 4, 5 y 7 de "Pruebas → Navegador" del spec, y el paso 6 otra vez. Para el paso 7, emula movimiento reducido desde las herramientas del navegador. Comprueba en consola que, tras salir de la unidad, `map.getSource('competencia-radio')._data.features.length` es 0.

- [ ] **Step 6: Commit.** Mensaje: `Competencia: farmacias dentro del radio de la unidad, con latido`.

---

### Task 6: Verificación final

**Files:** ninguno nuevo.

- [ ] **Step 1: Suite completa.** `node --test scripts/tests/`, `node scripts/check-competencia.mjs`. Todo pasa.
- [ ] **Step 2: Los nueve pasos de "Pruebas → Navegador" del spec**, de corrido, con la consola abierta: sin errores ni avisos de imagen faltante.
- [ ] **Step 3: Clic transparente.** `grep -n "competencia" web/map-unidades.js web/map-entidades.js web/map-municipios.js web/stage.js`: ninguna coincidencia dentro de una lista de capas de `queryRenderedFeatures`, ni en `unidadesPointerLayers`.
- [ ] **Step 4: Reportar** al usuario qué pasó y qué no, con capturas del botón encendido en México, de una unidad con sus farmacias del radio y de la vista a 360 x 640. No se hace push ni merge: el usuario decide.
