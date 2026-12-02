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
- Para cerrar la conexión desde el celular, tocar **"Desconectar de la pantalla"** (al final del control). El enlace deja de valer y la pantalla vuelve a mostrar su código, sin el aviso de conexión perdida.
- Tras **5 códigos incorrectos en 60 s**, el emparejamiento queda bloqueado desde esa IP durante **un minuto**.

---

## 4. Qué se puede hacer

- **Consulta en texto** (máximo 500 caracteres). El mapa la interpreta como si se dictara, por ejemplo "muéstrame Jalisco". Si el mapa responde con una pregunta para aclarar, puede volver a abrir el **micrófono de la pantalla** (no el del celular) para escuchar la respuesta.
- **Acercar**, **alejar**, **volver al país** y **encuadrar** (ajustar la vista a lo seleccionado).
- **Ventas / ExE**: cambiar el indicador que se muestra.
- **Ficha del indicador**: proyectado, meta, % de cumplimiento, diferencia contra meta y variación contra el mes anterior.
- Si alguien toca la pantalla directamente, el celular se actualiza en unos **2 s**.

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

- **Sin voz en el celular:** `http://<ip>` no es un contexto seguro, así que el navegador no da acceso al micrófono.
- **Sin instalar como app:** la PWA requiere https.
- **Sin inicio de sesión:** es una excepción temporal de la constitución v1.2.0, solo para pruebas internas en red local.
- **Sin acceso desde fuera de la red local.**
- **Pendiente en el mapa:** Periodo, Negocio, Metas, Logística, capas y YoY esperan a que el mapa los tenga.

---

## 7. Resultados de la verificación (2026-12-02)

- Prueba en navegador (pantalla y celular emulado en el mismo equipo, sin token de Mapbox): la tarjeta con QR y código aparece; `?code=` empareja solo y ambos lados muestran "Conectado"; la toma de control y el aviso "Se perdió la conexión con el control — reconectando…" funcionan; una consulta con el mapa sin poder abrir devuelve "Error: el mapa no está listo" (esperado sin token).
- Latencia celular → pantalla → acuse (`ack`), 20 comandos en el mismo equipo: mínimo 4 ms, mediana 5 ms, p95 7 ms, máximo 7 ms (criterio: < 1000 ms).
- Pendiente con dispositivos reales: emparejar con QR desde un celular en la WiFi (< 10 s), comandos sobre el mapa real con token, sesión de 30 min, aviso de desconexión al apagar la WiFi del celular, reflejo de toques directos en la pantalla, y Lighthouse de accesibilidad en `/remote/`.

---

## 8. Camino al enfoque A

- Servidor de enlace en Azure Container Apps con Entra ID.
- `server/remote-hub.js` se reutiliza; cambia el transporte a WebSocket.
- Se agregan voz (Azure AI Speech), PWA instalable (requiere https) y acceso externo.
