# Simi en video en el mapa (idle grabado en el navegador)

## Intencion y por que

Con el mapa abierto, Simi vive en la esquina inferior derecha. Animarla en 3D obliga a redibujar el lienzo WebGL `#stage`
(pantalla completa) en cada cuadro, y eso cuesta mucho con los vidrios del mapa: medido en el spike del 2026-11-20
(1417x707, mapa en reposo) **Simi 3D 40-42 fps, video WebM con alfa 56-60 fps, sin avatar 54-60 fps**. Desplazando el
mapa las tres opciones quedan parecidas (el mapa domina), asi que el video puede seguir sonando mientras el usuario usa
el mapa: Simi nunca se congela.

Objetivo: en el mapa, mientras Simi esta en reposo, mostrar un video en bucle de su animacion idle que sea **pixel a
pixel lo que pintaria el 3D** (misma camara, luces, pose, escala y posicion) y cambiar al modelo 3D, sin salto visible,
cuando haya interaccion o cambio de estado; al volver al reposo, regresar al video en el cuadro que toca.

## Metas

- Es una prueba **apagable**: una constante `AVATAR_VIDEO_ON_MAP` (en `ui-mode.js`, junto a `FOLLOW_POINTER`) en false deja
  todo como hoy (3D siempre; no se graba nada).
- Si el usuario arrastra a Simi en el mapa, pasa a 3D y se queda en 3D donde la deje mientras `user` no sea 0 (decision del
  usuario: el ahorro es solo mientras Simi este en su sitio del mapa).
- Solo en la seccion mapa (`mapCornerOnly()`: mapa abierto y ningun panel lateral).
- Video con transparencia, 60 fps, grabado **en el navegador del usuario** (decision del usuario) para su pantalla y tema.
- Cambio video <-> 3D sin salto: misma pose y mismo instante del ciclo.
- Si algo falla (sin MediaRecorder con alfa, grabacion fallida), todo sigue como hoy con el 3D.

## No metas

- Video para la home, paneles, Sentiment o la tarjeta Asistente.
- Pregrabar videos en el repositorio o herramientas externas (ffmpeg).
- Hablar o expresiones en video: eso siempre es 3D.
- Soporte de video en Safari (no reproduce WebM con alfa; la app ya es Chromium para la lente).

## Anti-metas (fracaso aunque funcione)

- Un salto visible de posicion, tamano, giro o brillo al cambiar.
- Un cuadro en blanco o un parpadeo (ni video ni 3D) durante el cambio.
- Que la grabacion se note: tirones en la home o en la entrada al mapa.
- Que Simi tarde en reaccionar al tocarla (el 3D debe aparecer en el mismo cuadro del toque).

## Hechos medidos que lo condicionan

- Pose en la esquina del mapa (`mapCornerTarget`, `home.js`): escala 0.46 x `AVATAR_SCALE_MIN` (0.75) = 0.345, fija
  (el pellizco no la cambia). Como el puntero ya no se sigue (`FOLLOW_POINTER = false`, `mouse` = 0), la mirada apunta al
  centro de la pantalla: yaw = clamp(-ax * 0.35, +-0.4) * rk + bias(-0.06), pitch = clamp(ay * 0.2, +-0.25) * rk, con
  `rk` = 0.6 en el tema Espacio (casco). Ejemplos: 1417x707 yaw -20 grados, pitch -8.4, radio de cara 51 px;
  1920x1080 -19.7 / -8.3 / 78 px; 1080x1920 -18.1 / -9.3 / 78 px. Todo depende del tamano de ventana.
- La camara es fija (fov 35, o mas en vertical; `stage.js`); Simi se coloca con `camera.setViewOffset` (lens shift).
- Ciclo `idle`: 2.000 s. La flotacion hoy es `sin(t * 1.3)` (periodo ~4.83 s), no empata con el ciclo.
- MediaRecorder `video/webm;codecs=vp9` desde `canvas.captureStream(0)` conserva el alfa en Chromium (verificado:
  borde alfa 0, cara 255). 320 px, 2 s, 60 fps, 2.5 Mbps = 452 KB.
