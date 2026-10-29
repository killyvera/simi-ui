# Sentiment: la red social de Dr. Simi en un celular 3D

Sección para una **pantalla grande** (16:9: sala de juntas, pared de una sucursal). Muestra qué se dice y qué se siente en línea sobre **Dr. Simi** y **Farmacias Similares**, y el top de búsquedas de México, dentro de una red social ficticia en un **celular 3D gigante**, mientras la carita 3D de Simi, a la derecha, lo mira y **reacciona en tiempo real** a lo que se enfoca. Es una propuesta construida, no un producto cerrado: ver "Límites y siguientes pasos".

El diseño y las decisiones están en `docs/superpowers/specs/2026-10-26-sentiment-phone-design.md` (su última sección, "Estado al cerrar", dice qué cambió respecto al spec). La presentación anterior en "sala" (`2026-10-26-sentiment-design.md`) queda como antecedente: los datos, el léxico y las emociones se conservan. Aquí va cómo funciona lo que quedó construido.

Tres reglas del usuario gobiernan la sección y se respetan en el código:

1. **Solo cambia Sentiment.** Resumen y lo compartido (`deck.js`, `deck.css`, `summary.css`, `report-*.js`, `chat.js`, `strategies.js`) no se tocan: el estilo de la carta 3D de Resumen se copió a clases propias (`sn-phone-*`).
2. **Simi se ve siempre**, a la derecha, grande, mirando el celular.
3. **El celular está recto y casi quieto**: pose fija de tres cuartos muy leve, sin giro lateral ni balanceo en reposo.

---

## 1. Dónde vive

| Pieza | Archivo |
|---|---|
| Acceso | 5º icono del inicio Asistente (su icono 3D **cambia de carita**), burbuja rosa del menú orbital, `home.html?open=sentiment` |
| Orquestador: columna de Simi, placa, director de emociones, modo automático, reacciones | `web/sentiment.js` y `web/sentiment.css` |
| Celular 3D (caratula CSS con pantalla DOM real; cuerpo de titanio extruido desde un SVG en three.js, en un canvas detrás) | `web/sentiment-phone.js` y `web/sentiment-phone.css` |
| La app dentro del celular (Pulso, Top, Qué sienten, Lo que se dice) | `web/sentiment-feed.js` y `web/sentiment-feed.css` |
| Datos del cliente (emociones, carga con respaldo, armado de slides, filas y publicaciones, arte de respaldo) | `web/sentiment-data.js` |
| Mirada de Simi (puro, sin DOM) | `web/simi-gaze.js`; `web/home.html` la aplica una vez por cuadro |
| Partículas 2D por emoción | `web/sentiment-fx.js` |
| Icono 3D que cambia de forma | `web/icon3d.js` (opciones `names`, `colors`, `every` y `setFace`) |
| API | `netlify/functions/sentimiento.mjs` y `netlify/functions/lib/sentimiento-core.mjs`; en local, la ruta de `web/serve.js` |
| Foto de respaldo sin conexión | `web/map/sentimiento-demo.json` (la genera `scripts/build-sentiment-demo.mjs`) |
| Pruebas | `scripts/check-sentimiento.mjs` (`--live` pide Google de verdad), `scripts/check-sentiment-feed.mjs` y `scripts/check-gaze.mjs` |
| PWA | `web/sw.js`: los archivos nuevos van en `PRECACHE` y `VERSION` es `simi-v76` (`main` tiene v75) |

`web/sentiment-3d.js` (la sala WebGL anterior) se eliminó: nada la usa y salió del `PRECACHE`.

---

## 2. Qué se ve

