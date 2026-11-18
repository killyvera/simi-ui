# Modo claro / oscuro — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agregar un modo Claro / Oscuro / Automático, independiente del tema (Burbujas, Espacio), que llegue a todos los componentes de `home.html` y deje los colores de interfaz en tokens.

**Architecture:** `<html>` lleva `data-theme` (tema) y `data-mode` (modo resuelto). `web/tokens.css` define los valores por tema × modo; los CSS de componentes y el JS (vía `web/theme-tokens.js`) solo usan tokens y se repintan con el evento `modechange`. Un verificador (`scripts/check-colors.mjs`) impide volver a escribir colores fijos.

**Tech Stack:** JS vanilla en módulos ES, CSS custom properties, Mapbox GL v3, Leaflet, three.js; tests con `node --test` (sin dependencias).

**Spec:** `docs/superpowers/specs/2026-11-18-modo-claro-oscuro-design.md`

## Global Constraints

- Predeterminado: modo `dark`; clave de `localStorage`: `simi-mode`; valores guardados: `light | dark | auto`.
- Atributos en `<html>`: `data-theme` = `bubbles | space`; `data-mode-pref` = `light | dark | auto`; `data-mode` = `light | dark`. El CSS solo mira `data-mode`.
- Oscuro debe verse **igual a la vista** que hoy (antes/después por pantalla; teselas de mapa no cuentan).
- Colorimetría de datos (`--data-*`: bandas de cumplimiento, crecimiento, cadenas, sentimiento) idéntica en ambos modos; en claro solo se agrega borde/halo.
- Contraste en claro: texto normal ≥ 4.5:1, texto grande e iconos ≥ 3:1.
- Sin parpadeo: el script del `<head>` de `home.html` aplica `data-mode` antes de pintar.
- Fuera de alcance: `index.html`, `editor.html`, `animador.html`, `demo-avatar.html`, modelo/texturas del avatar, SVG de pines en `/map/icons`.
- Cada archivo nuevo de `web/` se agrega a `web/app-files.js` (el test `app-files.test.mjs` lo exige y el service worker lo precarga).
- Comentarios y textos de UI en español, como el resto del repo.

## Review Focus

1. **Automático con el sistema cambiando en vivo** (el usuario pasa el SO a oscuro con la app abierta): la app sigue al instante sin recargar — test en Task 1 (`auto sigue al cambio de prefers-color-scheme`).
2. **`localStorage` bloqueado** (ventana privada, almacenamiento lleno): la app arranca en oscuro y el selector funciona en la sesión sin lanzar errores — test en Task 1 (`sin almacenamiento cae a dark y no lanza`).
3. **Cambiar de modo con el mapa abierto antes de que su estilo termine de cargar** (o en pleno vuelo): no debe lanzar "Style is not done loading"; el repintado espera a `style.load` — test en Task 7 (`repinta solo con estilo cargado`).
4. **Cambiar de tema estando en claro** (Burbujas claro → Espacio claro): el modo se conserva y no aparece ningún bloque oscuro — test en Task 2 (`cada tema define todos los tokens en ambos modos`) y verificación visual en Task 9.
5. **Valor guardado inválido** (`simi-mode` = `"sepia"` de una versión futura o corrupta): se trata como `dark` — test en Task 1 (`preferencia inválida cae a dark`).

---

### Task 1: Núcleo del modo (estado, persistencia, `<head>`)

**Files:**
- Modify: `web/themes.js`
- Modify: `web/home.html:8-9` (metas) y `:35` (script del `<head>`)
- Test: `scripts/tests/theme-mode.test.mjs`

