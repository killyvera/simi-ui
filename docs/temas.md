# Temas y modos

La interfaz tiene dos ejes independientes, y cada combinación se ve completa:

- **Tema** (`data-theme` en `<html>`): la identidad visual. Hoy `bubbles` (Burbujas), `space` (Espacio) y `glass` (Vidrio líquido: material Liquid Glass, ver `web/liquid-glass.css` y `web/liquid-glass.js`; la guía de diseño es la skill `liquid-glass-ui`). Lo define `THEMES` en `web/themes.js`.
- **Modo** (`data-mode` en `<html>`): `light` o `dark`. El usuario elige Claro, Oscuro o Automático (`data-mode-pref`); en Automático sigue al dispositivo y `data-mode` guarda el modo ya resuelto. Lo define `MODES` en `web/themes.js`.

Un script en el `<head>` de `home.html` pone los atributos antes de pintar (sin parpadeo) y la meta `theme-color` del modo ya resuelto (los mismos dos valores que `THEME_COLOR` de `themes.js`). `setTheme()` y `setMode()` los cambian en vivo y avisan con los eventos `themechange` y `modechange` (`detail: { pref, mode, prevMode }`). `setMode()` con la opción ya elegida no hace nada; si solo cambia la preferencia y no el modo resuelto (Oscuro → Automático con el dispositivo en oscuro) guarda y avisa sin fundido, y `onModeChange` no repinta. `tokens.css` pone además `color-scheme` según `data-mode` (barras de desplazamiento y controles nativos).

Toda la paleta vive en **`web/tokens.css`**, la única fuente de colores de la interfaz: un bloque `html[data-theme="…"][data-mode="…"]` por cada combinación (6 hoy), todos con el mismo juego de tokens. Los componentes solo escriben `var(--token)`. `home.html` la carga con un `<link>` antes que `boot.css` (pantalla de carga) y `ui.css` la vuelve a importar en su primera línea (`@import url("tokens.css")`): si el service worker sirve un `home.html` viejo sin ese `<link>`, las hojas nuevas traen sus tokens igual (es la misma URL, ya en caché). Cada cambio del armazón sube `VERSION` en `web/sw.js`.

## Tokens

Cada token es de uno de tres tipos: **por modo** (definido en los 4 bloques, con valor propio), **constante** (mismo valor en todo; vive una sola vez en un `:root` aparte: `--ink-on-accent`, `--ink-on-warm`, `--hi`, `--lo`, `--tag-bg`, `--rock-shade`, `--rock-ink`, `--galaxy-bg|band|nebula|dust|star|star-2|bright`) o **dato** (`--data-*` y `--phone-*`, en `:root`, no cambian por tema ni por modo).

| Grupo | Tokens | Uso |
|---|---|---|
| Superficie | `--bg`, `--bg-center`, `--surface`, `--surface-raised`, `--glass-blur`, `--win-*`, `--bar-*`, `--deck-bg`, `--sky`, `--vignette` | Fondo de la página y cielo; ventana/panel, botón/chip/barra; vidrio y degradados completos de ventanas y barras |
| Texto | `--ink`, `--ink-muted`, `--ink-faint`, `--ink-on-accent`, `--ink-on-warm`, `--accent-ink`, `--warn-ink`, `--tone-text-l`, `--tone-icon-l`, `--ink-mix-pct` | Texto principal, secundario y de placeholder; texto sobre acento o fondo cálido; variantes de acento y aviso legibles en claro; tope de luminosidad de un color de dato usado como texto o icono (ver abajo) |
| Borde | `--line`, `--line-strong`, `--edge-neon`, `--tint` | Líneas finas, bordes marcados, borde de neón de los paneles |
| Acento | `--accent`, `--accent-2`, `--accent-3`, `--ok`, `--bad`, `--warn`, `--sec-*`, `--pop-palette` | Color de marca y estados; menú radial y su paleta (`--sec-summary` y `--sec-kpi` son `var(--accent-3)` y `var(--warn)`) |
| Efecto | `--glow`, `--shadow-2`, `--halo`, `--hi`, `--lo`, `--fill`, `--neon`, `--ember`, `--shade`, `--shade-k`, `--fx-blend`, `--bubble-*`, `--iri-*`, `--rock-*`, `--fire-*`, `--galaxy-*` | Resplandores y sombras (`--shadow-2` es la sombra de ventana, parte de `--win-shadow`); tonos base para `color-mix(in srgb, var(--x) N%, transparent)`; burbujas, meteoritos y visor del casco |
| Mapa | `--map-land`, `--map-water`, `--map-label`, `--map-label-halo`, `--map-fog`, `--map-fog-high`, `--map-space`, `--map-stars`, `--map-cover`, `--map-road*`, `--map-building`, `--map-water-local`, `--map-poi`, `--map-transit`, `--map-rail`, `--gm-*` (fondo "Clásico", igual en ambos modos), `--map-glow-*`, `--tile-filter`, `--street-preset`, `--street-water`, `--street-green`, `--card-*`, `--popup-bg` | Estilo del globo Mapbox (lo lee `map-theme.js`), fichas y popups, filtro de las teselas Leaflet, calles de la ficha a nivel unidad (estilo Mapbox Standard: `street-map.js`) |
| Paneles | `--sum-card-*`, `--ah-*`, `--btn3d-*`, `--pedestal`, `--sn-*`, `--app-*`, `--icon3d-*`, `--sw-bubbles`, `--sw-space` | Resumen, KPI, gráficas, inicio Asistente, Sentiment y la app de su celular, luces de `icon3d.js`, muestras de Configuración |
| Datos | `--data-band-*`, `--data-exe-*`, `--data-acc-default`, `--data-on-light`, `--data-on-dark`, `--data-geo-*`, `--data-sent-*`, `--data-view-*`, `--data-tile-*`, `--phone-*` | Colorimetría que no cambia de tono por modo (bandas de cumplimiento, viralidad ExE, vistas y mosaicos del mapa, capas GeoJSON, el aparato del celular) |