Pantalla completa por debajo del canvas de Simi (z 29 contra 30). En horizontal (ancho >= alto y >= 900 px) la composición es la de la propuesta: cifras a la izquierda (% positivo y menciones) y, como grupo centrado en la pantalla, el celular y Simi pegados (hueco de 3 % del lado menor; en pantallas angostas el grupo se corre a la derecha de las cifras y el celular se achica), la burbuja de Simi debajo de ella y la tarjeta "Explorar esta nota" abajo a la derecha. Por ahora no hay barra para preguntarle a Simi desde aquí (se quitó a propósito; la de la pantalla de inicio sigue). El hueco de Simi lo mide `sentiment.slot()` y `home.html` la coloca ahí. El celular se arrastra por su marco (la pantalla sigue siendo de la app). En vertical o angosto no hay marco: franja de Simi arriba y la app a pantalla completa debajo, con la misma app y el mismo director.

1. **Simi y su placa.** A la derecha, grande (cerca del 42 % del alto a 1080p), girada hacia el celular con `simi-gaze.js` (con ganancia de giro propia, `GAZE` en `sentiment.js`, porque al estar pegada al celular la ganancia normal apenas la voltearía): ignora el puntero mientras Sentiment está abierto y lo retoma al cerrar. Debajo, la placa "Simi se siente" con la emoción, su intensidad y la frase como burbuja (`aria-live`). El color de la emoción se derrama como ambiente (`--emo`, animado) y suben reacciones flotantes del canto del celular hacia ella.
2. **El celular.** Recto y casi quieto: pose fija `rotateY(-8deg) rotateX(1.5deg)` sin `rotateZ`, perspectiva 1400 px y sin balanceo en reposo (con el puntero quieto la pose no cambia nada). Solo el puntero lo mueve +-1.5 grados con un muelle amortiguado y el scroll lo cabecea 0.6 grados como máximo; el bucle de animación se apaga solo en cuanto todo está quieto. Mide 84.5 % del lado menor de la ventana (cabe completo, un poco por encima del centro) con proporción 9:19.5 ensanchada un 7 % (`ASPECT` en `sentiment-phone.js`; la app escala con el ancho, así que todo crece parejo) y su canto derecho se ve unos 16 px (13.6 como mínimo con el puntero en la esquina). El grosor son 14 rebanadas `translateZ`; el mazo de dos placas asoma por el lado de Simi y la sombra es larga, como en Resumen. No hay WebGL dentro de la pantalla.
3. **La app (Sentiment).** Barra de estado, cabecera, historias (un anillo por tema y uno para Tendencias) y, en este orden: **Pulso** (carrusel con `scroll-snap`, un slide por tema con neto, variación y minigráfica de 14 días), **Top de búsquedas** (filas que se expanden con la nota y su imagen), **Qué sienten** (las siete emociones como reacciones) y **Lo que se dice** (chips de filtro y publicaciones con la imagen de la nota o arte de respaldo). Barra de pestañas inferior que sigue el scroll.
4. **Cabecera de la columna.** Icono 3D propio que cambia de carita y de color con la emoción, indicador En vivo / Datos de ejemplo y cerrar (los botones de pausar y actualizar se quitaron: los datos se refrescan solos cada 10 min y el recorrido se pausa con la barra espaciadora o tocando el celular). La pastilla de dentro del celular repite el estado de los datos y avanza igual ("hace N min" se refresca cada 15 s).

### Interfaz centrada en lo visible

El celular es más alto que la ventana, así que el centro de su pantalla no es el centro de lo que se ve. `createPhone` proyecta las esquinas de la pantalla con la misma matemática del navegador (`DOMMatrix`) y calcula `visible()` (la parte dentro de la ventana) y cuánto de la pantalla queda fuera arriba y abajo (`insetTop`, `insetBottom`, con un margen de 8 px o el 0.8 % del alto, el mayor). Esos insets llegan como `--vis-top` y `--vis-bottom`; la app los usa para poner la barra de estado y la de pestañas dentro de la ventana y para decidir qué elemento está "al centro". Con la ventana a 1080p son 98 y 111 px; a 768 de alto, 70 y 76.

