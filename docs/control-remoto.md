# Control remoto desde el celular

Cómo usar el celular para controlar el mapa de la pantalla grande, qué límites tiene esta fase y cómo se probó.

---

## 1. Qué es

El celular funciona como control del mapa que se ve en la pantalla grande. Ambos se comunican por la red local (la misma WiFi). Es la fase interina (enfoque C del plan): sirve para pruebas internas, no para uso público.

---

## 2. Cómo arrancar

1. En el equipo conectado a la pantalla grande, ejecutar `iniciar.bat --lan` (o `node web/serve.js --lan`).
2. En ese mismo equipo, abrir `http://localhost:8080` y entrar al mapa. Abrirlo desde `localhost` permite que funcione el micrófono del propio mapa.
3. En la pantalla aparece la tarjeta **Control remoto** con un código QR y un código de 6 dígitos.

Notas:

- El control remoto **solo existe con `--lan`** (o `LAN=1`). Sin eso, `/api/remote/*` y `/remote/` responden 404 y la pantalla no muestra la tarjeta del QR.
- Se necesita `MAPBOX_TOKEN` en `.env`; sin él el mapa no abre (ver la sección 6).
- Si el equipo tiene varias redes (por ejemplo WiFi y cable, o VPN), el QR puede apuntar a una IP que el celular no alcanza. En ese caso fijar la IP con la variable `REMOTE_HOST`, por ejemplo `REMOTE_HOST=192.168.1.20` en `.env`, y reiniciar el servidor. Debe ser una dirección (IP o nombre, sin puerto) que **llegue a este equipo** desde el celular; el servidor la acepta automáticamente como host y origen propios.

---

## 3. Cómo emparejar

- **Con QR:** escanear el código con el celular, que debe estar en la misma WiFi que el equipo.
- **Con código:** abrir `http://<ip>:8080/remote/` en el celular y escribir el código de 6 dígitos. Conviene escribir la `/` final; sin ella (`/remote`) el servidor redirige a `/remote/`.

Reglas:

- El código vale **10 minutos** y sirve **una sola vez**.
- El celular recuerda la pantalla **24 h** y se reconecta solo. Pasadas 24 h desde el emparejamiento hay que **volver a emparejar** (el celular avisa "La pantalla se reinició o el enlace caducó; vuelve a emparejar.").
- El celular envía un latido cada 1 s y el servidor revisa cada 0,5 s: si se cae sin cerrar la conexión (WiFi apagada, pantalla bloqueada), la pantalla lo nota en **3 s como máximo** (un solo latido perdido no dispara el aviso) y muestra "Se perdió la conexión con el control — reconectando…".
- Si otro celular se empareja, **toma el control**: el anterior muestra "Otro dispositivo tomó el control". Para volver a emparejarlo, tocar la insignia **"Control remoto conectado"** en la pantalla y se muestra un código nuevo.
- Para cerrar la conexión desde el celular, tocar la **X** del encabezado. Pide confirmación ("¿Desconectar de la pantalla?"): **Desconectar** cierra y **Cancelar** sigue conectado. El enlace deja de valer y la pantalla vuelve a mostrar su código, sin el aviso de conexión perdida.
- Tras **5 códigos incorrectos en 60 s**, el emparejamiento queda bloqueado desde esa IP durante **un minuto**.

---

## 4. Qué se puede hacer

El celular tiene cinco pestañas: **Buscar**, **Micrófono**, **Control** (la que se abre al conectar), **Dashboards** y **Ajustes** (esta última solo avisa "Próximamente").

### Pestaña Control

- **Panel táctil.** Arrastrar con un dedo mueve el mapa de la pantalla mientras el dedo se mueve (no solo al soltar); arrastrar el ancho completo del panel mueve el mapa aproximadamente la mitad del ancho visible de la pantalla. Si se suelta con velocidad, el mapa sigue deslizándose (inercia).
- **Zoom con gestos:** pellizco con dos dedos (continuo), **doble toque** (acerca un nivel) y **toque con dos dedos** (aleja un nivel).
- **Alternativas de un solo toque:** las **flechas** del panel mueven la vista hacia donde apunta la flecha, y los botones **Acercar** y **Alejar** del panel hacen el zoom.
- **Teclado** (con el panel enfocado): flechas para mover, **+** para acercar y **−** para alejar.
- **Regresar** sube un nivel; **Inicio** vuelve al país; **Ver mapa** abre el mapa en la pantalla; **Ajustar vista** encuadra lo seleccionado.
- **Con el mapa cerrado**, el panel muestra "El mapa no está abierto" con el botón **Ver mapa**.
- **Sin conexión**, el panel muestra el estado de la conexión ("Conectando…", "Reconectando…" o "Pantalla desconectada"), sin botón **Ver mapa**.
- En ambos casos el panel no envía nada: los gestos no se acumulan para ejecutarse después.

### Pestaña Dashboards

- **Ventas / ExE**: cambiar el indicador que se muestra.

### Pestaña Buscar

