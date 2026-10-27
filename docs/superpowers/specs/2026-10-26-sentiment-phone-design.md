# Sentiment en un celular 3D: la red social de Simi

Fecha: 2026-10-26. Sustituye la presentación de "sala" de `2026-10-26-sentiment-design.md` (los datos, el léxico y las emociones se conservan).

## 1. Qué pidió el usuario

> "ahora movemos todo el contenido a una especie de celular 3d gigante y ahi pasamos todo a manera de red social: primero pulso a manera de slide, tambien metemos el top y que sienten, asi como lo que se dice. [...] lo renderizamos en un celular que el avatar esta viendo y reaccionando en tiempo real mientras scroleamos, todo muy limpio, nativo, si tenemos imagenes para los articulos obtenerlas y mostrarlas etc, se creativo"

> "si quieres reutiliza una de las cards 3d existentes, solo engrosala mas y dale ese estilo e interaccion 3d, deberiamos poder verlo de lado derecho muy similar a la card 3 de la seccion de resumen, solo que mas largo, podria salirse del borde de la pantalla el celular y verse centrado en la vista de la interfaz de la red social ficticia"

Tres reglas posteriores (dichas al ver un prototipo suelto):

1. **Solo la sección Sentiment.** Resumen y todo lo compartido (`deck.js`, `deck.css`, `summary.css`, `report-*.js`, chat, estrategias) NO se modifican. El estilo de la carta 3D de Resumen se copia a clases propias de Sentiment.
2. **Simi siempre se ve**: a la izquierda, grande, mirando el celular.
3. **El celular está bien vertical y casi quieto**: recto (sin giro lateral ni inclinación hacia un costado), pose fija de tres cuartos muy leve, **sin balanceo en reposo**.

## 2. Decisiones

| Tema | Decisión | Por qué |
|---|---|---|
| Celular | CSS 3D puro con pantalla DOM real (scroll nativo). Sin WebGL dentro de la pantalla | texto nítido, scroll y toque reales, sin límite de contextos WebGL |
| Estilo 3D | El de la carta de Resumen: perspectiva, pose de tres cuartos mirando hacia Simi (`rotateY` negativo: el canto derecho se ve), brillo (`sheen`), sombra larga, mazo detrás | lo pidió el usuario |
| Grosor | Rebanadas (`translateZ`) con degradado metálico y esquinas redondeadas; canto derecho visible ≥ 12 px a 1080p | "engrósala más" |
| Pose | `rotateY(-8deg) rotateX(1.5deg) rotateZ(0)`; perspectiva 1400 px; paralaje del puntero ±1.5° con muelle amortiguado; el scroll añade ≤ 0.6° de cabeceo que vuelve solo; sin idle. `prefers-reduced-motion`: pose fija | "que no baile" |
| Tamaño | alto = 118 % del alto de la ventana, proporción 9:19.5; sale por arriba y por abajo del borde | "gigante, puede salirse" |
| Interfaz | Se centra en la parte VISIBLE: el celular informa sus insets visibles (`--vis-top`, `--vis-bottom`) y la app los usa para que la barra de estado y la barra de pestañas queden dentro de la ventana | "centrado en la vista" |
| Contenido | Orden del scroll: Pulso (slides) → Top → Qué sienten → Lo que se dice | pedido |
| Imágenes | El servidor resuelve la URL real de la nota y lee `og:image`; el cliente las carga con `referrerpolicy="no-referrer"`; sin imagen: tarjeta con color de la emoción y logo del medio | informe de imágenes (≈ 92 % de las notas) |
| Simi | Módulo nuevo `simi-gaze.js` para mirar un punto de pantalla y seguir el scroll; `home.html` lo integra | informe del avatar |
| Resumen | No se importa `createDeck`: se copian la pose y el brillo a CSS propio | regla 1 |

## 3. Escena

### Horizontal (ancho ≥ alto y ≥ 900 px): "dock"

Composición de Resumen reutilizada: `borde | g | Simi D | g | zona del celular`. `home.html` ya calcula `dockLayout()` (D = diámetro de la cara, g = margen, `--dock-left`); Sentiment lo usa igual (Simi a la izquierda, `bias` 0.1).