En modo sin marco (vertical o angosto) la zona del celular empieza bajo la cabecera y la franja de Simi, que ya descuentan el área segura del dispositivo (notch, barra de gestos): el inset de arriba solo cuenta lo que la zona invade del área segura (`max(0, env(safe-area-inset-top) - top)`), así que no se suma dos veces. El de abajo sí cuenta completo cuando la zona llega al borde.

### Escala de la interfaz

`uiScale(w, h)`: 1 unidad = 1 px de un celular de 390 px de ancho. En pantallas planas y anchas se topa en 1.6; además se topa en `h / 290` para que, en una zona baja y ancha (un teléfono de lado, 844x390), la barra de estado y la de pestañas (unas 130 unidades) no se coman la altura. Los textos y los objetivos táctiles tienen mínimos en px (11 a 15 px; 44 px), así que no se encogen con la escala.

### Simi reacciona al scroll

El elemento más cercano al centro de la parte visible del celular, estable 250 ms, dirige a Simi (`actuate(emoción)`): pone la cara, dice una frase corta moviendo la boca, cambia el color del ambiente, lanza partículas y reacciones, asiente al fijarse y mira a la altura del elemento. Reglas de ritmo: con el scroll por encima de 1500 px/s solo mira (al frenar, actúa); mínimo 1800 ms entre frases; el mismo elemento no repite su frase (salvo que lo toquen); un toque sobre algo actúa de inmediato. Al abrir, Simi saluda según el ánimo general de las dos marcas y empieza el recorrido.

| Emoción | Expresión de Simi | Clima de partículas |
|---|---|---|
| Alegría | `feliz` | confeti dorado |
| Confianza | `guino` | anillos que se expanden |
| Sorpresa | `sorpresa` | destellos radiales |
| Tristeza | `triste` | gotas que caen |
| Miedo | `miedo` | parpadeo y viñeta violeta |
| Enojo | `enojado` | brasas y viñeta roja |
| Asco | `asco` | burbujas verdes |
| Neutral | `pensativo` | polvo lento |

### La mirada (`simi-gaze.js`)

`createGaze()` devuelve `lookAt(x, y, opts)`, `release()`, `nudge(pitch)`, `active` y `frame(dt, W, H)`. `home.html` llama a `frame()` una vez por cuadro: si devuelve un objetivo, Simi gira hacia ese punto (con el muelle propio del asentimiento); si devuelve `null`, el seguimiento del puntero es idéntico al de antes (lo prueba `check-gaze.mjs` ejecutando el bloque de `home.html` tal cual). Sentiment fija la mirada al centro visible del celular, la sube y baja con la posición del scroll (un poco por delante del movimiento) y la libera al cerrar; `home.html` además la suelta si la sección ya no está abierta. Con `prefers-reduced-motion` conserva el giro, pero sin asentimiento ni adelanto.

### Modo automático

Activado por defecto (no con `prefers-reduced-motion`): la app abre en **Lo que se dice** con el filtro **Dr. Simi** y el recorrido empieza por esas publicaciones (al terminar vuelve arriba y sigue por Pulso, Top y Qué sienten); recorre la app elemento por elemento con un desplazamiento suave con aceleración (slides ~5 s, filas del Top ~3.8 s, Qué sienten ~6.5 s, publicaciones ~7 s) y al final vuelve arriba. Una rueda, un toque, una tecla o el foco de teclado sobre el celular lo pausan (el cuerpo de la sección se marca `is-held`) y se reanuda a los 20 s sin actividad **desde donde quedó la persona**, no desde donde lo dejó el automático (`syncIdx`: incluye el caso de tocar una emoción, que enfoca un elemento sintético que en la lista es el bloque "Qué sienten"). La barra espaciadora lo alterna. Los datos se actualizan cada 10 min sin perder el lugar: al reconstruir, la misma publicación queda donde estaba, el slide y la fila abierta también, los desplazamientos en curso se cancelan (apuntaban a nodos que ya no existen) y el foco de teclado vuelve al elemento equivalente.