**Interfaces:**
- Produces (en `web/themes.js`):
  - `export const MODES = [{ id: 'light', name: 'Claro', desc, icon: 'ti ti-sun' }, { id: 'dark', name: 'Oscuro', desc, icon: 'ti ti-moon' }, { id: 'auto', name: 'Automático', desc, icon: 'ti ti-device-desktop' }]`
  - `export const DEFAULT_MODE = 'dark'`
  - `export function resolveMode(pref: string, prefersDark: boolean): 'light'|'dark'` (pura)
  - `export function getModePref(): 'light'|'dark'|'auto'`
  - `export function getMode(): 'light'|'dark'`
  - `export function setMode(pref: string): void` — guarda, aplica atributos, `color-scheme`, `theme-color`, despacha `modechange` (`detail: { pref, mode }`), con `startViewTransition` como `setTheme`.
  - `export function initMode(): void` — lee `simi-mode`, aplica, y registra el listener de `matchMedia('(prefers-color-scheme: dark)')` que re-resuelve cuando la preferencia es `auto`.
  - `<meta name="theme-color">`: `#0b1f4d` en oscuro (como hoy), `#eaf3ff` en claro.

- [ ] **Step 1: Escribir los tests** en `scripts/tests/theme-mode.test.mjs` con un `document`, `localStorage` y `matchMedia` falsos en `globalThis` (patrón de `proteccion-observer.test.mjs`):
  - `resolveMode resuelve auto con el sistema`: `resolveMode('auto', true) === 'dark'`, `resolveMode('auto', false) === 'light'`, `resolveMode('light', true) === 'light'`.
  - `preferencia inválida cae a dark`: con `simi-mode = 'sepia'`, tras `initMode()` → `documentElement.dataset.mode === 'dark'` y `dataset.modePref === 'dark'`.
  - `setMode guarda y avisa`: `setMode('light')` → `localStorage['simi-mode'] === 'light'`, `dataset.mode === 'light'`, se recibió un `modechange` con `detail.mode === 'light'`.
  - `auto sigue al cambio de prefers-color-scheme`: `setMode('auto')` con sistema claro → `'light'`; disparar el listener del `matchMedia` con `matches: true` → `dataset.mode === 'dark'` y otro `modechange`.
  - `sin almacenamiento cae a dark y no lanza`: `localStorage.getItem/setItem` lanzan → `initMode()` y `setMode('light')` no lanzan; `dataset.mode` queda en `'light'` tras el `setMode`.
- [ ] **Step 2: Correr** `node --test scripts/tests/theme-mode.test.mjs` → FAIL (`resolveMode` no exportado).
- [ ] **Step 3: Implementar** lo de Interfaces en `web/themes.js` (sin `startViewTransition` cuando no existe, como hoy).
- [ ] **Step 4: Actualizar `home.html`**: el script del `<head>` también resuelve `simi-mode` (inválido → `dark`; `auto` con `matchMedia`) y pone `data-mode-pref` y `data-mode`; `<meta name="color-scheme" content="dark light">`. Llamar `initMode()` donde hoy se llama `initTheme()`.
- [ ] **Step 5: Correr** `node --test scripts/tests/` → PASS (42 previos + nuevos).
- [ ] **Step 6: Commit** `Tema: modo claro/oscuro/automático en <html> (estado y persistencia)`.

### Task 2: Tokens y utilidad JS

**Files:**
- Create: `web/tokens.css`, `web/theme-tokens.js`
- Modify: `web/home.html` (cargar `tokens.css` **antes** de `ui.css`), `web/app-files.js` (styles + modules), `web/ui.css:2-3` (los tokens viejos pasan a alias)
- Test: `scripts/tests/tokens.test.mjs`