- Bigote, pelitos y orejas (`simi-springs.js`) no son repetibles: pueden diferir unos pixeles en el cambio. Aceptado.

## Enfoques considerados

- **A. Grabar en el navegador del usuario (elegido).** Se graba una vez por (ancho, alto, DPR, tema, version) y se guarda
  en IndexedDB. Empata por construccion en cualquier pantalla y con el casco; sin archivos que mantener al cambiar el
  modelo. Costo: ~4 s de trabajo en segundo plano la primera vez; mientras no exista, se usa el 3D.
- B. Videos pregrabados en el repo por tamanos fijos, escalados por CSS. Disponibles al instante, pero el empate seria
  aproximado (la pose cambia con el tamano) y exigiria regenerarlos y una herramienta extra. Descartado.

## Diseno

### Modulo nuevo `web/simi-video.js`

Encapsula grabacion, cache, reproduccion y sincronia. `home.js` lo crea con lo que ya tiene (renderer, scene, camera,
simi, funciones de pose) y lo consulta en el bucle.

### 1. Clave y cache

Clave: `${innerWidth}x${innerHeight}@${dpr}/${theme === 'space' ? 'casco-' + modoResuelto : 'sin'}/v${VERSION}` (con casco el
modo claro/oscuro cambia la galaxia del visor: `helmet.js` la redibuja en `onModeChange`) donde VERSION sube a mano
cuando cambian modelo, materiales, luces o pose del mapa (constante en el modulo). IndexedDB `simi-video`, almacen
`clips`: `{ key, blob, box: {x, y, w, h} (px CSS), loop: 4, bornAt }`. Se guardan como mucho 4 claves (la mas vieja sale).

### 2. Que se graba (la regla del empate)

- Bucle de **4 s** = dos ciclos idle. En el mapa la flotacion pasa a periodo 4 s (`sin(t * 2PI / 4)`), tanto en el 3D
  como en la grabacion; fuera del mapa sigue `sin(t * 1.3)`. Reloj comun `cycleT` (s) que avanzan el 3D y la grabacion.
  Al entrar o salir del mapa la flotacion pasa de una formula a otra mezclando ambas en 0.6 s (Simi ya se esta moviendo a
  la esquina; sin mezcla saltaria hasta 0.08 x escala). *(decision del disenador)*
- Casco (tema Espacio): `helmet.js` lleva su propio reloj (pulsos `sin(time*2.6)`, `sin(time*1.7+..)` y la galaxia que se
  desliza con `uTime*0.006`). En el mapa el casco toma el tiempo de `cycleT`: los pulsos usan frecuencias multiplo de
  2PI/4 (2.6 -> 2PI*2/4 = 3.14; 1.7 -> 2PI/4 = 1.57) y la galaxia queda quieta. Fuera del mapa, como hoy.
  `helmet.update` gana un parametro opcional de tiempo para esto. *(decision del disenador)*
- Pose: la de reposo en la esquina, calculada con las MISMAS funciones de `home.js` (`target()` con el mapa abierto, mismo
  `half()`, mismo calculo de yaw/pitch con `mouse` = 0 y `rk` del tema), sin `user`, `vel` ni `mom`.
- Recuadro: el cuadrado (px CSS) que contiene la cara en esa pose, centrado en `faceCircle(root, faceR)` con
  `faceR` = 0.64 con casco y 0.5 sin el, mas un margen del 12 % para la flotacion (+-0.04 x escala) y los pelitos.
  Redondeado a pixeles enteros de dispositivo.
- Camara de grabacion: copia de la camara de la app con el mismo `setViewOffset` que usaria el bucle, y encima el recorte
  al recuadro: `setViewOffset(W, H, offX + box.x, offY + box.y, box.w, box.h)`. Asi cada pixel del video es el que
  pintaria `#stage` en ese recuadro.