- **Columna izquierda** (de 0 a `--dock-left`): cabecera pequeña arriba (icono 3D que cambia de carita, "Sentiment", pastilla En vivo / Datos de ejemplo, botones pausa-reanudar, actualizar y cerrar) y, bajo la cara de Simi, la placa **"Simi se siente"** con la emoción en grande y su comentario (burbuja con la frase). Aura de color de la emoción detrás (variable `--emo`).
- **Zona del celular** (de `--dock-left` al borde derecho, `pointer-events:none` salvo el cuerpo del celular): el celular con su centro en ~74 % del ancho de la ventana; cuerpo de 118 % del alto, 9:19.5.
- **Reacciones flotantes**: al enfocar una nota suben 3 a 6 caritas/iconos de la emoción desde el canto izquierdo del celular hacia Simi (como un directo). Opcionales con `prefers-reduced-motion`: no se muestran.
- Partículas ambientales (`sentiment-fx.js`) suaves de fondo.

### Vertical o angosto (< 900 px o alto > ancho)

Sin marco de celular: la app ocupa la pantalla completa (desplazamiento nativo) con una franja de Simi arriba (`slot()` vertical). Misma app, mismo director.

## 4. La app dentro del celular (red social ficticia)

Nombre en pantalla: **Sentiment**. Look iOS 2026: Inter, superficies de vidrio oscuro con la emoción dominante como acento, esquinas generosas, sin sombras duras.

1. **Barra de estado** (hora, señal, batería) y **cabecera** con el nombre, el estado de los datos y el botón actualizar. Bajo ella, **historias**: anillos de color de la emoción dominante para Dr. Simi, Farmacias Similares, Sector y Tendencias; tocar uno lleva a su sección o filtra el feed.
2. **Pulso (slides)**: carrusel horizontal con `scroll-snap`, un slide por tema: nombre, sentimiento neto grande con cuenta animada, etiqueta de ánimo, variación contra el periodo anterior, minigráfica de 14 días, esfera de color (CSS) con la emoción dominante y "n titulares". Puntos de página. Autoavanza en modo automático.
3. **Top de búsquedas**: lista tipo tendencias (posición, término, volumen, miniatura de `picture`, punto de color de la emoción, etiqueta "Salud · Simi" si `related`); tocar una fila expande su nota con imagen.
4. **Qué sienten**: las 7 emociones como "reacciones" (icono de la emoción, barra, %), la dominante destacada con una frase.
5. **Lo que se dice**: chips de filtro pegajosos (Todo, Dr. Simi, Similares, Sector) y publicaciones: avatar y nombre del medio, hace cuánto, texto del titular, **imagen** 16:10 con carga perezosa (o arte de respaldo: degradado de la emoción + icono + logo del medio), chip de emoción y pastilla de sentimiento, fila de reacción con la emoción y su intensidad, enlace "Abrir nota". Skeletons mientras carga. Estado vacío y de error con botón reintentar.
6. **Barra de pestañas** inferior (Pulso, Top, Sienten, Dicen) que salta a cada sección y se actualiza con el scroll.

Datos: se usan los de `loadSentiment()` (con respaldo `sentimiento-demo.json`). Todo texto externo con `textContent`; enlaces e imágenes solo `https`.

## 5. Simi: mirada, scroll y reacción

| Evento | Qué hace Simi |
|---|---|
| Abrir la sección | gira hacia el centro visible del celular (`gaze.lookAt`), saluda con la emoción general (`greeting`) |
| Scroll del feed | la mirada sube y baja con la posición del scroll dentro del celular; pequeño cabeceo (`gaze.nudge`) al fijarse en cada elemento |
| Elemento enfocado (el más cercano al centro de la ventana visible, estable ≥ 250 ms) | `actuate(emoción)`: `expr` + `say(frase)` + color ambiente + reacciones flotantes + resalta la placa |
| Scroll rápido (> 1500 px/s) | solo mirada; no cambia de expresión ni habla |
| Mismos elementos seguidos | no repite la frase; mínimo 1800 ms entre frases |
| Cerrar | `gaze.release()`, `simi.stop()`, `expr('neutro')` |

Mapa emoción → expresión (el mismo de `sentiment-data.js`): alegría→feliz, confianza→guiño, sorpresa→sorpresa, tristeza→triste, miedo→miedo, enojo→enojado, asco→asco, neutral→pensativo.

## 6. Modo automático (pantalla grande)

