# Simi en video en el mapa: plan de implementacion

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** En el mapa, Simi en reposo se muestra como un video WebM con alfa grabado en el navegador, que empata con el 3D; cualquier interaccion o cambio de estado vuelve al 3D. Apagable con `AVATAR_VIDEO_ON_MAP`.

**Architecture:** `webm-retime.js` (puro) corrige el WebM de MediaRecorder. `simi-video.js` graba con una segunda instancia de `loadSimi` y su propio renderer, guarda en IndexedDB, reproduce un `<video>` que es el reloj maestro y decide video/3D con una regla pura. `home.js` consulta el modulo en su bucle.

**Tech Stack:** ES modules, Three.js 0.160, MediaRecorder VP9 alfa, requestVideoFrameCallback, IndexedDB, node:test.

**Spec:** docs/superpowers/specs/2026-11-20-avatar-video-idle-design.md

## Global Constraints

- Sin dependencias nuevas; colores solo por tokens (`check-colors.mjs`); cada archivo nuevo en `app-files.js` y en MIGRATED de `check-colors.mjs`; `sw.js` VERSION sube.
- Bucle de 4 s, 60 fps (240 cuadros); flotacion en el mapa `sin(cycleT * PI/2) * 0.04 * pose.s`; mezcla de flotaciones 0.6 s.
- Entrada a video tras 0.3 s cumpliendo la regla; `user` y `mom` en 0.

## Review Focus

- WebM de MediaRecorder con Segment/Cluster de tamano desconocido y BlockGroup (alfa): el retime debe aceptarlos (test con archivo sintetico asi).
- Cambio de tamano de ventana o de tema con el mapa abierto: video oculto hasta tener el clip de la nueva clave (regla pura: `hasClip` false).
- Arrastrar a Simi en video: 3D en el siguiente cuadro (regla pura: `drag`/`pendingDrag`/`user`).
- Hablar con el mapa abierto: `active` true -> 3D.
- `AVATAR_VIDEO_ON_MAP = false`: nada se graba ni se crea.

---

### Task 1: `webm-retime.js`

**Files:** Create `web/webm-retime.js`; Test `scripts/tests/webm-retime.test.mjs`

**Interfaces:** Produces `retimeWebm(bytes: Uint8Array, fps: number) -> Uint8Array` (un Cluster con Timecode 0, bloques con marca `Math.round(i*1000/fps)`, Info con Duration = n*1000/fps, Cues con un CuePoint en 0; SeekHead y Tags fuera) y `readWebm(bytes) -> { duration, timecodeScale, blocks: [{ time, kind }] }` para tests.

- [ ] Test: archivo sintetico (EBML header, Segment tamano desconocido, Info sin Duration, Tracks, 2 Clusters tamano desconocido con BlockGroup y SimpleBlock, marcas con tirones) -> `readWebm(retimeWebm(x, 60))` da 6 bloques con tiempos [0,17,33,50,67,83], duration 100, kinds preservados y bytes de cada bloque intactos salvo su marca.
- [ ] Implementar, pasar, commit.

### Task 2: `simi-video.js` (partes puras) + interruptor

**Files:** Create `web/simi-video.js`; Modify `web/ui-mode.js` (`export const AVATAR_VIDEO_ON_MAP = true;`); Test `scripts/tests/simi-video.test.mjs`

**Interfaces:** `videoKey({ w, h, dpr, helmet, mode, version }) -> string`; `faceBox({ cx, cy, r, dpr }) -> { x, y, w, h }` (px CSS, alineado a px de dispositivo, cuadrado, lado = ceil(2*r*dpr)/dpr); `canShowVideo(st) -> boolean` con st `{ mapCorner, hasClip, settled, userOff, drag, intro, settle, menuBusy, active, sentiment }`.

- [ ] Tests: tabla de `canShowVideo` (todo bien -> true; cada condicion sola -> false); `faceBox` con dpr 1.5 da enteros de dispositivo; `videoKey` cambia con tamano, dpr, casco y modo (modo solo cuenta con casco).
- [ ] Implementar, pasar, commit.

### Task 3: grabacion, cache y reproduccion en `simi-video.js`; refactor de luces en `stage.js`; reloj del casco

**Files:** Modify `web/stage.js` (exportar `setupStageRenderer(renderer)` y `addStageLights(scene)`, usadas por `createStage`); `web/helmet.js` (`update(dt, cycleT?)`: con cycleT, pulsos `sin(t*PI)` y `sin(t*PI/2 + k*1.3)`, uTime 0); `web/simi-lite.js` (`update(dt, cycleT?)` lo pasa al casco); `web/simi-video.js`.

**Interfaces:** `createSimiVideo({ camera, getKey: () => key, restPose: () => ({ x, y, s, scale, yaw, pitch, helmet, helmetLower, faceR }), pixelRatio })` -> `{ prepare(), ready(), start(), stop(), clock() -> number|null, visible, show(), hide(), onShown(fn) }`.

- [ ] En el navegador: `prepare()` graba, guarda y deja `ready()`; alfa del cuadro 0 en esquina 0 y centro 255; `clock()` avanza con el video en `opacity:0`.

### Task 4: integracion en `home.js` y retiro de `map-activity.js`

**Files:** Modify `web/home.js`, `web/stage.js` (quitar `bindMapActivity`, conservar `bindMapTheme`), `web/app-files.js`, `scripts/check-colors.mjs`, `web/sw.js`; Delete `web/map-activity.js`, `web/spike-avatar-video.html`.

- [ ] Bucle: `cycleT` del video en el mapa; idle sincronizado; mezcla de flotacion; regla con 0.3 s; en video no hay update/render; salida pinta 3D y oculta video en el mismo cuadro.
- [ ] Verificar en el navegador: fps reposo con video ~56-60; cambio sin cuadro vacio; tocar a Simi -> 3D; tema Espacio; `AVATAR_VIDEO_ON_MAP=false` no crea `<video>`.
