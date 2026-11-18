# Modo claro / oscuro — diseño

Fecha: 2026-11-18 · Estado: listo para aprobación

## Intención

Hoy simi solo se ve en oscuro: los dos temas (Burbujas y Espacio) son oscuros. Se quiere un **modo claro** que llegue a
**todos los componentes en pantalla** de la app, elegible en **Configuración**, y que el cambio deje **reglas de sistema de
temas**: los colores salen de variables con nombre de uso, no de valores fijos repartidos por los CSS y el JS.

## Decisiones tomadas con el usuario

- Claro/oscuro es un **modo**, eje independiente del **tema**. Se combinan: Burbujas oscuro, Burbujas claro, Espacio oscuro,
  Espacio claro.
- Se construye con **variables** (enfoque A): un juego de tokens semánticos que cada combinación tema × modo define; los CSS y
  el JS solo usan tokens.
- **Mapa claro de verdad** en modo claro: tierra en tonos claros, mar celeste, etiquetas oscuras con halo blanco, espacio
  alrededor del globo claro y sin estrellas. El mapa pequeño (Leaflet) de la ficha y de la portada del Resumen pierde el
  filtro oscurecedor y muestra las teselas en su color natural. El satélite sigue siendo foto, pero sus etiquetas, la niebla
  y el borde del globo siguen al modo. El terreno (`simi-terreno`) se re-tiñe en claro.
- **Los efectos de cada tema se mantienen, adaptados**: en Espacio claro, meteoros y estrellas como trazos suaves sobre cielo
  gris perla; en Burbujas claro, burbujas con borde y reflejo en vez de brillo neón. Cada tema conserva su personalidad.

## Metas

1. Selector **Modo: Claro / Oscuro / Automático** en Configuración (nueva sección "Modo", junto a "Tema"). Automático sigue
   `prefers-color-scheme` del dispositivo y reacciona si cambia en vivo.
2. Todo lo visible en `home.html` respeta el modo: fondo, inicio (asistente y layouts), menú radial, barra de chat y de voz,
   ventanas (chat, KPI, resumen, sentimiento, configuración), deck/tarjetas, visualizaciones (gráficas, sparklines),
   pantalla de carga (boot), avisos (toast), mapa completo (globo, estilo base, niebla/espacio, capas de estados y
   municipios, ficha, leyenda, buscador, selector de países, botones), iconos 3D y teléfono de sentimiento.
3. Cambio de modo **en vivo**, sin recargar, con el mismo fundido (`startViewTransition`) que hoy usa el cambio de tema.
4. **Sin parpadeo** al cargar: el script del `<head>` aplica el modo guardado antes de pintar, igual que hace hoy con el tema.
5. Contraste legible en claro: texto normal ≥ 4.5:1 y texto grande / iconos ≥ 3:1 contra su fondo (WCAG AA).
6. Reglas escritas: un archivo de tokens documentado y una sección en `docs/` que explica cómo agregar un tema o un modo.

## No metas

- Las herramientas internas del rig (`index.html`, `editor.html`, `animador.html`, `demo-avatar.html`) no cambian.
- El avatar 3D de Dr. Simi (modelo, texturas, expresiones) no cambia de color; solo su iluminación de escena si hace falta
  para que no se vea quemado sobre fondo claro.
- La **colorimetría de datos** (bandas de cumplimiento de meta, verde/rojo de crecimiento, colores de cadenas de
  competencia, paleta de sentimiento) conserva su significado y su tono; solo se ajusta luminosidad/borde si en claro no
  alcanza el contraste mínimo.
- No se agregan temas nuevos además de las versiones claras de Burbujas y Espacio.
- Los iconos de pines de unidad (SVG en `/map/icons`) no se redibujan.

## Anti-metas (sería un fracaso aunque "funcione")

- Que algún componente se quede oscuro (o con texto claro ilegible) en modo claro.
- Que el modo oscuro actual cambie de aspecto. Oscuro debe verse igual que hoy (comparación de capturas antes/después).
- Un parpadeo oscuro→claro al abrir la app en modo claro.
- Volver a escribir colores fijos en componentes: tras el cambio, un color fijo nuevo en un CSS de componente es un error de
  revisión (salvo colorimetría de datos, que vive en sus tokens propios).

## Enfoques considerados

