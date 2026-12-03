// app-files.js: la UNICA lista de lo que la home necesita. La leen el service worker (importScripts: que precachear) y la pantalla
// de carga (boot.js: que descargar, en que orden y cuanto pesa). Al agregar un modulo, un estilo o un dato a la home, se anota aqui.
// Es un script clasico Y un modulo a la vez (una sola asignacion a self): no uses import/export.
// Los pesos (bytes sin comprimir) solo ordenan la barra de progreso; cuando la red dice el tamano real, manda el real.
self.SIMI_FILES = {
  // hojas de estilo que enlaza home.html (se precachean; la pagina las carga por <link>)
  styles: ['/boot.css', '/tokens.css', '/ui.css', '/ui2.css', '/deck.css', '/summary.css', '/viz.css', '/glass.css', '/themes.css', '/home-assistant.css', '/sentiment.css', '/sentiment-phone.css', '/sentiment-feed.css', '/exe.css', '/liquid-glass.css', '/remote-bridge.css'],
  // modulos propios de la home (todos los que importa home.js, directa o indirectamente) y los del arranque
  modules: [
    '/boot.js', '/boot-progress.js', '/assets.js', '/app-files.js', '/pwa.js', '/home.js',
    '/home-assistant.js', '/home-layouts.js', '/icon3d.js', '/sentiment.js', '/sentiment-phone.js', '/sentiment-feed.js', '/sentiment-data.js', '/sentiment-fx.js', '/simi-gaze.js',
    '/radial-menu.js', '/stage.js', '/simi-lite.js', '/simi-springs.js', '/helmet.js', '/chat.js', '/chat-data.js', '/deck.js', '/kpi.js', '/kpi-data.js',
    '/summary.js', '/strategies.js', '/report-data.js', '/money.js', '/report-panel.js', '/report-sections.js', '/viz.js', '/voice.js', '/voice-nlu.js', '/voice-nlu-corpus.js', '/voice-clips.js', '/voice-speech.js', '/voice-fuzzy.js', '/voice-lexicon.js', '/voice-nlu-train.js', '/voice-nlu-datos.js', '/voice-datos.js', '/datos-tarjeta-html.js', '/map-datos-card.js', '/map-hold-menu.js', '/settings.js', '/themes.js', '/theme-tokens.js', '/ui-mode.js', '/map-theme.js',
    '/simi-input.js', '/simi-interaction-log.js', '/simi-scale.js',
    '/map-unidades.js', '/map-glow.js', '/map-countries.js', '/report-map.js', '/street-map.js', '/warmup.js', '/map-core.js', '/map-entidades.js', '/map-municipios.js', '/map-proteccion.js', '/map-competencia.js', '/map-buscador.js', '/map-touch.js', '/simi-video.js', '/simi-video-core.js', '/webm-retime.js', '/simi-lod.js', '/simi-bake.js', '/stage-look.js', '/frame-gate.js',
    '/exe-mode.js', '/exe-api.js', '/exe-state.js', '/exe-virality.js', '/exe-layers.js', '/exe-card.js', '/exe-legend.js', '/exe-muni-match.js', '/exe-points.js', '/liquid-glass.js', '/lens-map.js', '/glass-lab.js',
    '/remote-bridge.js',
    '/vendor/fuse/fuse.mjs', '/vendor/qrcode/qrcode.mjs',
  ],
  // librerias de CDN: el motor 3D y sus complementos van antes que la app (home.js los importa); Mapbox se calienta en cache para la seccion Mapa
  cdn: {
    three: 'https://unpkg.com/three@0.160.0/build/three.module.js',
    threeAddons: ['loaders/GLTFLoader.js', 'loaders/SVGLoader.js', 'environments/RoomEnvironment.js', 'utils/BufferGeometryUtils.js', 'geometries/RoundedBoxGeometry.js']
      .map((p) => 'https://unpkg.com/three@0.160.0/examples/jsm/' + p),
    mapbox: ['https://unpkg.com/mapbox-gl@3.9.0/dist/mapbox-gl.js', 'https://unpkg.com/mapbox-gl@3.9.0/dist/mapbox-gl.css'],
    tablerIcon: (name) => 'https://cdn.jsdelivr.net/npm/@tabler/icons@3.49.0/icons/outline/' + name + '.svg',
  },
  // datos: { url, as, weight, label }. as: 'json' | 'text' | 'buffer'. Los grandes van con progreso por bytes.
  data: [
    { url: '/model/head_rigged.glb', as: 'buffer', weight: 2540000, label: 'Modelo de Dr. Simi' },
    { url: '/model/produccion.json', as: 'json', weight: 6200, label: 'Expresiones de producción' },
    { url: '/map/unidades.geojson', as: 'json', weight: 5950000, label: 'Unidades (mapa)' },
    { url: '/map/entidades.geojson', as: 'json', weight: 410000, label: 'Estados y países' },
    { url: '/map/paises.json', as: 'json', weight: 500, label: 'Países' },
    { url: '/map/paises-data.json', as: 'json', weight: 1200, label: 'Cifras por país' },
    { url: '/map/outline-mx.json', as: 'json', weight: 18300, label: 'Contorno de México' },
    { url: '/map/outline-cl.json', as: 'json', weight: 58000, label: 'Contorno de Chile' },
    { url: '/map/outline-co.json', as: 'json', weight: 23100, label: 'Contorno de Colombia' },
    { url: '/map/manifest.json', as: 'json', weight: 100, label: 'Capas extra del mapa' },
    { url: '/map/municipios.geojson', as: 'json', weight: 4960000, label: 'Municipios (mapa)' },
    { url: '/map/competencia.geojson', as: 'json', weight: 1553057, label: 'Competencia (mapa)' },
    { url: '/map/sentimiento-demo.json', as: 'json', weight: 125000, label: 'Sentiment (demo)' },
  ],
  // iconos Tabler que se vuelven piezas 3D en el inicio Asistente (home.js: items de createAssistantHome, incluidas las caritas de Sentiment)
  icons3d: ['report-analytics', 'target-arrow', 'map-2', 'mood-happy', 'mood-surprised', 'mood-sad', 'mood-angry', 'mood-smile-beam', 'mood-heart', 'message-chatbot'],
  // pines del mapa (map-unidades.js: tabla ICON), se rasterizan al arrancar
  mapIcons: ['blue', 'blue6', 'blue6n', 'blue1', 'blue2', 'blue3', 'blue4', 'blue5', 'blue1n', 'blue2n', 'blue3n', 'blue4n', 'blue5n', 'blue01', 'blue02', 'blue03', 'blue04', 'blue05',
    'green', 'green6', 'green6n', 'green1', 'green2', 'green3', 'green4', 'green5', 'green1n', 'green2n', 'green3n', 'green4n', 'green5n', 'green01', 'green02', 'green03', 'green04', 'green05']
    .map((n) => '/map/icons/z_Ico_' + n + '.svg'),
  // logos de las cadenas de la competencia (map-competencia.js: SLUGS, en su orden); se dibujan dentro del pin al cargar el globo
  compIcons: ['guadalajara', 'ahorro', 'benavides', 'femsa', 'sanpablo', 'cruzverde', 'salcobrand', 'ahumada', 'f'].map((s) => '/map/icons/comp-' + s + '.png'),
  // iconos de la PWA
  icons: ['/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon.svg'],
  // fuentes que la pantalla espera (con tope de tiempo): los iconos de la interfaz y la tipografia
  fonts: [{ family: 'tabler-icons', test: '1em tabler-icons', label: 'Iconos de la interfaz' }, { family: 'Inter', test: '600 1em Inter', label: 'Tipografía Inter' }],
};