- Lienzo de grabacion propio (`box.w x box.h` x DPR), renderer propio con los mismos ajustes que `createStage`
  (antialias, alpha, sRGB, ACES), y la MISMA escena (mismas luces, mismo `simi.root` y casco). Se renderiza con
  `preserveDrawingBuffer` y `captureStream(0)` + `requestFrame()` por cuadro, a 60 fps de tiempo real, 4 Mbps.
  El contenido del cuadro i es siempre el instante i/60 (no la hora real), pero MediaRecorder sella cada cuadro con la
  hora de captura (con tirones) y su WebM no trae duracion ni indice. Por eso, al terminar, el modulo **reescribe el WebM**
  con un pequeno analizador EBML propio (sin dependencias): cada SimpleBlock pasa a la marca exacta i*1000/60 ms, se
  agrega `Duration` = 4000 ms y `Cues`. Probado en el spike: WebCodecs `VideoEncoder` no admite alfa en este Chrome
  ("Alpha encoding is not currently supported"), asi que MediaRecorder es la unica via. *(decision del disenador)*
- Calentamiento: un ciclo completo (2 s simulados, sin grabar, sin esperar) para que los muelles entren en regimen; luego
  `cycleT` = 0, `idle.time` = 0 y se graban 240 cuadros.

### 3. Cuando se graba

- Despues de `boot.finish()`, en la home, cuando no hay interaccion (`requestIdleCallback`), si no hay clip para la clave
  actual. Tambien al cambiar de tema o de tamano de ventana (con 1 s de calma tras el ultimo `resize`).
- La grabacion usa el mismo `simi` que la home: mientras graba, la home sigue pintando con el renderer principal. El
  modulo guarda y restaura el estado que toca (rotacion, posicion, escala de `root`, `idle.time`, muelles) alrededor de
  cada cuadro grabado, para no mover a la Simi visible. El builder decide si conviene un clon del modelo
  (`SkeletonUtils.clone`) en lugar de guardar/restaurar; el resultado debe ser el mismo pixel a pixel.
- Si el usuario abre el mapa mientras graba, la grabacion se cancela y se reintenta en la siguiente calma de la home.
- Sin `MediaRecorder` o sin `video/webm;codecs=vp9` (o vp8): no se graba nunca; todo 3D.

### 4. Reproduccion

- Un `<video muted loop playsinline>` fijo, `pointer-events: none`, en la misma capa que `#stage` (z-index 30) y en las
  coordenadas `box` de la clave actual. Oculto (`visibility: hidden`) fuera del modo video.
- El video solo se usa si la clave guardada coincide con la actual (tamano, DPR, tema). Si no, 3D.

### 5. Maquina de estados (en el bucle de `home.js`)

Estados: `3d`, `video`. Se entra a `video` cuando, durante 0.3 s seguidos: `mapCornerOnly()`, hay clip para la clave,
la pose esta asentada (|g - pose| < 1e-3), `user` = 0 y `mom` = 0 (no la han movido), sin `drag`/`pendingDrag`, sin `intro`, sin `settle`, sin `menu.busy`, y
`simi.active()` es false (sin habla ni expresion y el idle a peso 1).

**El video es el reloj maestro en el mapa** (asi nunca hay que buscar un cuadro, que en WebM con un solo keyframe es lento):
- Al abrirse el mapa, si hay clip, el video arranca desde 0 con `opacity: 0` y sigue sonando mientras el mapa este abierto
  (se pausa al cerrarlo). Cada cuadro, `requestVideoFrameCallback` da `mediaTime`; el 3D toma `cycleT = mediaTime + (ahora -
  expectedDisplayTime)` y de ahi `idle.time = cycleT mod 2` y la flotacion. El primer re-anclaje del 3D a ese reloj ocurre
  mientras Simi viaja a la esquina, donde un salto del ciclo no se nota.

Cambio 3D -> video: en un callback de `requestVideoFrameCallback`, poner el video en `opacity: 1` y, en el mismo cuadro,
dejar de renderizar `#stage` y limpiarlo una vez. Como ambos van al mismo reloj, el cuadro coincide.

Cambio video -> 3D (cualquiera de las condiciones de arriba deja de cumplirse, o `pointerdown` sobre la cara): renderizar
el 3D con el `cycleT` actual y ocultar el video (`opacity: 0`) en el mismo `requestAnimationFrame`, primero el 3D. El video
sigue sonando oculto. El toque se procesa como hoy (el arrastre empieza en el 3D). Muelles: siguen con su estado; un
desfase de unos pixeles en el bigote es aceptado.

