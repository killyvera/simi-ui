# Temas y modos

La interfaz tiene dos ejes independientes, y cada combinación se ve completa:

- **Tema** (`data-theme` en `<html>`): la identidad visual. Hoy `bubbles` (Burbujas) y `space` (Espacio). Lo define `THEMES` en `web/themes.js`.
- **Modo** (`data-mode` en `<html>`): `light` o `dark`. El usuario elige Claro, Oscuro o Automático (`data-mode-pref`); en Automático sigue al dispositivo y `data-mode` guarda el modo ya resuelto. Lo define `MODES` en `web/themes.js`.

Un script en el `<head>` de `home.html` pone los atributos antes de pintar (sin parpadeo). `setTheme()` y `setMode()` los cambian en vivo y avisan con los eventos `themechange` y `modechange`.

Toda la paleta vive en **`web/tokens.css`**, la única fuente de colores de la interfaz: un bloque `html[data-theme="…"][data-mode="…"]` por cada combinación (4 hoy), todos con el mismo juego de tokens. Los componentes solo escriben `var(--token)`.

## Tokens

Cada token es de uno de tres tipos: **por modo** (definido en los 4 bloques, con valor propio), **constante** (mismo valor en todo; vive una sola vez en un `:root` aparte: `--ink-on-accent`, `--ink-on-warm`, `--hi`, `--lo`, `--tag-bg`, `--rock-shade`, `--rock-ink`, `--galaxy-bg|band|nebula|dust|star|star-2|bright`) o **dato** (`--data-*` y `--phone-*`, en `:root`, no cambian por tema ni por modo).

| Grupo | Tokens | Uso |
|---|---|---|
| Superficie | `--bg`, `--bg-center`, `--bg-sky-1..4`, `--surface`, `--surface-2`, `--surface-raised`, `--glass-blur`, `--win-*`, `--bar-*`, `--deck-bg`, `--sky`, `--vignette` | Fondo de la página y cielo; ventana/panel, tarjeta interna, botón/chip/barra; vidrio y degradados completos de ventanas y barras |
| Texto | `--ink`, `--ink-muted`, `--ink-faint`, `--ink-on-accent`, `--ink-on-warm`, `--accent-ink`, `--warn-ink` | Texto principal, secundario y de placeholder; texto sobre acento o fondo cálido; variantes de acento y aviso legibles en claro |
| Borde | `--line`, `--line-strong`, `--edge-neon`, `--tint` | Líneas finas, bordes marcados, borde de neón de los paneles |
| Acento | `--accent`, `--accent-2`, `--accent-3`, `--ok`, `--bad`, `--warn`, `--sec-*`, `--pop-palette` | Color de marca y estados; menú radial y su paleta |
| Efecto | `--glow`, `--shadow-1`, `--shadow-2`, `--halo`, `--hi`, `--lo`, `--fill`, `--neon`, `--ember`, `--shade`, `--shade-k`, `--fx-blend`, `--bubble-*`, `--iri-*`, `--rock-*`, `--fire-*`, `--galaxy-*` | Resplandores y sombras; tonos base para `color-mix(in srgb, var(--x) N%, transparent)`; burbujas, meteoritos y visor del casco |
| Mapa | `--map-land`, `--map-water`, `--map-label`, `--map-label-halo`, `--map-fog`, `--map-fog-high`, `--map-space`, `--map-stars`, `--map-cover`, `--map-glow-*`, `--tile-filter`, `--card-*`, `--popup-bg` | Estilo del globo Mapbox (lo lee `map-theme.js`), fichas y popups, filtro de las teselas Leaflet |
| Paneles | `--sum-card-*`, `--ah-*`, `--btn3d-*`, `--pedestal`, `--sn-*`, `--app-*`, `--icon3d-*`, `--sw-bubbles`, `--sw-space` | Resumen, KPI, gráficas, inicio Asistente, Sentiment y la app de su celular, luces de `icon3d.js`, muestras de Configuración |
| Datos | `--data-band-*`, `--data-up`, `--data-down`, `--data-geo-*`, `--data-sent-*`, `--data-view-*`, `--data-tile-*`, `--phone-*` | Colorimetría que no cambia de tono por modo (bandas de cumplimiento, crecimiento, vistas del mapa, el aparato del celular) |