**Interfaces:**
- Produces:
  - `web/tokens.css`: 4 bloques `html[data-theme="<t>"][data-mode="<m>"]` (t ∈ bubbles, space; m ∈ dark, light) con **el mismo conjunto** de tokens semánticos; un bloque `:root` con `--data-*` (sin variante por modo). Nombres mínimos obligatorios (se pueden agregar más): `--bg`, `--bg-sky-1..--bg-sky-4`, `--surface`, `--surface-2`, `--surface-raised`, `--glass-blur`, `--ink`, `--ink-muted`, `--ink-faint`, `--ink-on-accent`, `--line`, `--line-strong`, `--edge-neon`, `--accent`, `--accent-2`, `--accent-3`, `--ok`, `--bad`, `--warn`, `--glow`, `--shadow-1`, `--shadow-2`, `--halo`, `--map-bg`, `--map-land`, `--map-water`, `--map-label`, `--map-label-halo`, `--map-fog`, `--map-fog-high`, `--map-space`, `--map-stars` (número 0–1), `--tile-filter` (filtro CSS para Leaflet).
  - Alias en `ui.css`: `--bg1`, `--bg2`, `--panel`, `--muted`, `--accent2`, `--accent3`, `--glow` apuntan a los nuevos (`--muted: var(--ink-muted)`, etc.) hasta Task 9.
  - `web/theme-tokens.js`: `export function token(name: string): string` (valor trimmed de `getComputedStyle(document.documentElement)`); `export function tokenNumber(name: string): number`; `export function onModeChange(fn: () => void): () => void` (escucha `modechange` y `themechange`, devuelve la función para quitar el listener).
- Valores oscuros: los que hoy usa cada tema (Burbujas = `ui.css`/`glass.css`; Espacio = `themes.css`). Valores claros: Burbujas claro con cielo celeste y blanco, Espacio claro gris perla con acentos naranja; `--map-stars: 0` y `--tile-filter: none` en claro; en oscuro `--tile-filter` es el filtro actual de `ui.css:302`.

- [ ] **Step 1: Escribir los tests** en `scripts/tests/tokens.test.mjs` (leyendo `web/tokens.css` como texto y parseando bloques):
  - `cada tema define todos los tokens en ambos modos`: el conjunto de nombres de los 4 bloques es idéntico y contiene la lista mínima de arriba.
  - `contraste de texto en claro`: en los bloques `light`, contraste(`--ink`, `--surface`) ≥ 4.5, contraste(`--ink-muted`, `--surface`) ≥ 4.5, contraste(`--accent`, `--surface`) ≥ 3 (componer `rgba` sobre `--bg` antes de medir).
  - `contraste de texto en oscuro`: mismos pares en `dark` (protege contra regresiones).
  - `los datos no cambian por modo`: ningún `--data-*` aparece dentro de un bloque con `data-mode`.
- [ ] **Step 2: Correr** `node --test scripts/tests/tokens.test.mjs` → FAIL (falta el archivo).
- [ ] **Step 3: Crear `web/tokens.css`, `web/theme-tokens.js`, alias en `ui.css`, carga en `home.html`, entradas en `app-files.js`.**
- [ ] **Step 4: Correr** `node --test scripts/tests/` → PASS.
- [ ] **Step 5: Verificar en el navegador** (`http://localhost:8080`, servidor de `web/serve.js`): en oscuro la home se ve igual que antes (los alias no cambian nada).
- [ ] **Step 6: Commit** `Tema: tokens por tema y modo, y lectura de tokens desde JS`.

### Task 3: Verificador de colores fijos

**Files:**
- Create: `scripts/check-colors.mjs`
- Test: `scripts/tests/check-colors.test.mjs`

**Interfaces:**
- Produces: `export function findColors(src: string, kind: 'css'|'js'): { line: number, text: string }[]` (detecta `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb(`, `rgba(`, `hsl(`); `export const MIGRATED: string[]` (rutas relativas a `web/`, crece en cada task de migración); `export const ALLOW: { file: string, reason: string }[]`; CLI `node scripts/check-colors.mjs` imprime `archivo:línea` por hallazgo en `MIGRATED` y sale con código 1 si hay alguno.
- `ALLOW` inicial: `tokens.css` (paletas), `sentiment-data.js` y `map-competencia.js` (datos), SVG embebidos en `data:` URLs, y las páginas del rig.
- En JS, ignorar comentarios (`//`, `/* */`); en CSS ignorar comentarios.