- **Consulta en texto** (máximo 500 caracteres). El mapa la interpreta como si se dictara, por ejemplo "muéstrame Jalisco". Si el mapa responde con una pregunta para aclarar, puede volver a abrir el **micrófono de la pantalla** (no el del celular) para escuchar la respuesta.
- **Tarjeta de ventas en el celular**: una consulta hecha desde el celular (por ejemplo "venta de Jalisco") muestra su tarjeta de ventas **solo en el celular**, bajo "Consultando…"; la pantalla grande no la muestra. Una consulta hecha en la pantalla (voz o texto) sigue mostrando su tarjeta en la pantalla.
- **Ficha del indicador**: proyectado, meta, % de cumplimiento, diferencia contra meta y variación contra el mes anterior.

### Pestaña Micrófono

- Toque en **Grabar** para empezar y de nuevo para terminar (también se puede mantener pulsado). La grabación dura **30 s como máximo** y el audio no pasa de 2 MB. El texto transcrito se puede corregir antes de enviarlo como consulta.
- Si se oculta la pestaña o se retira el permiso, la grabación se descarta sin enviar.
- **Necesita https:** con `http://<ip>` el navegador no da acceso al micrófono. Arrancar con `node web/serve.js --lan --https` (puerto 8443, certificado propio con advertencia) y abrir `https://<ip>:8443/remote/`. En `localhost` también funciona.
- **El audio solo sale al servidor local**, nunca a internet.
- **Sin motor de transcripción**, el celular avisa "La transcripción aún no está disponible" (el servidor responde 501).

#### Conectar un Whisper local

1. Definir en `.env` la variable `REMOTE_WHISPER_URL` con la dirección del motor, por ejemplo `REMOTE_WHISPER_URL=http://127.0.0.1:9000/transcribe`, y reiniciar el servidor.
2. Solo se aceptan direcciones **locales**: loopback (`127.x`, `localhost`), redes privadas (`10/8`, `172.16/12`, `192.168/16`) o nombres `*.local`. Cualquier otra se ignora y la transcripción queda no disponible.
3. El servidor envía al motor un **POST con el audio crudo** y el `Content-Type` que mandó el celular (`audio/webm`, `audio/ogg`, `audio/mp4` o `audio/mpeg`). El motor debe responder JSON `{ "text": "..." }`.
4. La mayoría de los servidores Whisper exponen APIs `multipart` o estilo OpenAI (`/v1/audio/transcriptions`) y **no cumplen ese formato**: hará falta un pequeño adaptador que reciba el audio crudo y lo reenvíe al motor.
5. `REMOTE_WHISPER_TIMEOUT_MS` fija cuánto espera el servidor al motor (por defecto **30000** ms).

### Encabezado, reposo y otros detalles

- El encabezado muestra el **nombre de la pantalla** (por defecto "Mapa Presidencia", máximo 40 caracteres; se cambia con `REMOTE_SCREEN_NAME` en `.env`), su estado de conexión, la **X** para desconectar y el botón de **apagar**. El triángulo junto al nombre (selector de pantallas) responde "Próximamente".
- **Modo reposo:** el botón de apagar pone la pantalla en reposo ("Pantalla en reposo": el mapa se aleja a un globo lento) y el celular lo refleja. Se sale con el mismo botón, **tocando la pantalla**, o con cualquier consulta del celular, que la despierta primero. Con "reducir movimiento" activado en el sistema, el globo no gira.
- **Próximamente:** Ajustes, Actualizar, Filtros, Pantalla completa y el selector de pantallas ya se muestran y avisan "Próximamente" al usarse (antes se ocultaban).
- **Fondo y vidrio:** el celular usa su propia imagen Simi Space de fondo, con paneles de vidrio. Con "reducir transparencia" activado en el sistema, el vidrio pasa a superficies sólidas.

Si alguien toca la pantalla directamente, el celular se actualiza en unos **2 s**.

---

## 5. Arquitectura breve

- `server/remote-hub.js`: salas en memoria que enlazan la pantalla y el celular.
- `web/serve.js`, rutas `/api/remote/*`: el celular recibe por SSE y envía por POST. No tiene dependencias externas.
- `web/remote-bridge.js`: lado de la pantalla (aplica los comandos sobre el mapa).
- `web/remote/`: interfaz del celular.

Otras condiciones:

- En Netlify, o con `serve.js` sin `--lan`, el control remoto no se activa, porque `/api/remote/status` no existe (404).
- Si se reinicia el servidor, hay que volver a emparejar. Las salas viven en memoria.

---

## 6. Límites de esta fase

- **Voz en el celular con condiciones:** el micrófono del celular exige https (`--lan --https`, puerto 8443, certificado propio que muestra una advertencia en cada equipo) y un motor Whisper local configurado con `REMOTE_WHISPER_URL`; sin él, la transcripción no está disponible (ver la pestaña Micrófono).
- **Sin instalar como app:** la interfaz del celular no registra manifiesto de PWA; instalarla requeriría https y trabajo adicional.
- **Fuera de alcance del panel táctil:** **Filtros**, **Actualizar** y **Pantalla completa** solo avisan "Próximamente"; solo los dashboards **Ventas** y **ExE**; y no se puede rotar ni inclinar el mapa (solo mover y acercar/alejar).
- **Sin inicio de sesión:** es una excepción temporal de la constitución v1.2.0, solo para pruebas internas en red local.
- **Sin acceso desde fuera de la red local.**
- **Pendiente en el mapa:** Periodo, Negocio, Metas, Logística, capas y YoY esperan a que el mapa los tenga.