La lista completa y comentada está en la cabecera de `tokens.css`. Si falta contraste en claro se agrega borde o halo, nunca otro relleno de datos.

## Agregar un tema

1. En `web/themes.js`, agrega `{ id, name, desc, icon }` a `THEMES`.
2. En `web/tokens.css`, copia un bloque existente dos veces, `html[data-theme="<id>"][data-mode="dark"]` y `html[data-theme="<id>"][data-mode="light"]`, y cambia los valores. Cada bloque define **todos** los tokens por modo (los constantes y los de datos no se repiten).
3. Si el tema cambia la forma del menú u otras reglas (no solo colores), escríbelas en `glass.css` bajo `html[data-theme="<id>"]`, usando solo tokens.
4. Corre `node --test scripts/tests/`: `tokens.test.mjs` revisa que los bloques tengan el mismo juego de tokens y que el texto tenga contraste suficiente (4.5:1 para texto, 3:1 para el acento) en cada combinación.

Para un modo nuevo: una entrada en `MODES` y un bloque por cada tema.

## Leer tokens desde JS

Importa de `web/theme-tokens.js`:

- `token('--map-land')` devuelve el valor ya resuelto del tema y modo actuales. `tokenNumber`, `tokenList` y `tokenAlpha(nombre, opacidad)` cubren números, listas y un color con otra opacidad.
- `onModeChange(fn)` llama a `fn` cuando cambia el modo o el tema y devuelve la función que quita el aviso. Quien pinta con valores leídos debe volver a pintar ahí.
- **Mapbox, canvas y WebGL** no entienden `var()`: usa `token()` y vuelve a aplicar con `onModeChange` (ver `web/map-theme.js`: `applyMapTheme`, `bindMapTheme`).
- **Estilos del DOM** (`el.style.color = 'var(--ink)'`, HTML armado en JS) sí pueden llevar `var()`: el navegador lo resuelve solo al cambiar de modo.

## Regla: ningún color fijo en componentes

Ningún CSS ni JS de componente lleva `#hex`, `rgb()`/`rgba()` ni `hsl()`/`hsla()`: usa un token (o `color-mix()` sobre uno). Si falta un valor, se agrega a `tokens.css`. Un fallback como `var(--x, #fff)` también cuenta como color fijo.

Comprobación automática:

```
node scripts/check-colors.mjs             # revisa MIGRATED; sale con 1 si hay hallazgos
node scripts/check-colors.mjs web/x.css   # solo esos archivos
```

`MIGRATED` (en `scripts/check-colors.mjs`) lista todos los CSS y JS que carga la app (los de `web/app-files.js`) y el service worker. Un test exige que un archivo nuevo de la app se anote ahí o en `ALLOW`. Se ignoran los comentarios y los colores dentro de URLs `data:` (SVG embebidos). Los `mask-image` con `black` son máscaras de alfa (el color no se ve) y el CSS lo dice en un comentario.

### Excepciones (`ALLOW`)

| Archivo | Por qué |
|---|---|
| `tokens.css` | Define las paletas; es la única fuente de colores. |
| `sentiment-data.js` | Datos de colorimetría de sentimiento; no cambian por modo. |
| `map-competencia.js` | Colores por cadena competidora (datos); no cambian por modo. |
| `themes.js` | `THEME_COLOR`: los dos colores de `<meta name="theme-color">`; una meta no resuelve `var()`. |
| `index.html`, `editor.html`, `animador.html`, `demo-avatar.html` | Páginas del rig 3D con su propia paleta fija; no son la app. |