---

## 3. Datos

Todo sale de `GET /api/sentimiento` (contrato completo en el spec). Si no responde, el cliente usa `web/map/sentimiento-demo.json` y la cabecera dice **Datos de ejemplo** con la fecha del corte.

| Fuente | Qué aporta | Notas |
|---|---|---|
| Google Noticias (RSS de búsqueda, últimos 30 días, `es-419` / México) | Titulares de "Dr. Simi", "Farmacias Similares" y del sector de farmacias | Sin clave ni CORS: se consulta desde el servidor |
| Google Tendencias (RSS diario de México) | Top de búsquedas con tráfico aproximado y notas asociadas | Son las tendencias de **todo México**, no las de la marca |

**Sentimiento neto** = % de titulares positivos − % de negativos, sobre todos los titulares (los neutrales cuentan en la base). Va de −100 a +100. Cada titular se lee con un léxico en español (palabras y raíces con polaridad, emoción y peso; negaciones e intensificadores). Es una lectura automática de **titulares**, no de conversaciones ni de una encuesta, y la pantalla lo dice en el pie.

Reglas que se respetan (las mismas del contrato de Resumen): un dato ausente es `null` y se pinta "—"; la base de cada cifra se muestra ("51 titulares"); nada se inventa.

Dos detalles de lectura: el filtro **Todo** suma los tres temas, así que una nota que cae en varios (por ejemplo una que menciona a Dr. Simi y a Farmacias Similares) cuenta en cada uno en las columnas y en la base; en cambio la lista de publicaciones muestra cada nota una sola vez, con el tema más específico. Y si un refresco automático falla, la sección conserva los datos en vivo que ya tenía en lugar de volver a la foto de ejemplo.

### Servidor

- **Caché en memoria**: 15 minutos para una respuesta completa. Lo incompleto se guarda **2 minutos** (`PARTIAL_TTL_MS`) para reintentar pronto: algún tema o las tendencias fallaron, algo vino vacío, o las imágenes quedaron pendientes (`retry`: plazo agotado, cortacircuitos abierto, `sources.images` distinto de `ok`).
- **Cabeceras** (`netlify/functions/sentimiento.mjs`; `web/serve.js` hace lo mismo con tiempos más cortos para desarrollar): una respuesta completa lleva `Cache-Control: public, max-age=120, s-maxage=900, stale-while-revalidate=3600`; una **incompleta** (copia `stale: true`, o `sources.images` distinto de `ok`: `partial`, `error` o `skipped`) lleva `max-age=30, s-maxage=60` para que el CDN no la sostenga 15 minutos; los errores, `no-store`.
- Si Google falla y hay una copia (de menos de 24 h), se sirve marcada `stale: true`; si no hay nada, 502 y el cliente cae al respaldo. Una ráfaga de visitas pide a Google una sola vez.
- `?q=término` analiza un tema libre (2 a 60 caracteres limpios; 400 si no). Tiene su propia caché de 10 consultas y un tope de 5 consultas nuevas a Google por minuto y por instancia (429 con `Retry-After`); la lectura principal nunca se expulsa. La interfaz todavía no usa este parámetro.
- El host de Google es fijo en el código; la consulta solo viaja dentro de `encodeURIComponent`. Las redirecciones del RSS se tratan como error, el cuerpo se corta a 3 MB y los enlaces solo se aceptan `http(s)`.
- Google devuelve entre ~35 y ~65 titulares por consulta y la cifra cambia con el rato: `n` es lo que llegó, no un total. Por eso el neto de un tema chico (el sector) puede variar entre lecturas.

### Léxico y pruebas

El léxico tiene unas mil formas (palabras, raíces con prefijo y frases) calibradas contra unos 175 titulares reales: normaliza sin acentos, las marcas y los nombres propios que se parecen a palabras con carga (Fundación, Mejoral, Hermosillo…) puntúan cero, las negaciones invierten lo que sigue hasta 3 palabras ("sin casos de dengue" es positivo) y los signos de exclamación y las mayúsculas suman intensidad. Contra una muestra etiquetada a mano acierta ≈ 89 % en polaridad y ≈ 86 % en emoción.