- [ ] **Step 1: Tests**: `detecta hex y rgba en css` (`'.a{color:#fff;background:rgba(0,0,0,.5)}'` → 2 hallazgos); `ignora comentarios` (`'/* #fff */ .a{}'` → 0); `ignora var()` (`'color:var(--ink)'` → 0); `detecta en js` (`"const c = '#4cc9ff';"` → 1); `MIGRATED vacío pasa` (CLI con `MIGRATED = []` sale 0).
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar.** **Step 4: Correr** `node --test scripts/tests/` → PASS.
- [ ] **Step 5: Commit** `Tema: verificador de colores fijos fuera de tokens`.

### Task 4: Selector "Modo" en Configuración

**Files:**
- Modify: `web/settings.js` (sección nueva después de `theme`), `web/themes.css:139-141` (muestras `.sw` por modo)

**Interfaces:**
- Consumes: `MODES`, `getModePref`, `getMode`, `setMode` (Task 1).
- Sección `{ id: 'mode', title: 'Modo', icon: 'ti ti-sun-moon' }` con el mismo patrón `.opts`/`.opt`/radio que Tema; la opción Automático muestra en su `small`: `Sigue al dispositivo: ahora Claro` / `… Oscuro` (se actualiza con `modechange`). Las muestras de Tema usan tokens del modo actual (`.opt[data-t="bubbles"] .sw` con `--bg-sky-*` del tema, vía una clase o `data-theme` en la muestra).

- [ ] **Step 1: Implementar** la sección y las muestras.
- [ ] **Step 2: Verificar en el navegador**: Configuración muestra Tema y Modo; elegir Claro/Oscuro/Automático marca la opción (`aria-checked`) y cambia `data-mode` en vivo con fundido; recargar conserva la elección sin parpadeo.
- [ ] **Step 3: Commit** `Configuración: selector de modo claro, oscuro o automático`.

### Task 5: Migrar el armazón (fondo, vidrio, ventanas, barras, menú)

**Files:**
- Modify: `web/ui.css`, `web/ui2.css`, `web/glass.css`, `web/themes.css`, `web/boot.css`
- Modify: `scripts/check-colors.mjs` (`MIGRATED` += estos 5)

**Interfaces:**
- Consumes: tokens de Task 2. Efectos propios de tema siguen en `glass.css` (Burbujas) y `themes.css` (Espacio) pero con colores de token; en claro: burbujas con borde y reflejo sin brillo neón, meteoros y estrellas como trazos suaves sobre gris perla.

- [ ] **Step 1: Capturas de referencia en oscuro** (antes de tocar): inicio, chat abierto, configuración, carga, en Burbujas y Espacio. Guardarlas en el scratchpad.
- [ ] **Step 2: Reemplazar** cada color fijo por su token (agregando tokens a los 4 bloques de `tokens.css` cuando falten; el test de Task 2 obliga a definirlos en los 4).
- [ ] **Step 3: Correr** `node scripts/check-colors.mjs` → sale 0; `node --test scripts/tests/` → PASS.
- [ ] **Step 4: Verificar en el navegador**: oscuro igual a las capturas de Step 1 en ambos temas; claro legible en ambos temas (fondo, menú radial, barra de chat y voz, ventanas, toast, carga).
- [ ] **Step 5: Commit** `Tema: armazón de la app con tokens (fondo, vidrio, ventanas, menú)`.

### Task 6: Migrar paneles de contenido

**Files:**
- Modify: `web/deck.css`, `web/summary.css`, `web/viz.css`, `web/home-assistant.css`, `web/sentiment.css`, `web/sentiment-feed.css`, `web/sentiment-phone.css`
- Modify: `web/viz.js:10` (`TONE` desde tokens), `web/radial-menu.js:34`, `web/home.js:68`, `web/icon3d.js:63`, `web/sentiment-fx.js`, `web/helmet.js`, `web/voice.js`
- Modify: `scripts/check-colors.mjs` (`MIGRATED` += los 14)