Activado por defecto (salvo `prefers-reduced-motion`): avanza elemento por elemento en el orden de la app (slides de Pulso ~5 s cada uno, filas del Top, Qué sienten, publicaciones ~7 s cada una), con desplazamiento suave con aceleración; al llegar al final vuelve arriba y repite. Cualquier rueda, toque, tecla o arrastre sobre el celular lo pausa; se reanuda a los 20 s sin actividad. Botón pausa/reanudar en la cabecera y barra espaciadora. Actualiza datos cada 10 min sin perder el lugar.

## 7. Imágenes (Paquete A)

Informe completo: `docs/superpowers/specs/` no lo duplica; ver el scratchpad `reports/imagenes.json`. Contrato final (todo opcional, `null` cuando no hay; la versión del contrato sigue en 1):

```
Headline += {
  image: null | { url: https, width: number|null, height: number|null, source: 'og'|'twitter'|'ld'|'bing', credit: string|null },
  host: string|null,        // dominio del medio sin www (para el logo)
  canonical: string|null    // URL real de la nota
}
Trend.news[i] += { image: string|null, host: string|null }   // ht:news_item_picture
Trend.picture queda igual (miniatura ~275x183)
Raíz: sources.images: 'ok'|'partial'|'error'|'skipped'; imagesMeta: { enriched, total, ms }
```

Pipeline en servidor: resolver el enlace de Google a la URL real (batchexecute), leer solo hasta `</head>` de la página del medio con `safeGet` anti-SSRF, elegir la imagen (`og:image` > `twitter:image` > JSON-LD), tope de 12 notas por tema, 12 trabajadores, plazo total 4.5 s, caché por nota 24 h (negativa 30 min). Las imágenes nunca bloquean ni rompen la respuesta.

## 8. Módulos y contratos

| Archivo | Estado | Dueño |
|---|---|---|
| `web/sentiment-phone.js` + `web/sentiment-phone.css` | nuevo | Paquete B1 |
| `web/sentiment.js` + `web/sentiment.css` | reescritos (orquestador, columna izquierda, director, modo automático, fx) | Paquete B1 |
| `web/sentiment-feed.js` + `web/sentiment-feed.css` | nuevo | Paquete B2 |
| `web/sentiment-data.js` | se amplía (imágenes, helpers de feed) | B2 |
| `web/simi-gaze.js` (nuevo), `web/home.html` | C | Paquete C |
| `netlify/functions/lib/sentimiento-core.mjs`, `netlify/functions/sentimiento.mjs`, `web/serve.js`, `scripts/check-sentimiento.mjs`, `scripts/build-sentiment-demo.mjs`, `web/map/sentimiento-demo.json` | A | Paquete A |
| `web/sw.js` | PRECACHE y `VERSION` (entero siguiente al de `origin/main`) | B1 (al final) |
| `web/sentiment-3d.js`, `web/sentiment-fx.js`, `web/icon3d.js` | se conservan si se usan; lo que quede sin usar se elimina (y sale del PRECACHE) | B1 |

Prohibido tocar: `web/deck.js`, `web/deck.css`, `web/summary.css`, `web/report-*.js`, `web/strategies.js`, `web/chat.js` y cualquier otro archivo fuera de la tabla.

### 8.1 `sentiment-phone.js`

```js
export function createPhone(host, { reduced }) -> {
  el,                    // contenedor 3D (zona estable sin transform está en host)
  screen,                // elemento DOM donde vive la app (hoja plana, overflow:hidden permitido)
  visible(),             // { top, bottom, left, right, cx, cy } en px del viewport: la parte visible de la pantalla del celular
  onVisible(fn),         // se llama al cambiar tamaño/ventana
  setTint(color),        // acento de la emoción (brillo del vidrio, canto)
  pushScroll(dy),        // empuje de scroll: cabeceo mínimo y amortiguado
  flat(bool),            // modo sin marco (vertical/angosto): la pantalla ocupa todo
  dispose()
}
```
Pone `--vis-top` y `--vis-bottom` (px) en `screen` para que la app los use como insets seguros.

### 8.2 `sentiment-feed.js`

```js
export function createFeed(screen, { onFocus, onScroll, onOpenLink }) -> {
  setData(data /* resultado de loadSentiment() */), setFilter('all'|'drsimi'|'similares'|'sector'),
  items(): FocusItem[],                       // elementos enfocables en orden (slides, filas del Top, emociones, publicaciones)
  scrollToItem(item, { smooth, ms }),         // desplazamiento suave con aceleración; cancelable
  jump('pulso'|'top'|'sienten'|'dicen'),
  focused(): FocusItem | null,
  userActive(): boolean,                      // hubo rueda/toque/tecla reciente
  setInsets({ top, bottom }),
  dispose()
}
FocusItem = { id, kind: 'pulse'|'trend'|'emotions'|'post', emotion: EmotionId, intensity: 0..1, why: string, line?: string, el: HTMLElement }
onFocus(item, { via: 'scroll'|'auto'|'tap' })      // ya estable ≥ 250 ms
onScroll({ top, max, v })                           // v: px/s con signo, suavizada
```