### Imágenes de las notas

**Pipeline en el servidor.** Para cada nota de Google: (1) se resuelve el enlace a la URL real del medio con la llamada interna `batchexecute` de Google (sin documentar, con firma que se lee del final de una página de ~600 KB); (2) se lee la página del medio **solo hasta `</head>`** (o 300 KB) con `safeGet`, una petición anti-SSRF (solo IP públicas, puertos 80 y 443, DNS comprobado, redirecciones revalidadas una a una, tope de bytes y de tiempo); (3) se elige la imagen: `og:image` (con su ancho y alto), `twitter:image`, `image_src` o JSON-LD, descartando logos, íconos, imágenes menores de 300x150 y la que se repite en 3 o más notas (es la genérica del sitio). Hasta 12 notas por tema, 12 trabajadores compartidos entre consultas, plazo total de 4.5 s (y de 9 s para toda la petición, RSS incluido: la función de Netlify corta a los ~10 s), máximo 2.5 s por nota y las más nuevas primero. **Las imágenes nunca bloquean ni rompen la respuesta**: lo que no alcanzó va con `image: null`.

**Cachés por nota** (LRU de 500): 24 h con imagen; **30 min** si no hubo imagen (403 del medio, sin metadatos); **5 min** si falló el paso de Google o si la página agotó su plazo (el plazo de 2.5 s es uno solo para Google y para la página, así que un Google lento puede dejar a la página sin tiempo: eso es lentitud de ese momento, no que el medio bloquee, y se reintenta pronto en lugar de a los 30 min). **Cortacircuitos**: 5 fallos seguidos del paso de Google (no cuentan los tiempos agotados) lo apagan 5 minutos y `sources.images` pasa a `skipped`.

**Contrato.** Campos nuevos, todos opcionales (`null` si no hay): `Headline.image` (`url`, `width`, `height`, `source` y `credit`), `Headline.host` (dominio del medio sin `www`, para el logo), `Headline.canonical` (la URL real), `Trend.news[].image` y `host`, y en la raíz `sources.images` (`ok`, `partial`, `error` o `skipped`) e `imagesMeta` (`enriched`, `total`, `ms`). La versión del contrato sigue en 1.

**En el cliente.** Las imágenes se piden con `referrerpolicy="no-referrer"`, `loading="lazy"` y solo si son `https` de un host público (`safeUrl`); se quitan si no cargan o si son un pixel de seguimiento (menos de 24 px). Debajo de cada imagen va siempre el **arte de respaldo**: degradado de la emoción (con ángulo y brillo que dependen de la nota, para que dos publicaciones no se vean iguales), su icono y el logo del medio; si la imagen falla o tarda, se ve ese arte. Las miniaturas del Top usan la `picture` de Google Tendencias.

**Derechos y terceros (límites a tener presentes).**
- **Las imágenes pertenecen a sus medios y la app solo las enlaza**: no se descargan, no se guardan y no se pasan por un proxy; cada navegador las pide directo al medio. Se muestra el crédito cuando la página lo trae y el pie de la app lo dice. Mostrar fotos de terceros en una pantalla corporativa puede requerir permiso o licencia: es una decisión legal, no técnica.
- **Quién ve a quién.** Al pintar una nota, el navegador de la persona contacta al servidor del medio (su IP queda en sus registros) y, para el logo, a `google.com/s2/favicons`. Ese tráfico no pasa por Dr. Simi. Y el servidor de Dr. Simi lee páginas de medios con el agente `SimiSentiment/1.0`; no consulta `robots.txt`.
- **Endpoint sin documentar.** El paso de Google puede cambiar sin aviso (ya cambió una vez): por eso hay cortacircuitos y la respuesta degrada a "sin foto".
- Conviene medir `sources.images` e `imagesMeta` tras el primer despliegue: la tasa de bloqueo por IP de centro de datos puede ser mayor que la de una red de oficina (en pruebas locales, 31 de 36 notas con imagen).

