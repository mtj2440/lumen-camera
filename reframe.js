// reframe.js: «Auto encuadre». Prueba recortes de la vista y acerca al que el modelo puntúa mejor.
const $ = id => document.getElementById(id);
const video = $('video');
let worker, timer, options = [], index = 0, run = 0;

$('frame').insertAdjacentHTML('beforeend', '<div id="reframeBar"><button id="reframe">Auto encuadre</button><button id="wide" hidden>Ver todo</button></div>');

function say(text) {
  clearTimeout(timer);
  $('toast').textContent = text;
  timer = setTimeout(() => $('toast').textContent = '', 8000);
}

const canvas = (width, height) => Object.assign(document.createElement('canvas'), { width, height });

// La vista completa, tal como se ve en pantalla.
function grab() {
  const box = $('frame').getBoundingClientRect();
  const vw = video.videoWidth, vh = video.videoHeight, aspect = box.width / box.height;
  const cw = Math.min(vw, vh * aspect), ch = Math.min(vh, vw / aspect);
  const view = canvas(Math.round(960 * Math.min(1, aspect)), Math.round(960 * Math.min(1, 1 / aspect)));
  const ctx = view.getContext('2d');
  if (video.classList.contains('mirror')) { ctx.translate(view.width, 0); ctx.scale(-1, 1); }
  ctx.drawImage(video, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, view.width, view.height);
  return view;
}

function pixels(view, { x, y, s }, size) {
  const ctx = canvas(size, size).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(view, x * view.width, y * view.height, s * view.width, s * view.height, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size);
}

// Filtro rápido (no es IA): contraste, color y detalle concentrado en el centro.
function interest({ data }) {
  const g = [];
  let color = 0, detail = 0, center = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], v = data[i + 1], b = data[i + 2];
    g.push((r + v + b) / 3);
    color += Math.max(r, v, b) - Math.min(r, v, b);
  }
  const mean = g.reduce((a, v) => a + v, 0) / g.length;
  const contrast = Math.sqrt(g.reduce((a, v) => a + (v - mean) ** 2, 0) / g.length);
  for (let y = 0; y < 47; y++) for (let x = 0; x < 47; x++) {
    const i = y * 48 + x;
    const e = Math.abs(g[i + 1] - g[i]) + Math.abs(g[i + 48] - g[i]);
    detail += e;
    if (x >= 10 && x < 38 && y >= 10 && y < 38) center += e;
  }
  return contrast / 60 + color / g.length / 120 + Math.min(detail / g.length / 30, 1) + (detail ? center / detail : 0);
}

function overlap(a, b) {
  const w = Math.max(0, Math.min(a.x + a.s, b.x + b.s) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.s, b.y + b.s) - Math.max(a.y, b.y));
  return w * h / (a.s * a.s + b.s * b.s - w * h);
}

// Tres tamaños de recorte (1,5×, 2× y 2,6×); de cada uno quedan los 3 más interesantes.
function candidates(view) {
  return [.65, .5, .38].flatMap(s => {
    const all = [], best = [];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const c = { x: i * (1 - s) / 3, y: j * (1 - s) / 3, s };
      all.push({ ...c, interest: interest(pixels(view, c, 48)) });
    }
    for (const c of all.sort((a, b) => b.interest - a.interest)) {
      if (best.length < 3 && best.every(o => overlap(o, c) < .6)) best.push(c);
    }
    return best;
  });
}

function rank(images) {
  worker ??= new Worker(new URL('reframe-worker.js', import.meta.url), { type: 'module' });
  return new Promise((ok, fail) => {
    worker.onmessage = ({ data }) => {
      if (data.type === 'download') say(`Descargando el modelo: ${data.percent} %`);
      if (data.type === 'step') say(`Comparando encuadres: ${data.done} de ${data.total}. No muevas el celular.`);
      if (data.type === 'scores') ok(data.scores);
      if (data.type === 'error') fail(new Error(data.message));
    };
    worker.onerror = e => { worker.terminate(); worker = null; fail(e); };
    worker.postMessage(images);
  });
}

function apply(crop) {
  video.crop = crop;
  video.style.transform = crop
    ? `scale(${1 / crop.s}) translate(${-crop.x * 100}%, ${-crop.y * 100}%)` + (video.classList.contains('mirror') ? ' translateX(100%) scaleX(-1)' : '')
    : '';
  $('wide').hidden = !crop;
  $('reframe').textContent = crop ? 'Otra opción' : 'Auto encuadre';
}

function reset() {
  run++;
  options = [];
  apply(null);
  say('');
}

function show() {
  apply(options[index]);
  say(`Opción ${index + 1} de ${options.length}, zoom ${(1 / options[index].s).toFixed(1)}×`);
}

$('reframe').onclick = async () => {
  if (options.length) { index = (index + 1) % options.length; return show(); }
  if (!video.srcObject || !video.videoWidth) return say('Primero activa la cámara.');
  let known;
  try { known = localStorage.getItem('lumen-model'); } catch {}
  if (!known && !confirm('La primera vez se descarga un modelo de unos 90 MB (mejor con wifi). ¿Continuar?')) return;
  const id = ++run;
  $('reframe').disabled = true;
  video.dataset.busy = '1';
  try {
    say('Preparando la IA…');
    const view = grab();
    const list = [{ x: 0, y: 0, s: 1 }, ...candidates(view)];
    const scores = await rank(list.map(c => pixels(view, c, 224)));
    try { localStorage.setItem('lumen-model', '1'); } catch {}
    if (id === run) {
      options = list.slice(1).map((c, i) => ({ ...c, score: scores[i + 1] })).sort((a, b) => b.score - a.score);
      index = 0;
      show();
      if (scores[0] > options[0].score) say('La IA puntúa un poco mejor la vista completa. Este es su mejor recorte.');
    }
  } catch (error) {
    console.error(error);
    say('No se pudo usar el modelo. Revisa la conexión e intenta de nuevo.');
  }
  $('reframe').disabled = false;
  delete video.dataset.busy;
};
$('wide').onclick = reset;
for (const [element, event] of [[video, 'emptied'], [video, 'resize'], [$('ratio'), 'click'], [$('zoom'), 'input']]) element.addEventListener(event, reset);