---

## 7. Resultados de la verificación (2026-12-02)

- Prueba en navegador (pantalla y celular emulado en el mismo equipo, sin token de Mapbox): la tarjeta con QR y código aparece; `?code=` empareja solo y ambos lados muestran "Conectado"; la toma de control y el aviso "Se perdió la conexión con el control — reconectando…" funcionan; una consulta con el mapa sin poder abrir devuelve "Error: el mapa no está listo" (esperado sin token).
- Latencia celular → pantalla → acuse (`ack`), 20 comandos en el mismo equipo: mínimo 4 ms, mediana 5 ms, p95 7 ms, máximo 7 ms (criterio: < 1000 ms).
- Pendiente con dispositivos reales: emparejar con QR desde un celular en la WiFi (< 10 s), comandos sobre el mapa real con token, sesión de 30 min, aviso de desconexión al apagar la WiFi del celular, reflejo de toques directos en la pantalla, y Lighthouse de accesibilidad en `/remote/`.

---

## 8. Resultados de la verificación del panel táctil (2026-12-03)

Prueba en navegador de escritorio (pantalla y celular de 375×812 emulado, en el mismo equipo, sin token de Mapbox, por lo que el mapa no abre):

- Emparejar con `?code=`: conecta y la pestaña **Control** queda seleccionada por defecto; aparecen las tres pestañas.
- Con el mapa cerrado, el panel muestra "El mapa no está abierto" y **Ver mapa**. Un arrastre con el ratón sobre el panel **no envió ningún POST** (comprobado con el registro de recursos del navegador): los gestos no se acumulan.
- La **X** abre "¿Desconectar de la pantalla?"; **Cancelar** mantiene la conexión y **Desconectar** vuelve a la pantalla de código con el aviso "Te desconectaste".
- Regresar, Inicio, Ajustar vista, Ventas y ExE envían su comando y reciben respuesta; con el mapa cerrado la respuesta es "Error: el mapa no está…" (esperado sin token).
- **El tiempo de envío de los gestos no se pudo medir**, porque con el mapa cerrado el panel los bloquea (y no se cambió el producto para evitarlo). En su lugar se midió la duración del POST a `/api/remote/send` de 36 comandos de botón: mínimo 4,1 ms, mediana 6,2 ms, p95 12,2 ms, máximo 27,5 ms. Es ida y vuelta al servidor en el mismo equipo, no la latencia gesto → pantalla.

Pendiente con dispositivos reales:

- Gestos con dedos reales: pellizco, doble toque y toque con dos dedos.
- Orientación horizontal.
- CE-201 (el mapa empieza a moverse en menos de 150 ms, p95) y CE-202 (arrastre de 2 s continuo, sin saltos mayores a 100 ms) con el mapa real y token.
- Que el navegador no se quede con los gestos (desplazar la página, zoom de página, "tirar para actualizar") en Android Chrome y iOS Safari.
- CE-203: que una persona nueva encuentre y mueva el mapa en menos de 30 s sin instrucciones.

---

## 9. Resultados de la verificación del control Presidencia (2026-12-03)

Prueba en navegador (pantalla en `localhost:8080`, celular de 375×812 emulado, `--lan --pantalla-red --codigo-prueba`, sin token de Mapbox):

- Emparejar con el código de prueba conecta; encabezado con nombre "Mapa Presidencia", X, botón de apagar (todos ≥ 44×44 px) y las cinco pestañas; fondo y paneles de vidrio visibles.
- **Actualizar** responde "Próximamente". La X pide confirmación y **Desconectar** vuelve al código con "Te desconectaste".
- Endpoint de transcripción sin motor: audio válido responde 501 `no_disponible`, cuerpo vacío 400, `text/plain` 415, sin token 401. El caso de 2 MB + 1 byte se cubre en las pruebas automáticas (el navegador solo ve la conexión cortada).
- Apagar y "venta de Jalisco" responden "Error: el mapa no está listo" / "No se pudo enviar ahora…" porque sin token el mapa no abre.

No se pudo verificar sin token de Mapbox y dispositivos reales: entrar y salir del reposo (CE-302), la tarjeta de ventas solo en el celular (CE-301), grabar con el micrófono (el panel del navegador lo bloquea), un Whisper real, el aspecto del reposo y `prefers-reduced-motion` / `prefers-reduced-transparency`, y CE-303 por revisión del tráfico (el código solo envía el audio a `/api/remote/transcribe` del mismo servidor).

---

## 10. Camino al enfoque A

- Servidor de enlace en Azure Container Apps con Entra ID.
- `server/remote-hub.js` se reutiliza; cambia el transporte a WebSocket.
- Se agregan voz (Azure AI Speech), PWA instalable (requiere https) y acceso externo.