---

## 4. Robustez y reglas

- **Sin datos**: respaldo demo; sin respaldo, mensaje claro y botón de reintentar. **Sin imágenes**: arte de respaldo. **502 o red caída**: la sección se pinta con el demo ("Datos de ejemplo") sin errores de consola.
- **`prefers-reduced-motion`**: pose del celular fija, sin paralaje, sin partículas, sin reacciones flotantes y sin modo automático; las animaciones de entrada y los muelles de la app se desactivan; la mirada de Simi conserva el giro pero sin adelanto ni asentimiento. Todo lo demás funciona.
- **Vertical y móvil**: sin marco de celular, con Simi arriba y la app debajo.
- **Teclado y lectores de pantalla**: Tab llega a chips, pestañas, botones y enlaces; las flechas, Inicio, Fin y Re Pág/Av Pág desplazan el feed con suavidad si el foco está en él; la barra espaciadora pausa el modo automático. Roles: `feed` y `article` para las publicaciones, `tablist` en la barra inferior, `aria-live="polite"` en la placa. El anillo de foco de las filas del Top va por dentro de la fila (la tarjeta recorta lo que sobresale) y el feed reserva `scroll-padding` para las barras flotantes y la parte de la pantalla que queda fuera de la ventana: un elemento que Tab enfoca no se queda tapado por la barra de pestañas ni fuera de la ventana. Al actualizar los datos, el foco de teclado vuelve al elemento equivalente (misma publicación, fila, historia o emoción).
- **Enlaces**: solo `https`, con `rel="noopener noreferrer"`; todo el texto de fuera se pinta con `textContent`. Abrir una nota pausa el recorrido.
- **Desplazamientos programáticos**: se calculan en cada cuadro sobre el elemento destino; si ese elemento ya no está en el documento (se actualizaron los datos o cambió el filtro), el desplazamiento se aborta en lugar de arrastrar el feed hacia el principio.
- **Cerrar y abrir**: se liberan el feed, el celular, las partículas, el icono 3D (contexto WebGL), los temporizadores, los oyentes y la mirada (`gaze.release()`); Simi vuelve a neutro y a seguir el puntero. Probado con 5 ciclos: el DOM, los canvas y los oyentes vuelven a la línea base y cada apertura crea un contexto WebGL que el cierre libera.
- **PWA**: `sw.js` precarga los archivos nuevos; `/api/*` no se guarda en caché del service worker. Su `VERSION` debe quedar en el entero siguiente al de `main`.

---

## 5. Pruebas

| Comando | Qué cubre |
|---|---|
| `node scripts/check-sentimiento.mjs` | 82 grupos (más de 2 200 comprobaciones), sin red: léxico y emociones, RSS, contrato, cachés, límites, `safeGet` y SSRF, extracción de imágenes, pipeline completo con transporte falso, cortacircuitos y plazos. `--live` resuelve y lee notas reales de Google |
| `node scripts/check-sentiment-feed.mjs` | 31 grupos (más de 1 400 comprobaciones): URLs de fuera, modelo del feed (publicaciones, Top, Pulso, historias, emociones), arte de respaldo, elementos enfocables, elección del enfocado, puerta de 250 ms, easing, velocidad, alineación del scroll y `uiScale`. El dibujo (`createFeed`) no corre en Node |
| `node scripts/check-gaze.mjs` | 24 grupos (más de 40 000 comprobaciones): la mirada, el asentimiento, el movimiento reducido y el bloque de rotación de `home.html` ejecutado tal cual |
| `node --check` de cada archivo tocado | sintaxis |