| Enfoque | Qué es | A favor | En contra |
|---|---|---|---|
| **A. Tokens (elegido)** | Variables semánticas por tema × modo; todos los colores de CSS y JS pasan a tokens | Una sola regla; temas/modos nuevos = solo variables; imposible que algo "se olvide" de cambiar si usa tokens | Toca casi todos los CSS (~980 colores); hay que revisar cada pantalla en los 4 modos |
| B. Capa clara encima | `light.css` con overrides por componente bajo `html[data-mode="light"]` | Arranque rápido, no toca el oscuro | Duplica reglas; cada componente nuevo necesita su versión clara a mano; fácil dejar huecos |
| C. Filtro de inversión | `filter: invert()` sobre la app | Inmediato | Invierte avatar, fotos, mapa y colorimetría de datos: descartado |

Se eligió **A** porque el pedido es que llegue a todos los componentes y que quede un sistema con reglas, no un parche.

## Diseño

### 1. Estado en `<html>`

- `data-theme` = `bubbles | space` (como hoy).
- `data-mode-pref` = `light | dark | auto` (lo que eligió el usuario; se guarda en `localStorage` con la clave `simi-mode`).
- `data-mode` = `light | dark` (el modo **resuelto**; con `auto` sale de `prefers-color-scheme`). El CSS solo mira
  `data-mode`.
- `color-scheme` (meta y propiedad CSS) y `<meta name="theme-color">` se actualizan con el modo resuelto.
- Predeterminado: `dark` (nadie ve un cambio hasta que elige).

`themes.js` gana `MODES`, `getModePref()`, `getMode()`, `setMode(pref)` e `initMode()`, y emite el evento `modechange`
(igual que `themechange`). Un `matchMedia('(prefers-color-scheme: dark)')` re-resuelve en vivo cuando la preferencia es
`auto`. El script del `<head>` de `home.html` resuelve y aplica `data-mode` antes de pintar.

### 2. Tokens

Nuevo archivo `web/tokens.css`, cargado **antes** que el resto de CSS. Define los tokens en tres capas:

1. **Paleta base por tema × modo**: `html[data-theme="bubbles"][data-mode="dark"] { ... }`, etc. (4 bloques). Solo aquí hay
   valores de color de interfaz.
2. **Tokens semánticos** que usan los componentes (nombres orientativos; el plan fija la lista final):
   - Superficies: `--bg`, `--bg-sky-*` (gradiente del fondo), `--surface` (ventana/panel), `--surface-2` (tarjeta interna),
     `--surface-raised` (botón, chip), `--glass-blur`.
   - Texto: `--ink`, `--ink-muted`, `--ink-faint`, `--ink-on-accent`.
   - Líneas y bordes: `--line`, `--line-strong`, `--edge-neon`.
   - Acentos y estados: `--accent`, `--accent-2`, `--accent-3`, `--ok`, `--bad`, `--warn`.
   - Efectos: `--glow`, `--shadow-1`, `--shadow-2`, `--halo` (halo de texto sobre mapa).
   - Mapa: `--map-bg`, `--map-land`, `--map-water`, `--map-label`, `--map-label-halo`, `--map-fog-*`, `--map-space`,
     `--map-stars`.
3. **Colorimetría de datos** (igual en ambos modos salvo ajuste de contraste): `--data-band-0..5`, `--data-up`,
   `--data-down`, etc.

Los tokens que hoy existen en `ui.css` (`--bg1`, `--bg2`, `--panel`, `--ink`, `--muted`, `--accent`, `--line`, `--accent2`,
`--accent3`, `--ok`, `--bad`, `--glow`) se conservan como alias de los nuevos durante la migración y se retiran al final.

### 3. Migración de CSS

Cada CSS de componente (`ui.css`, `ui2.css`, `deck.css`, `summary.css`, `viz.css`, `glass.css`, `themes.css`,
`home-assistant.css`, `sentiment.css`, `sentiment-feed.css`, `sentiment-phone.css`, `boot.css`) cambia sus colores fijos por
tokens. Lo que hoy es propio de un tema (meteoros de Espacio, burbujas de Burbujas) sigue en `themes.css`/`glass.css`, pero
sus colores también son tokens, así que tiene versión clara automática.

En claro, el "vidrio" pasa de azul marino translúcido a blanco/azul muy claro translúcido con borde sutil y sombra suave; los
brillos neón se atenúan (en claro un glow fuerte se ve sucio).

### 4. Colores en JS