**Interfaces:**
- Consumes: `token`, `tokenNumber`, `onModeChange` (Task 2). `TONE` deja de ser constante: `export function tone(): { good, warn, bad, info, mute }` leído de `--ok`, `--warn`, `--bad`, `--accent`, `--ink-muted`; los llamadores de `TONE` pasan a `tone()`. Iconos 3D y escenas WebGL se suscriben con `onModeChange` y re-aplican color de material y luces.

- [ ] **Step 1: Capturas de referencia en oscuro**: resumen (deck), KPI, sentimiento (feed y teléfono), inicio asistente/orbital.
- [ ] **Step 2: Reemplazar** colores en CSS y JS por tokens; repintado en vivo con `onModeChange`.
- [ ] **Step 3: Correr** `node scripts/check-colors.mjs` → 0; `node --test scripts/tests/` → PASS.
- [ ] **Step 4: Verificar en el navegador**: oscuro igual a Step 1; claro legible; cambiar de modo con KPI y sentimiento abiertos repinta gráficas e iconos 3D sin recargar.
- [ ] **Step 5: Commit** `Tema: paneles, gráficas e iconos 3D con tokens`.

### Task 7: Mapa en modo claro

**Files:**
- Modify: `web/stage.js` (`GLOBE_COUNTRY_STYLE` ~líneas 100-260, `onGlobeStyleReady` `setFog` ~310, `MAP_PALETTE` y halos ~328-360), `web/map-entidades.js`, `web/map-municipios.js`, `web/map-unidades.js`, `web/map-glow.js`, `web/map-proteccion.js`, `web/map-core.js`, `web/report-map.js`, `web/ui.css` (filtro Leaflet ~302 → `var(--tile-filter)`)
- Create: `web/map-theme.js`
- Modify: `scripts/check-colors.mjs` (`MIGRATED` += los anteriores; `MAP_PALETTE` y colores de banda van a `--data-*`)
- Test: `scripts/tests/map-theme.test.mjs`

**Interfaces:**
- Produces (`web/map-theme.js`):
  - `export function mapPaint(): Record<string, Record<string, unknown>>` — por id de capa del estilo propio (`background`, tierra, agua, terreno, etiquetas de país), los `paint` armados con `token()`.
  - `export function fogFor(): object` — argumento de `setFog` (`color`, `high-color`, `space-color` desde `--map-fog`, `--map-fog-high`, `--map-space`; `star-intensity` = `tokenNumber('--map-stars')`).
  - `export function applyMapTheme(map): boolean` — si `map.isStyleLoaded()` aplica `mapPaint()` (solo a capas existentes), `setFog(fogFor())` y halos de `ent-label`, `pais-label`, `mun-label`; devuelve `false` y se re-agenda con `map.once('style.load', …)` si el estilo no está listo.
  - `export function bindMapTheme(map): void` — `onModeChange(() => applyMapTheme(map))`.
- `stage.js` arma `GLOBE_COUNTRY_STYLE` con `mapPaint()` y llama `bindMapTheme(mapInstance)` al crear el mapa; `map-entidades.js`/`map-municipios.js` leen `--halo`/`--map-label-halo` en vez de `rgba(8,14,26,0.85)`.

- [ ] **Step 1: Tests** en `scripts/tests/map-theme.test.mjs` con `getComputedStyle` falso (devuelve un mapa de tokens) y un mapa falso (patrón de `proteccion-observer.test.mjs`):
  - `repinta solo con estilo cargado`: con `isStyleLoaded() === false`, `applyMapTheme` no llama `setPaintProperty` ni `setFog`, devuelve `false` y registra `once('style.load')`; al disparar ese evento aplica.
  - `ignora capas que no existen`: `getLayer` devuelve `undefined` para `terreno` → no lanza y no intenta pintarla.
  - `estrellas apagadas en claro`: con `--map-stars: 0`, `fogFor()['star-intensity'] === 0`.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar** `map-theme.js` y conectar los módulos. **Step 4: Correr** `node --test scripts/tests/` y `node scripts/check-colors.mjs` → PASS / 0.