Lo que **no** cubren los scripts (se probó a mano en el navegador integrado a 1920x1080, 1366x768, 1024x768 y 390x844): el celular recto y quieto, el canto visible, la interfaz dentro de la parte visible, el scroll con rueda y el modo automático, las expresiones por elemento, abrir y cerrar 5 veces sin fugas, la consola limpia y que Resumen y los demás paneles sigan igual.

---

## 6. Límites y siguientes pasos

1. **Condiciones de uso de Google.** El RSS de Google Noticias declara en su propio encabezado que es "solo para un lector de noticias personal, uso no comercial", y el paso que resuelve el enlace a la nota real es un endpoint interno sin documentar. Para una pantalla corporativa en producción conviene una fuente con licencia (por ejemplo una API de noticias de pago, GDELT con volumen acordado o un proveedor de escucha social). Todo el análisis vive detrás de `/api/sentimiento`, así que cambiar la fuente no toca la interfaz.
2. **Derechos de las imágenes.** Son de los medios y se muestran enlazadas, sin copia; aun así conviene validar con legal su uso en una pantalla corporativa y, si hace falta, quedarse solo con el arte de respaldo (basta pasar `images: false` a `getSentiment` en `sentimiento.mjs` y en `serve.js`: `sources.images` pasa a `skipped`).
3. **Solo titulares, sin redes sociales.** Reddit y Bluesky bloquean el acceso anónimo (403) y X, Facebook, Instagram y TikTok no tienen API abierta. Una fuente social requiere cuenta de pago o permiso explícito. "Red social" es solo el formato de la presentación.
4. **Léxico, no IA.** Funciona sin costo y es predecible, pero no entiende ironía ni contexto. Con `ANTHROPIC_API_KEY` se puede clasificar cada titular con el modelo y dejar el léxico como respaldo.
5. **Sin serie histórica propia.** La tendencia de 14 días sale de las fechas de los titulares; para meses hace falta guardar la lectura diaria.
6. **Verticalidad en pantalla.** La matriz del celular es exactamente vertical (no hay `rotateZ` y el eje largo no se inclina), pero con perspectiva el `rotateX(1.5deg)` hace converger las verticales: el borde izquierdo se desvía 0.5 a 0.7 grados de la vertical (unos 12 px en 1080 px de alto) y hasta 1.1 con el puntero en el borde superior. Es la convergencia normal de mirar una cosa alta desde un poco arriba. Si se exige vertical exacto en pantalla, basta poner `BASE.rx` en 0 en `sentiment-phone.js` (las verticales proyectadas quedan exactamente verticales en reposo).
7. **Teléfono de lado.** En horizontal con menos de 900 px de ancho (844x390) rige el modo apilado y la franja de Simi más la cabecera ocupan casi la mitad de la altura: la app se usa, pero apretada. Lo probado es 390x844 en vertical.
8. **Sin verificar en dispositivo real**: no se probó con una GPU real ni con la ventana a 60 fps (en el panel integrado la página corría a 1 fps, así que el muelle del celular y el ritmo de 1800 ms entre frases se verificaron por lógica y valores finales), ni táctil real (`touch-action` del celular y del feed, arrastre del carrusel), ni con el área segura de un iPhone (en el navegador `env()` vale 0; la cuenta de los insets se probó forzando el valor), ni en Netlify con Node 20 (solo Node 22 local).
9. **Voz.** Simi mueve la boca pero no habla en voz alta; `speechSynthesis` leería el titular si se quiere.
10. **Consulta libre.** La API ya acepta `?q=`; falta el campo en la interfaz ("pregúntale a Simi").
11. **Menores.** El cliente no reintenta una vez cuando ve `sources.images` en `partial`; la cabecera del feed (nombre y pastilla En vivo) repite la de la columna de Simi, con dos `role="status"`; `sentiment.css` importa `sentiment-phone.css` y `sentiment-feed.css` con `@import` (un viaje extra al cargar) en lugar de `<link>` en `home.html`.
