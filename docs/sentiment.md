# Sentiment: la sala de emociones de Dr. Simi

Sección nueva para una **pantalla grande** (16:9: sala de juntas, pared de una sucursal). Muestra qué se dice y qué se siente en línea sobre **Dr. Simi** y **Farmacias Similares**, el top de búsquedas de México, y pone a la carita 3D de Simi a **actuar la emoción** de lo que aparece. Es una propuesta construida, no un producto cerrado: ver "Límites y siguientes pasos".

El diseño y las decisiones están en `docs/superpowers/specs/2026-10-26-sentiment-design.md`; aquí va cómo funciona lo que quedó construido.

---

## 1. Dónde vive

| Pieza | Archivo |
|---|---|
| Acceso | 5º icono del inicio Asistente (su icono 3D **cambia de carita**), burbuja rosa del menú orbital, `home.html?open=sentiment` |
| Panel (DOM, pasarela, director de emociones) | `web/sentiment.js` |
| Estilos | `web/sentiment.css` |
| Datos del cliente (emociones, carga con respaldo, armado de la pasarela) | `web/sentiment-data.js` |
| Componentes WebGL (orbe de plasma, columnas de vidrio) | `web/sentiment-3d.js` |
| Partículas 2D por emoción | `web/sentiment-fx.js` |
| Icono 3D que cambia de forma | `web/icon3d.js` (opciones `names`, `colors`, `every` y `setFace`) |
| API | `netlify/functions/sentimiento.mjs` y `netlify/functions/lib/sentimiento-core.mjs`; en local, la ruta de `web/serve.js` |
| Foto de respaldo sin conexión | `web/map/sentimiento-demo.json` (la genera `scripts/build-sentiment-demo.mjs`) |
| Pruebas | `scripts/check-sentimiento.mjs` (`--live` pide Google de verdad) |

---

## 2. Qué se ve

Pantalla completa por debajo del canvas de Simi (z 29 contra 30), como el inicio Asistente: Simi se dibuja en su hueco de la izquierda y todo lo demás son tarjetas de cristal que se inclinan hacia el puntero.

1. **Simi y su placa.** El hueco ocupa toda la columna izquierda para que la cara sea enorme. Debajo, la placa "Simi se siente" con la emoción en grande, su intensidad y el titular que la provoca. El color de esa emoción se derrama como ambiente por toda la pantalla (variable `--emo`, que se anima).
2. **Pasarela ("Lo que se dice").** Cartas de titulares en perspectiva 3D. La del centro es grande; las vecinas se ven de perfil. Avanza sola cada 8 s (hay barra de avance); tocar una carta, las flechas, los puntos o ←/→ la pausan 20 s. Filtros: Todo, Dr. Simi, Similares, Sector.
3. **Top de búsquedas.** Tendencias diarias de México, cada una con la esfera de su ánimo, una barra de volumen y la etiqueta "Salud · Simi" cuando se relaciona con el negocio. La fila activa rota sola y se expande con la nota que la explica.
4. **Pulso.** Un orbe de plasma por tema. Su color y agitación salen del sentimiento neto; siete satélites orbitan y su tamaño es la parte de titulares de cada emoción. Cifra grande, etiqueta, variación contra el periodo anterior y minigráfica de 14 días. Tocar un orbe filtra todo por ese tema.
5. **Qué sienten.** Siete columnas de vidrio (una por emoción) con tapa redonda que crecen con muelle; la dominante late. Tocar una hace que Simi la actúe.
6. **Cabecera.** Icono 3D propio que cambia de carita y de color con la emoción, indicador En vivo / Datos de ejemplo, pausa de la pasarela, actualizar y cerrar.

### Simi cambia de expresión sola

Cada carta que llega al centro de la pasarela (y cada columna, orbe o búsqueda que se toca) llama a `actuate(emoción)`: Simi pone la cara, dice una frase corta moviendo la boca, cambia el color del ambiente, lanza partículas, el icono del encabezado cambia de carita y la columna correspondiente se enciende. El orden de la pasarela intercala emociones para que la cara cambie en cada carta.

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

Al abrir, Simi saluda según el ánimo general de las dos marcas y después arranca la pasarela.

---

## 3. Datos

Todo sale de `GET /api/sentimiento` (contrato completo en el spec). Si no responde, el cliente usa `web/map/sentimiento-demo.json` y la cabecera dice **Datos de ejemplo** con la fecha del corte.

| Fuente | Qué aporta | Notas |
|---|---|---|
| Google Noticias (RSS de búsqueda, últimos 30 días, `es-419` / México) | Titulares de "Dr. Simi", "Farmacias Similares" y del sector de farmacias | Sin clave ni CORS: se consulta desde el servidor |
| Google Tendencias (RSS diario de México) | Top de búsquedas con tráfico aproximado y notas asociadas | Son las tendencias de **todo México**, no las de la marca |

**Sentimiento neto** = % de titulares positivos − % de negativos, sobre todos los titulares (los neutrales cuentan en la base). Va de −100 a +100. Cada titular se lee con un léxico en español (palabras y raíces con polaridad, emoción y peso; negaciones e intensificadores). Es una lectura automática de **titulares**, no de conversaciones ni de una encuesta, y la pantalla lo dice en el pie.