### 8.3 `simi-gaze.js` (Paquete C)

`createGaze() -> { lookAt(px, py, opts?), release(), nudge(pitch?), get active, frame(dt, W, H) }` como en el informe del avatar. `home.html` crea una instancia, la pasa a `createSentiment(simi, { onLayout, gaze })`, aplica `frame()` una vez por cuadro en el cálculo de yaw/pitch (sin romper el seguimiento del puntero en los demás paneles) y la libera si Sentiment no está abierto. `createSentiment` devuelve `{ open, close, toggle, slot, isOpen, docked }`.

### 8.4 Orquestador (`sentiment.js`)

`createSentiment(simi, { onLayout = () => {}, gaze = NOGAZE })`. Monta cabecera + columna izquierda + zona del celular; crea `createPhone` y `createFeed`; el director convierte `onFocus` en `actuate()` (Simi, color, reacciones, mirada) con las reglas de la sección 5; el modo automático usa `feed.items()` + `scrollToItem`. `open()` registra todo y `close()` libera TODO (feed, phone, fx, icono, timers, gaze).

## 9. Rendimiento, accesibilidad y respaldo

- Sin WebGL dentro de la pantalla. Contextos: avatar + iconos del inicio + icono de la cabecera.
- Rebanadas del grosor: ≤ 18; `will-change` solo en el contenedor del celular; la pantalla es una hoja plana.
- `prefers-reduced-motion`: pose fija, sin paralaje, sin reacciones flotantes, sin partículas, sin autoscroll; el resto funciona.
- Teclado: Tab llega a chips, pestañas, botones y enlaces; ↑/↓ con foco en el celular desplazan el feed; espacio pausa el modo automático. Roles: `feed`/`article` para las publicaciones, `tablist` para la barra inferior, `aria-live="polite"` en la placa de Simi.
- Contraste ≥ 4.5:1 en texto; objetivos táctiles ≥ 44 px.
- Sin imágenes → arte de respaldo; sin red → `sentimiento-demo.json`; sin WebGL no cambia nada (no se usa dentro del celular).
- `sw.js`: archivos nuevos en PRECACHE, `VERSION` al entero siguiente al de `origin/main`.

## 10. Verificación

- `node scripts/check-sentimiento.mjs` (y `--live`), más pruebas nuevas de imágenes y de `simi-gaze.js`.
- `git diff --stat origin/main` no debe listar los archivos prohibidos.
- Navegador a 1920×1080, 1366×768, 1024×768 y 390×844: celular recto y quieto, canto visible, interfaz centrada en lo visible, Simi a la izquierda mirándolo, scroll con rueda y modo automático, expresiones por elemento, abrir/cerrar repetido, consola limpia, Resumen intacto.
- Revisión independiente por dimensiones antes de dar por bueno.

## 11. Fuera de alcance

Voz en alto, consulta libre `?q=` en la interfaz, IA para clasificar, fuente de noticias con licencia (el RSS de Google es de uso no comercial), redes sociales reales.

## 12. Estado al cerrar

Lo construido sigue este spec; aquí va lo que cambió o se añadió al implementarlo y revisarlo, y lo que queda abierto. La descripción completa de la presentación está en `docs/sentiment.md`.

### Cambios respecto al spec

