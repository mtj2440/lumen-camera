// coach.js: bucle de análisis, guías sobre la cámara y opciones de la IA.
import { detect, measure } from './ai-analysis.js';
import { evaluate } from './composition.js';

const $ = id => document.getElementById(id);
const video = $('video');
let cfg = { on: false, level: 'full', every: 1000 };
try { cfg = { ...cfg, ...JSON.parse(localStorage.getItem('lumen-ai')) }; } catch {}
const save = () => { try { localStorage.setItem('lumen-ai', JSON.stringify(cfg)); } catch {} };

$('level').insertAdjacentHTML('beforebegin', '<button id="ai">IA</button>');
$('frame').insertAdjacentHTML('beforeend', '<canvas id="overlay"></canvas><button id="score" aria-label="Detalle de la composición" hidden></button><p id="hint" aria-live="polite" hidden></p>');
document.body.insertAdjacentHTML('beforeend', `<dialog id="details">
  <div class="bar"><h2>Composición</h2><button id="closeDetails">Cerrar</button></div>
  <p id="summary"></p><ul id="parts"></ul><ul id="tips"></ul>
  <label>Nivel de análisis <select id="depth"><option value="basic">Básico: personas y objetos</option><option value="full">Completo: también tipo de escena</option></select></label>
  <label>Frecuencia <select id="every"><option value="500">Cada 0,5 s</option><option value="1000">Cada 1 s</option><option value="2000">Cada 2 s (ahorra batería)</option></select></label>
  <p>La puntuación es una guía aproximada, no una medida de la belleza de la foto.</p></dialog>`);

const image = document.createElement('canvas');
let timer, busy = false, last, smooth = null;

// Copia la zona visible del vídeo, reducida, tal como se ve en pantalla.
function grab() {
  const { width, height } = $('frame').getBoundingClientRect();
  const vw = video.videoWidth, vh = video.videoHeight, aspect = width / height;
  const cw = Math.min(vw, vh * aspect), ch = Math.min(vh, vw / aspect);
  const scale = 384 / Math.max(cw, ch);
  image.width = Math.round(cw * scale);
  image.height = Math.round(ch * scale);
  const ctx = image.getContext('2d');
  if (video.classList.contains('mirror')) { ctx.translate(image.width, 0); ctx.scale(-1, 1); }
  const { x = 0, y = 0, s = 1 } = video.crop ?? {};
  const left = video.classList.contains('mirror') ? 1 - x - s : x;
  ctx.drawImage(video, (vw - cw) / 2 + left * cw, (vh - ch) / 2 + y * ch, cw * s, ch * s, 0, 0, image.width, image.height);
  return image;
}

function draw(result) {
  const c = $('overlay');
  c.width = c.clientWidth;
  c.height = c.clientHeight;
  if (!result?.subject) return;
  const { subject: s, anchor: a, target: t } = result;
  const ctx = c.getContext('2d'), W = c.width, H = c.height;
  ctx.strokeStyle = '#fff9';
  ctx.strokeRect(s.x * W, s.y * H, s.w * W, s.h * H);
  ctx.strokeStyle = ctx.fillStyle = '#4aa8ff';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(t.x * W, t.y * H, 16, 0, 7); ctx.stroke();
  ctx.setLineDash([6, 6]);
  ctx.beginPath(); ctx.moveTo(a.x * W, a.y * H); ctx.lineTo(t.x * W, t.y * H); ctx.stroke();
  ctx.beginPath(); ctx.arc(a.x * W, a.y * H, 5, 0, 7); ctx.fill();
}

function message(text) {
  $('hint').textContent = text;
  $('hint').hidden = !text;
}

function clear() {
  last = null;
  smooth = null;
  draw();
  message('');
  $('score').hidden = true;
}

async function tick() {
  clearTimeout(timer);
  if (busy || !cfg.on) return;
  busy = true;
  try {
    if (!video.srcObject) clear();
    else if (video.videoWidth && !document.hidden && !video.dataset.busy && !document.querySelector('dialog[open]')) {
      if (!last) message('Cargando la IA (la primera vez descarga los modelos)…');
      const frame = grab();
      const found = await detect(frame, cfg.level === 'full');
      const level = $('level');
      const tilt = level.style.visibility !== 'hidden' && level.dataset.tilt ? Number(level.dataset.tilt) : null;
      if (cfg.on && video.srcObject) {
        last = evaluate({ ...found, stats: measure(frame), tilt });
        smooth = last.score == null ? null : Math.round(((smooth ?? last.score) + last.score) / 2);
        $('score').textContent = smooth ?? '–';
        $('score').hidden = false;
        message(last.hints[0]);
        draw(last);
      }
    }
  } catch (err) {
    console.error(err);
    toggle(false);
    message('No se pudo usar la IA. Revisa la conexión y toca IA otra vez.');
  }
  busy = false;
  if (cfg.on) timer = setTimeout(tick, Number(cfg.every));
}

function toggle(on) {
  cfg.on = on;
  save();
  $('ai').setAttribute('aria-pressed', on);
  if (on) tick();
  else { clearTimeout(timer); clear(); }
}

const item = text => Object.assign(document.createElement('li'), { textContent: text });

$('ai').onclick = () => toggle(!cfg.on);
$('score').onclick = () => {
  if (!last) return;
  $('summary').textContent = `${last.scene}. Composición sugerida: ${last.technique}. Detectado: ${last.elements || 'ningún elemento reconocido'}.`;
  $('parts').replaceChildren(...last.parts.map(p => item(`${p.name}: ${Math.round(p.value * 100)}/100${p.value < .6 ? ' (se puede mejorar)' : ''}`)));
  $('tips').replaceChildren(...last.hints.map(item));
  $('details').showModal();
};
$('closeDetails').onclick = () => $('details').close();
for (const [id, key] of [['depth', 'level'], ['every', 'every']]) {
  $(id).value = cfg[key];
  $(id).onchange = e => { cfg[key] = e.target.value; save(); };
}
toggle(cfg.on);