La lista completa y comentada está en la cabecera de `tokens.css`. Si falta contraste en claro se agrega borde o halo, nunca otro relleno de datos.

**Color de dato como texto o icono.** Cuando un color de dato pinta texto (el rótulo de la ficha del mapa, `.ent-kicker`) o un icono (mosaicos `.cty-tile i`, iconos 3D de las vistas), en claro se oscurece **sin cambiar el tono**: se limita su luminosidad OKLab a `--tone-text-l` (texto, 4.5:1) o `--tone-icon-l` (icono, 3:1) escalando L, a y b por igual, que es escalar el RGB lineal (no sale del gamut). En CSS es `oklab(from var(--x) min(l, var(--tone-text-l)) calc(a * min(l, …) / l) calc(b * …))` dentro de `@supports`; en JS, `toneInk(hex, maxL)` de `theme-tokens.js`. En oscuro el tope es 1 (el color tal cual). Los navegadores sin sintaxis de color relativa usan el respaldo `color-mix(in srgb, var(--x) var(--ink-mix-pct), var(--ink))`, legible pero tirando a la tinta. `tokens.test.mjs` revisa tono y contraste de cada color de dato sobre la ficha clara.

**Deuda conocida.** Muchos componentes usan tokens propios (`--win-shadow`, `--sky`, `--card-*`, `--sum-card-*`, `--ah-*`…) con valores completos en lugar del juego semántico (`--surface`, `--shadow-2`, `--accent`…). Funciona, pero un tema nuevo tiene que llenar muchos tokens. Queda pendiente plegar esos tokens de componente hacia el juego semántico (definirlos con `var()` de los semánticos donde coincidan) en un cambio aparte.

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

Ningún CSS ni JS de componente lleva `#hex`, una función de color (`rgb()`, `rgba()`, `hsl()`, `hsla()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()`, `color()`, en mayúsculas o minúsculas) ni un nombre de color (`white`, `red`…) en una propiedad de color: usa un token (o `color-mix()` / sintaxis relativa `oklab(from var(--x) …)` sobre uno). Si falta un valor, se agrega a `tokens.css`. Un fallback como `var(--x, #fff)` también cuenta como color fijo.

Comprobación automática:

```
node scripts/check-colors.mjs             # revisa MIGRATED; sale con 1 si hay hallazgos
node scripts/check-colors.mjs web/x.css   # solo esos archivos
```

`MIGRATED` (en `scripts/check-colors.mjs`) lista todos los CSS y JS que carga la app (los de `web/app-files.js`) y el service worker. Un test exige que un archivo nuevo de la app se anote ahí o en `ALLOW`. Se ignoran los comentarios, los colores dentro de URLs `data:` (SVG embebidos) y la sintaxis relativa que parte de un token o de `currentColor`. Los nombres de color solo se buscan como valor de una propiedad de color (`color`, `background*`, `border*`, `outline*`, `fill`, `stroke`, `box-shadow`, `text-shadow`, `caret-color`, `accent-color`, `text-decoration-color`; en CSS y en cadenas de JS); no cuentan `transparent`, `currentColor`, `inherit`, `initial`, `unset` ni `none`. Las máscaras (`mask`, `mask-image`, `-webkit-mask*`) quedan fuera: su `black` es alfa (el color no se ve) y el CSS lo dice en un comentario.

Huecos conocidos del verificador (la regla vale igual, pero no la comprueba):

- Los colores numéricos de three.js (`0xffffff`, `new THREE.Color(…)`): el avatar y la escena 3D quedan fuera del sistema de temas, así que no se marcan.
- Un nombre de color asignado desde JS a una propiedad (`ctx.fillStyle = 'white'`, `el.style.color = 'red'`): solo se ve la forma `propiedad: valor`.
- `home.html` no se revisa (su `<head>` repite los dos colores de `THEME_COLOR`, con la marca de abajo).

### Excepción de una línea: `check-colors: allow <motivo>`

Si un color fijo es inevitable (por ejemplo, `<meta name="theme-color">` no resuelve `var()`), se marca **solo esa línea** con un comentario en la misma línea: `// check-colors: allow <motivo>` en JS o `/* check-colors: allow <motivo> */` en CSS. **El motivo es obligatorio**: la marca sin motivo no exime. Hoy la usa la línea de `THEME_COLOR` en `themes.js`. Para archivos enteros de datos está `ALLOW`.

### Excepciones (`ALLOW`)

| Archivo | Por qué |
|---|---|
| `tokens.css` | Define las paletas; es la única fuente de colores. |
| `sentiment-data.js` | Datos de colorimetría de sentimiento; no cambian por modo. |
| `map-competencia.js` | Colores por cadena competidora (datos); no cambian por modo. |
| `index.html`, `editor.html`, `animador.html`, `demo-avatar.html` | Páginas del rig 3D con su propia paleta fija; no son la app. |

## Limitaciones conocidas

- **Pantalla de inicio de la PWA.** `web/manifest.webmanifest` fija `background_color` en el azul marino de oscuro: al abrir la app instalada la pantalla de bienvenida es oscura aunque la interfaz esté en claro. Un manifiesto no puede seguir una preferencia guardada dentro de la app, así que se deja así; en cuanto carga `home.html`, su `<head>` pone la barra del navegador del modo correcto.