- **Contratos ampliados (sin romper los de arriba).** `phone.visible()` devuelve también `insetTop` e `insetBottom` (px de la propia pantalla que quedan fuera de la ventana). `createFeed` acepta `onRefresh`, devuelve además `setState('loading'|'error')` y `el`, y `scrollToItem` devuelve una promesa (`true` si llegó, `false` si se canceló). `FocusItem.line` trae la frase propia de un slide o del bloque de emociones. `createSentiment` devuelve `docked`. `createGaze` suma `active` y `lookAt` acepta ganancias y `lead`.
- **Variables del dock.** `home.html` publica además `--dock-d` y `--dock-cx` (diámetro y centro de Simi), y `dockLayout()` también rige con Sentiment abierto en horizontal; `sentimentSlot()` solo se usa en vertical o angosto. La mirada entra en el cálculo de yaw y pitch con un muelle propio para el asentimiento; sin objetivo todo queda idéntico al de antes (prueba en `check-gaze.mjs`).
- **Pose.** Se mantiene `rotateY(-8deg) rotateX(1.5deg)`. El canto derecho visible es de 16 px en reposo (el spec pedía >= 12) y no baja de 13.6 con el puntero en la esquina; se subió de 14 porque con el puntero en la esquina inferior derecha bajaba a 11.7. La matriz es exactamente vertical (sin `rotateZ`), pero la perspectiva hace converger las verticales: el borde izquierdo se desvía 0.5 a 0.7 grados en pantalla (hasta 1.1 con el puntero arriba). Se dejó como estaba por ser decisión del spec; poner `BASE.rx` en 0 lo elimina en reposo (ver `docs/sentiment.md`, límites).
- **Insets.** En modo sin marco el inset de arriba cuenta solo lo que la zona invade del área segura (`max(0, env(safe-area-inset-top) - top)`): la zona ya empieza bajo la cabecera, que descuenta el área segura. Antes se sumaba dos veces.
- **Escala de la interfaz.** `uiScale` se topa también por la altura (`h / 290`) para que en una zona baja y ancha (teléfono de lado) las barras no se coman el contenido.
- **Accesibilidad.** Anillo de foco de las filas del Top por dentro (la tarjeta recorta lo que sobresale) y con especificidad suficiente para ganar a `.sentiment :focus-visible`; `scroll-padding` en el feed para las barras flotantes y lo que queda fuera de la ventana; el foco de teclado sobrevive a la actualización de datos; barra de pestañas de al menos 56 px de alto.
- **Robustez del feed.** Los desplazamientos suaves se cancelan al reconstruir el feed y se abortan si su elemento ya no está en el documento (también al cambiar el filtro); la pastilla En vivo de dentro del celular avanza su "hace N min" cada 15 s; al reanudar el recorrido (y tras actualizar datos) sigue desde donde quedó la persona, incluido el caso de tocar una emoción, que enfoca un elemento sintético.
- **Servidor e imágenes.** Una respuesta incompleta (`stale` o `sources.images` distinto de `ok`) lleva `max-age=30, s-maxage=60` y el núcleo la guarda 2 minutos (`PARTIAL_TTL_MS`); una nota cuya página agota su plazo (compartido con el paso de Google) se recuerda **5 minutos**, no 30 (los 403 siguen en 30). Ninguno de los dos puntos estaba en la sección 7.
- **Archivos.** `web/sentiment-3d.js` se eliminó y salió del `PRECACHE`; `sw.js` queda en `simi-v76` (`main` tiene v75). `sentiment-fx.js` e `icon3d.js` se conservan. Pruebas nuevas: `check-sentiment-feed.mjs` (31 grupos) y `check-gaze.mjs` (24); `check-sentimiento.mjs` pasó a 82 grupos.

### Verificado

`node --check` de todo lo tocado y las tres suites pasando (82/82 grupos con 2 228 comprobaciones, 31/31 con 1 429 y 24/24 con 40 656). En el navegador integrado a 1920x1080, 1366x768, 1024x768 y 390x844: celular recto y quieto, canto visible, interfaz dentro de la parte visible, Simi a la izquierda mirando el celular, scroll con rueda, modo automático (recorrido, pausa y reanudación), expresiones por elemento, abrir y cerrar 5 veces sin fugas, sin red (demo) y sin imágenes, movimiento reducido (emulado por JS), Resumen y los demás paneles intactos. Los archivos prohibidos no tienen diff contra `origin/main`.

### Abierto

- Sin probar con GPU real ni a 60 fps (el panel integrado corría a ~1 fps), sin táctil real, sin el área segura de un iPhone real (el cálculo se probó forzando el valor) y sin Netlify con Node 20.
- Teléfono de lado (< 900 px de ancho y apaisado): usable pero apretado.
- Validar con legal el uso no comercial del RSS de Google y la muestra de imágenes de los medios; el endpoint interno de Google para resolver enlaces puede romperse (hay cortacircuitos).
- El cliente no reintenta una vez ante `sources.images: 'partial'`; la cabecera del feed duplica a la de la columna de Simi; `sentiment.css` usa `@import` en cadena.
- Sin commit ni push: el trabajo está en el árbol de `feature/sentiment-phone`.
