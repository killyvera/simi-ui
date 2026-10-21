// PWA: registra el service worker y ofrece instalar la app desde Configuración cuando el navegador lo permite.
// La instalación solo es posible en contexto seguro (https o localhost); por http://<ip-de-la-red> el navegador no la ofrece.

const standalone = () => matchMedia('(display-mode: standalone)').matches
  || matchMedia('(display-mode: window-controls-overlay)').matches
  || navigator.standalone === true;

if ('serviceWorker' in navigator && isSecureContext) {
  addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((e) => console.warn('[simi] service worker', e));
  });
}

let deferred = null;
const waiters = new Set();
const notify = () => { for (const fn of waiters) fn(); };

/** El navegador ya mostró la oferta de instalación y la app no está instalada. */
export const canInstall = () => !!deferred && !standalone();
export const isInstalled = () => standalone();

/** Avisa cuando cambia la oferta (llega, se usa o se instala). Devuelve cómo dejar de escuchar. */
export function onInstallChange(fn) {
  waiters.add(fn);
  fn();
  return () => waiters.delete(fn);
}

/** Abre el diálogo nativo de instalación. Devuelve 'accepted', 'dismissed' o null si no había oferta. */
export async function promptInstall() {
  if (!deferred) return null;
  deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  notify();
  return outcome;
}

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  if (standalone()) return;
  deferred = e;
  notify();
});

addEventListener('appinstalled', () => { deferred = null; notify(); });

if (standalone()) document.documentElement.classList.add('pwa-standalone');
