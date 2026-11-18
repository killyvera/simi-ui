// voice.js: modo de voz. Solo se ven el microfono y una grafica de audio:
//   listening  la grafica sigue el nivel REAL del microfono (getUserMedia + AnalyserNode); el texto lo reconoce el STT
//              del navegador (SpeechRecognition) y no se muestra
//   thinking   la grafica "respira" mientras Simi piensa
//   speaking   la grafica se anima mientras Simi responde; al terminar vuelve a escuchar (conversacion continua)
// El boton del microfono pausa / reanuda; Esc (o el icono Hablar del menu) cierra el modo.
import { serverRespond } from './chat.js';
import { toast } from './stage.js';

const BARS = 40;

export function createVoice(simi, { onLayout = () => {}, respond = serverRespond } = {}) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const bar = document.createElement('div');
  bar.className = 'voiceBar';
  bar.innerHTML = '<button type="button" class="vmic" aria-label="Pausar o reanudar el microfono"><i class="ti ti-microphone" aria-hidden="true"></i></button><canvas aria-hidden="true"></canvas>';
  document.body.appendChild(bar);
  const btn = bar.querySelector('.vmic');
  const cv = bar.querySelector('canvas');
  const g = cv.getContext('2d');

  let state = 'closed';   // closed | idle | listening | thinking | speaking
  let stream = null, actx = null, analyser = null, data = null, rec = null, raf = 0;
  const level = new Float32Array(BARS);   // altura suavizada de cada barra (0..1)
  const history = [];

  const setState = (s) => { state = s; if (s === 'closed') delete bar.dataset.state; else bar.dataset.state = s; };

  async function ensureMic() {
    if (stream) return true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      actx = new (window.AudioContext || window.webkitAudioContext)();
      analyser = actx.createAnalyser();
      analyser.fftSize = 256; analyser.smoothingTimeConstant = 0.6;
      actx.createMediaStreamSource(stream).connect(analyser);
      data = new Uint8Array(analyser.frequencyBinCount);
      return true;
    } catch (e) {
      toast('No pude usar el micrófono: ' + (e.name === 'NotAllowedError' ? 'permiso denegado.' : e.message));
      return false;
    }
  }
  function releaseMic() {
    if (stream) stream.getTracks().forEach((t) => t.stop());
    if (actx) actx.close();
    stream = actx = analyser = data = null;
  }

  // ---- reconocimiento (STT del navegador) ----
  function listen() {
    if (!SR) { toast('Tu navegador no tiene reconocimiento de voz (usa Chrome o Edge).'); return; }
    if (state === 'closed') return;
    setState('listening');
    simi.expr('neutro');
    rec = new SR();
    rec.lang = 'es-MX'; rec.interimResults = false; rec.maxAlternatives = 1;
    let got = false;
    rec.onresult = (e) => {
      const text = [...e.results].map((r) => r[0].transcript).join(' ').trim();
      if (!text) return;
      got = true;
      answer(text);
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { toast('Permiso de micrófono denegado.'); stop(); }
    };
    rec.onend = () => { rec = null; if (state === 'listening' && !got) setTimeout(() => state === 'listening' && listen(), 250); };   // silencio: seguir escuchando
    try { rec.start(); } catch (e) { /* ya iniciado */ }
  }
  function stopRec() {
    const r = rec; rec = null;
    if (r) { r.onend = r.onerror = r.onresult = null; try { r.abort(); } catch (e) { /* ya parado */ } }
  }

  async function answer(text) {
    stopRec();
    setState('thinking');
    simi.expr('pensativo', 0);
    history.push({ role: 'user', content: text });
    let res;
    try { res = await respond(history, text); } catch (err) { res = { reply: '[triste] No pude responder (' + err.message + ').' }; }
    if (state !== 'thinking') return;   // se cerro o se pauso mientras pensaba
    history.push({ role: 'assistant', content: res.reply });
    setState('speaking');
    simi.say(res.reply, () => { simi.expr('neutro'); if (state === 'speaking') listen(); });
  }

  async function start() {
    if (!(await ensureMic())) { close(); return; }
    listen();
  }
  function stop() {   // pausa: sigue abierto, sin escuchar
    stopRec(); simi.stop(); simi.expr('neutro');
    if (state !== 'closed') setState('idle');
  }

  // ---- grafica ----
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  function draw(t) {
    raf = requestAnimationFrame(draw);
    const dpr = Math.min(devicePixelRatio || 1, 2), w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const sec = t / 1000;
    let analyserOk = state === 'listening' && analyser;
    if (analyserOk) analyser.getByteFrequencyData(data);
    for (let i = 0; i < BARS; i++) {
      // objetivo de cada barra segun el estado; las barras centrales reaccionan mas
      const c = 1 - Math.abs(i - (BARS - 1) / 2) / (BARS / 2);   // 0 en los bordes, 1 al centro
      let target = 0.04;
      if (analyserOk) {
        const bin = Math.min(data.length - 1, Math.floor((i / BARS) * data.length * 0.55) + 1);
        target = Math.max(0.04, (data[bin] / 255) * (0.55 + c * 0.7));
      } else if (state === 'speaking') {
        target = 0.1 + c * 0.55 * Math.abs(Math.sin(sec * 7 + i * 0.7) * Math.sin(sec * 3.1 + i * 0.23)) + 0.12 * Math.abs(Math.sin(sec * 11 + i));
      } else if (state === 'thinking') {
        target = 0.06 + 0.14 * (0.5 + 0.5 * Math.sin(sec * 3 - i * 0.35));
      }
      level[i] += (target - level[i]) * (target > level[i] ? 0.5 : 0.18);
      const bw = w / BARS, bh = Math.max(3, level[i] * h * 0.95);
      const x = i * bw + bw * 0.2;
      g.fillStyle = css(state === 'speaking' ? '--accent' : state === 'listening' ? '--listen' : '--ink-muted');   // tokens: se leen en cada cuadro, siguen al modo
      g.beginPath();
      g.roundRect(x, (h - bh) / 2, bw * 0.6, bh, bw * 0.3);
      g.fill();
    }
  }

  function open() {
    if (state !== 'closed') return;
    setState('idle');
    onLayout('center');
    simi.expr('feliz', 1.2);
    cancelAnimationFrame(raf); raf = requestAnimationFrame(draw);
    start();
  }
  function close() {
    if (state === 'closed') return;
    stopRec(); simi.stop(); simi.expr('neutro');
    setState('closed');
    cancelAnimationFrame(raf);
    releaseMic();
    onLayout('center');   // avisa a la pagina: ya se puede volver al inicio
  }

  btn.addEventListener('click', () => { if (state === 'idle') start(); else stop(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  return { open, close, toggle: () => (state === 'closed' ? open() : close()), get isOpen() { return state !== 'closed'; } };
}