- [ ] **Step 5: Verificar en el navegador**, en ambos temas: mapa a nivel país, estado, municipio y unidad en claro (tierra clara, mar celeste, etiquetas oscuras con halo blanco, espacio claro sin estrellas); satélite con niebla y etiquetas claras; ficha y portada del Resumen con teselas en color natural; cambiar de modo con el mapa abierto y en pleno vuelo no da error en consola; oscuro igual que antes.
- [ ] **Step 6: Commit** `Mapa: modo claro (estilo base, niebla, etiquetas y mapas de ficha)`.

### Task 8: Fichas y controles del mapa

**Files:**
- Modify: `web/ui.css` (ficha `.ent-*`, leyenda `.cl-*`, buscador `.bus-*`, selector de países `.cp-*`, botones de vistas, ruta `.ent-crumbs`), `web/map-entidades.js` / `web/map-buscador.js` / `web/map-countries.js` (estilos en línea con color)
- Modify: `scripts/check-colors.mjs` (`MIGRATED` += JS tocados)

**Interfaces:**
- Consumes: tokens de Task 2. `--acc` de la ficha sigue siendo el color de cumplimiento (dato); en claro el texto sobre él usa `--ink-on-accent` y el panel `--surface`.

- [ ] **Step 1: Reemplazar** colores por tokens en ficha, leyenda, buscador, selector de países y botones de vistas (incluidos los estados `html[data-ui-cards="2d"]`).
- [ ] **Step 2: Correr** `node scripts/check-colors.mjs` → 0; `node --test scripts/tests/` → PASS.
- [ ] **Step 3: Verificar en el navegador**: en claro, ficha de país/estado/municipio/unidad, leyenda con bandas, buscador abierto con resultados, selector de países y botones de vistas legibles; en oscuro igual que antes; también con cartas en 2D (Configuración → Interfaz 3D).
- [ ] **Step 4: Commit** `Mapa: ficha, leyenda, buscador y controles con tokens`.

### Task 9: Cierre — retirar alias, reglas y verificación completa

**Files:**
- Modify: `web/ui.css` (quitar alias de Task 2 tras reemplazar sus usos), `scripts/check-colors.mjs` (`MIGRATED` = todos los CSS y JS de la app)
- Modify: `web/themes.js` (comentario de cabecera: cómo agregar tema y modo)
- Create: `docs/temas.md`

**Interfaces:**
- `docs/temas.md`: tema vs modo; tabla de tokens con su uso; cómo agregar un tema (entrada en `THEMES` + un bloque por modo en `tokens.css`); cómo leer tokens en JS (`token`, `onModeChange`); la regla "ningún color fijo en componentes" y cómo correr el verificador; qué está en `ALLOW` y por qué.

- [ ] **Step 1: Reemplazar** usos de alias viejos (`--bg1`, `--bg2`, `--panel`, `--muted`, `--accent2`, `--accent3`) por los tokens nuevos y borrar los alias.
- [ ] **Step 2: Correr** `node scripts/check-colors.mjs` con todo en `MIGRATED` → 0; `node --test scripts/tests/` → PASS.
- [ ] **Step 3: Verificación completa en el navegador**, los 4 combos (Burbujas/Espacio × Claro/Oscuro) más Automático: inicio (ambos diseños), chat, KPI, resumen, sentimiento, configuración, carga, mapa en los 4 niveles; cambiar Burbujas claro → Espacio claro conserva el modo; recargar en claro sin parpadeo; consola sin errores nuevos.
- [ ] **Step 4: Escribir** `docs/temas.md` y la cabecera de `themes.js`.
- [ ] **Step 5: Commit** `Tema: reglas del sistema de temas y modos, sin alias viejos`.