Reglas que se respetan (las mismas del contrato de Resumen): un dato ausente es `null` y se pinta "—"; la base de cada cifra se muestra ("51 titulares"); nada se inventa.

Dos detalles de lectura: el filtro **Todo** suma los tres temas, así que una nota que cae en varios (por ejemplo una que menciona a Dr. Simi y a Farmacias Similares) cuenta en cada uno en las columnas y en la base; en cambio la pasarela muestra cada nota una sola vez, con el tema más específico. Y si un refresco automático falla, la sala conserva los datos en vivo que ya tenía en lugar de volver a la foto de ejemplo.

### Servidor

- Caché en memoria de 15 minutos; encabezados `Cache-Control: public, max-age=120, s-maxage=900, stale-while-revalidate=3600` (una copia vieja usa `max-age=30, s-maxage=60`; los errores, `no-store`).
- Si Google falla y hay una copia (de menos de 24 h), se sirve marcada `stale: true`; si no hay nada, 502 y el cliente cae al respaldo. Una ráfaga de visitas pide a Google una sola vez.
- `?q=término` analiza un tema libre (2 a 60 caracteres limpios; 400 si no). Tiene su propia caché de 10 consultas y un tope de 5 consultas nuevas a Google por minuto y por instancia (429 con `Retry-After`); la lectura principal nunca se expulsa. La interfaz todavía no usa este parámetro.
- El host de Google es fijo en el código; la consulta solo viaja dentro de `encodeURIComponent`. Las redirecciones se tratan como error, el cuerpo se corta a 3 MB y los enlaces solo se aceptan `http(s)`.
- Google devuelve entre ~35 y ~65 titulares por consulta y la cifra cambia con el rato: `n` es lo que llegó, no un total. Por eso el neto de un tema chico (el sector) puede variar entre lecturas.

### Léxico y pruebas

El léxico tiene unas mil formas (palabras, raíces con prefijo y frases) calibradas contra unos 175 titulares reales: normaliza sin acentos, las marcas y los nombres propios que se parecen a palabras con carga (Fundación, Mejoral, Hermosillo…) puntúan cero, las negaciones invierten lo que sigue hasta 3 palabras ("sin casos de dengue" es positivo) y los signos de exclamación y las mayúsculas suman intensidad. Contra una muestra etiquetada a mano acierta ≈ 89 % en polaridad y ≈ 86 % en emoción. `node scripts/check-sentimiento.mjs` corre 46 grupos de pruebas (1 093 comprobaciones) sin red; con `--live` también pide a Google.

---

## 4. Robustez

- **Sin WebGL**: los orbes se vuelven esferas CSS y las columnas, barras CSS con degradado.
- **Sin datos**: respaldo demo; sin respaldo, mensaje claro y botón de actualizar.
- **`prefers-reduced-motion`**: sin partículas, sin autoavance, sin rebotes ni inclinación.
- **Vertical y móvil**: una columna con Simi arriba y las tarjetas debajo con desplazamiento.
- **Enlaces**: solo `https`, con `rel="noopener noreferrer"`; todo el texto de fuera se pinta con `textContent`.
- **Cerrar y abrir**: se destruyen los contextos WebGL (`forceContextLoss`), los temporizadores y el DOM; la sala se actualiza sola cada 10 minutos mientras está abierta.
- **PWA**: `sw.js` sube a `simi-v56` y precarga los archivos nuevos; `/api/*` no se guarda en caché del service worker. Otras ramas también suben esa versión (al escribir esto `main` iba en `simi-v55`): al integrar, hay que dejarla en el entero siguiente al de `main`.

---

## 5. Límites y siguientes pasos

1. **Condiciones de uso de Google.** El RSS de Google Noticias declara en su propio encabezado que es "solo para un lector de noticias personal, uso no comercial". Para una pantalla corporativa en producción conviene una fuente con licencia (por ejemplo una API de noticias de pago, GDELT con volumen acordado o un proveedor de escucha social). Todo el análisis vive detrás de `/api/sentimiento`, así que cambiar la fuente no toca la interfaz.
2. **Solo titulares, sin redes sociales.** Reddit y Bluesky bloquean el acceso anónimo (403) y X, Facebook, Instagram y TikTok no tienen API abierta. Una fuente social requiere cuenta de pago o permiso explícito.
3. **Léxico, no IA.** Funciona sin costo y es predecible, pero no entiende ironía ni contexto. Con `ANTHROPIC_API_KEY` se puede clasificar cada titular con el modelo y dejar el léxico como respaldo.
4. **Sin serie histórica propia.** La tendencia de 14 días sale de las fechas de los titulares; para meses hace falta guardar la lectura diaria.
5. **Voz.** Simi mueve la boca pero no habla en voz alta; `speechSynthesis` leería el titular si se quiere.
6. **Consulta libre.** La API ya acepta `?q=`; falta el campo en la interfaz ("pregúntale a Simi").