Módulos que pintan con colores fijos (`stage.js`, `map-*.js`, `icon3d.js`, `radial-menu.js`, `home.js`, `viz.js`,
`sentiment-fx.js`, `helmet.js`, `voice.js`) leen los tokens con una utilidad nueva `web/theme-tokens.js`:
`token('--map-land')` (lee `getComputedStyle(document.documentElement)`) y `onModeChange(fn)` (escucha `modechange` y
`themechange`). Cada módulo repinta lo suyo al cambiar:

- **Mapa**: el estilo propio del globo (`GLOBE_COUNTRY_STYLE` en `stage.js`) se arma con tokens; al cambiar de modo se
  vuelven a aplicar los `paint` de capas base y de terreno, la niebla (`setFog`, con `space-color` claro y
  `star-intensity` 0 en claro) y los colores y halos de etiquetas de países, estados y municipios. El estilo satélite
  (`satellite-streets-v12` y el ráster `simi-satelite`) conserva la foto, pero niebla, espacio y etiquetas propias siguen al
  modo. El mapa Leaflet (`report-map.js`, `map-core.js`) cambia el filtro de `ui.css` por uno por modo (en claro, sin
  oscurecer). Pines y bandas de cumplimiento no cambian.
- **Iconos 3D / escenas WebGL**: color de material y de luz desde tokens; se re-aplica en vivo.
- **Gráficas**: trazos, ejes y rejilla desde tokens.

### 5. Configuración

`settings.js` gana la sección **Modo** (`ti ti-sun-moon`) con tres opciones con el mismo patrón visual que Tema: Claro,
Oscuro, Automático (con nota "Sigue al dispositivo: ahora Claro/Oscuro"). La sección Tema sigue igual; sus muestras (`.sw`)
reflejan el modo actual.

### 6. Reglas del sistema (documentación)

`docs/temas.md`: qué es tema y qué es modo, la lista de tokens y su uso, cómo agregar un tema (un bloque por modo en
`tokens.css` + entrada en `THEMES`), cómo usar tokens desde JS, y la regla de revisión "ningún color fijo en componentes".
Se agrega una comprobación automática (script en `scripts/`) que falla si un CSS de componente contiene colores fijos fuera
de `tokens.css` (con lista de excepciones explícita para colorimetría de datos y SVG embebidos).

## Verificación

- Capturas de cada pantalla (inicio, chat, KPI, resumen, sentimiento, configuración, mapa a nivel país/estado/municipio/
  unidad, carga) en los 4 combos; oscuro comparado contra capturas tomadas antes del cambio.
- Comprobación de contraste de los pares texto/fondo principales en claro.
- Cambio en vivo Claro ↔ Oscuro ↔ Automático con el mapa abierto, sin recargar.
- Recarga en claro: sin parpadeo oscuro.
- Los 42 tests existentes siguen pasando; se agrega test del verificador de colores fijos y de la resolución de modo.

## Decisiones del diseñador (revisables)

- **"Oscuro igual que hoy" = igual a la vista, no píxel a píxel.** Se pueden fundir colores casi idénticos en un mismo token
  (meta: 30–50 tokens semánticos, no uno por valor). La comparación antes/después es visual por pantalla; las teselas del
  mapa no cuentan.
- **Colorimetría de datos congelada en ambos modos.** Bandas de cumplimiento, crecimiento, cadenas y sentimiento no cambian
  de tono ni de luminosidad (así cuadran con los pines SVG, que no se redibujan). Si falta contraste en claro se agrega
  borde o halo, nunca otro color de relleno. `--data-*` no tiene bloque por modo.
- **El verificador de colores fijos cubre CSS y JS** (incluido HTML armado en JS), con una lista de excepciones explícita:
  `tokens.css`, colorimetría de datos, SVG/íconos embebidos y herramientas del rig. Módulos JS fuera de la lista de la
  sección 4 que también pintan (`map-core.js`, `map-proteccion.js`, `map-glow.js`, `report-map.js`, `sentiment-data.js`)
  quedan dentro del alcance.

## Lo que queda al constructor

- Lista final y nombres exactos de tokens (partir de los de arriba y de los colores que realmente aparezcan).
- Valores concretos de las paletas claras (Burbujas claro: cielo celeste y blanco; Espacio claro: gris perla con acentos
  naranja), siempre que cumplan el contraste.
- Orden de migración por archivo y agrupación de commits.