El builder verifica que un `<video>` con `opacity: 0` sigue avanzando y entregando `requestVideoFrameCallback` en Chromium
y que no repinta los vidrios; si no, lo mas cercano que cumpla (p. ej. `opacity: 0.001` o fuera de la vista con transform).

En `video`, el bucle de `home.js` no llama a `simi.update`, `physics` ni `render`; sigue calculando pose/target para
detectar cambios de diseno.

### 6. La pausa por actividad del mapa

`map-activity.js` y la pausa `yieldToMap` se retiran del bucle: con el video, Simi sigue viva mientras se usa el mapa y
el spike no mostro ganancia por pausar el 3D durante el paneo. El modulo `map-activity.js` se borra junto con su
`bindMapActivity` en `stage.js` (y de `app-files.js` y `check-colors.mjs`). Ojo: en esa linea de `stage.js` va justo
despues `bindMapTheme(mapInstance)`, que debe quedarse (ya se corrigio un salto de linea perdido que lo dejaba comentado).

### 7. Limpieza

- La pagina del spike `web/spike-avatar-video.html` se borra.
- `simi-video.js` entra en `app-files.js` y en la lista de `check-colors.mjs`; `sw.js` sube de VERSION.

## Verificacion

- Prueba unitaria (node) de la parte pura: clave, recuadro a partir de un circulo y margen, `currentTime` <-> `cycleT`,
  y la regla de entrada a `video` (tabla de casos).
- En el navegador, con el panel visible: (1) grabar y comprobar alfa (borde 0, cara 255); (2) comparar un cuadro del 3D
  con el mismo instante del video en el recuadro: diferencia media por pixel < 3/255 fuera del bigote y los pelitos;
  (3) cambio 3D -> video -> 3D 10 veces sin cuadro vacio (captura por `requestAnimationFrame` del alfa en el centro del
  recuadro); (4) fps del mapa en reposo con video ~56-60 (contra ~41 con 3D); (5) tocar a Simi en video: el 3D aparece en
  el mismo cuadro y el arrastre funciona; (6) tema Espacio: clip con casco; (7) cambiar tamano de ventana: se usa 3D
  hasta que el nuevo clip esta listo.

## Lo que queda al builder

- Guardar/restaurar estado de `simi` alrededor de cada cuadro grabado vs. clonar el modelo para grabar.
- Bitrate exacto (4 Mbps de partida) si la calidad o el tamano lo piden.
- Donde vive exactamente la llamada desde el bucle (dentro de `simi-video.js` con un `frame(dt, ctx)` o en `home.js`).

## Notas de implementacion (2026-11-20)

- Las partes puras viven en `web/simi-video-core.js` (node no resuelve `three` del importmap); `simi-video.js` las reexporta.
- La grabacion usa una segunda instancia de `loadSimi()` con su propio renderer y se libera al terminar (`dispose()` nuevo en
  `simi-lite.js`); luces y ajustes de color salen de `stage.js` (`addStageLights`, `setupStageRenderer`).
- En modo video el 3D sigue actualizandose (mixer, muelles, casco) y solo se salta el render: al volver al 3D no hay salto ni en
  el bigote.
- "Asentada" incluye el giro: la rotacion se suaviza por cuadro y con pocos fps tarda en llegar a la pose grabada.
- Consola: `__simiVideo.hold = true` fuerza el 3D; `__simiVideo.state` muestra que condicion frena el video.
- Medido (771x707, mapa en reposo): video 59 fps, 3D 22 fps. Empate con el giro asentado: diferencia media 1.56/255, 5 px de
  borde distintos en un recuadro de 150x150, mejor coincidencia en el cuadro sincronizado. Cambios video <-> 3D y cierre del mapa
  sin cuadros vacios (verificado cuadro a cuadro).
- Interruptor: `avatarVideoOnMap()` en `ui-mode.js`, APAGADO por defecto (`AVATAR_VIDEO_DEFAULT = false`); por navegador desde la
  consola con `simiAvatarVideo(true|false)` (guarda en localStorage y recarga).
