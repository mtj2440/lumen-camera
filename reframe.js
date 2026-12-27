import { bonus } from './taste.js';
// reframe.js: «Auto encuadre». Prueba recortes de la vista y acerca al que el modelo puntúa mejor.
const $ = id => document.getElementById(id);
const video = $('video');
let worker, timer, run = 0;

$('frame').insertAdjacentHTML('beforeend', '<div id="reframeBar"><button id="reframe">Foto automática V8</button><button id="burst">Ráfaga</button><button id="wide" hidden>Cancelar</button></div>');

function say(text) {
  clearTimeout(timer);
  $('toast').textContent = text;
  timer = setTimeout(() => $('toast').textContent = '', 8000);
}

const canvas = (width, height) => Object.assign(document.createElement('canvas'), { width, height });

// La vista completa, tal como se ve en pantalla.
function grab(size = 960, source = video) {
  const box = $('frame').getBoundingClientRect();
  const vw = source.videoWidth ?? source.width, vh = source.videoHeight ?? source.height, aspect = box.width / box.height;
  const cw = Math.min(vw, vh * aspect), ch = Math.min(vh, vw / aspect);
  const view = canvas(Math.round(size * Math.min(1, aspect)), Math.round(size * Math.min(1, 1 / aspect)));
  const ctx = view.getContext('2d');
  if (video.classList.contains('mirror')) { ctx.translate(view.width, 0); ctx.scale(-1, 1); }
  ctx.drawImage(source, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, view.width, view.height);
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
// ¿Paisaje? Cielo arriba o mucha vegetación (cálculo de color, no IA).
function scenic(view) {
  const { data } = pixels(view, { x: 0, y: 0, s: 1 }, 48);
  let sky = 0, green = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2], lum = (r + g + b) / 3;
    if (i < data.length / 3 && ((b > r + 10 && lum > 90) || lum > 185)) sky++;
    if (g > r * 1.08 && g > b * 1.08) green++;
  }
  return sky / (48 * 16) > .25 || green / (48 * 48) > .3;
}

function candidates(view) {
  const far = scenic(view);
  return [.65, .5, .38].flatMap(s => {
    const all = [], best = [];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const c = { x: i * (1 - s) / 3, y: j * (1 - s) / 3, s };
      if (far && c.y + c.s > .8) continue;
      all.push({ ...c, interest: interest(pixels(view, c, 48)) });
    }
    for (const c of all.sort((a, b) => b.interest - a.interest)) {
      if (best.length < 3 && best.every(o => overlap(o, c) < .6)) best.push(c);
    }
    return best;
  });
}

// El modelo atiende un pedido a la vez.
let queue = Promise.resolve();
export function analyze(images, onStep = () => {}) {
  const job = queue.then(() => new Promise((ok, fail) => {
    worker ??= new Worker(new URL('reframe-worker.js?v=8', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.type === 'download') say(`Descargando el modelo: ${data.percent} %`);
      if (data.type === 'step') onStep(data.done, data.total);
      if (data.type === 'scores' || data.type === 'things') ok(data);
      if (data.type === 'error') fail(new Error(data.message));
    };
    worker.onerror = e => { worker.terminate(); worker = null; fail(e); };
    worker.postMessage(images);
  }));
  queue = job.catch(() => {});
  return job;
}

// Puntaje estético general más lo aprendido de tus notas.
export async function rank(images, onStep, edits = []) {
  const { scores, embeddings } = await analyze(images, onStep);
  return scores.map((s, i) => s + bonus(embeddings[i], edits[i]));
}

function apply(crop) {
  video.crop = crop;
  video.style.transform = crop
    ? `scale(${1 / crop.s}) translate(${-crop.x * 100}%, ${-crop.y * 100}%)` + (video.classList.contains('mirror') ? ' translateX(100%) scaleX(-1)' : '')
    : '';
  $('wide').hidden = !crop;
  $('reframe').textContent = 'Foto automática V8';
}

function reset() {
  $('freeze')?.remove();
  run++;
  apply(null);
  say('');
}

const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const sample = () => pixels(grab(), { x: 0, y: 0, s: 1 }, 32).data;
const change = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;

// Espera a que la imagen esté quieta.
async function steady() {
  for (let i = 0; i < 15; i++) {
    const before = sample();
    await sleep(350);
    if (change(before, sample()) < 9) return true;
  }
  return false;
}

// Foto automática: elige el encuadre, acerca y dispara.
$('reframe').onclick = async () => {
  if (!video.srcObject || !video.videoWidth) return say('Primero activa la cámara.');
  let known;
  try { known = localStorage.getItem('lumen-model'); } catch {}
  if (!known && !confirm('La primera vez se descarga un modelo de unos 90 MB (mejor con wifi). ¿Continuar?')) return;
  reset();
  if ($('ai').getAttribute('aria-pressed') === 'true') $('ai').click();
  const id = run;
  $('reframe').disabled = true;
  $('wide').hidden = false;
  video.dataset.busy = '1';
  try {
    say('Sostén el celular quieto…');
    if (!await steady()) say('Hay mucho movimiento. Apoya el celular y vuelve a tocar.');
    else if (id === run) {
      const still = await createImageBitmap(video);
      const view = grab();
      // Congela en pantalla la foto capturada.
      const freeze = Object.assign(grab(2400), { id: 'freeze' });
      // Estilo en línea: no depende de que styles.css se haya actualizado.
      freeze.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transform-origin:0 0;transition:transform .8s ease';
      if (id === run) video.after(freeze);
      await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
      say('Foto capturada: ya puedes mover el celular. Eligiendo encuadre…');
      const best = await chooseCrop(view, freeze);
      try { localStorage.setItem('lumen-model', '1'); } catch {}
      if (id === run) {
        // La foto ya está guardada en memoria; aquí solo se muestra el zoom.
        showCrop(freeze, best);
        $('wide').hidden = false;
        await sleep(1200);
        if (id !== run) return void ($('reframe').disabled = false, delete video.dataset.busy);
        video.frozen = still;
        $('shutter').click();
        delete video.frozen;
      }
    }
  } catch (error) {
    console.error(error);
    say('No se pudo usar el modelo. Revisa la conexión e intenta de nuevo.');
  }
  $('reframe').disabled = false;
  if (!video.crop) $('wide').hidden = true;
  delete video.dataset.busy;
};
$('viewer').addEventListener('close', reset);
// Nitidez: fuerza de los bordes más definidos. Lo borroso casi no tiene.
function sharpness({ data }) {
  const edges = [];
  for (let i = 1600; i < data.length - 1600; i += 8) edges.push(Math.abs(4 * data[i + 1] - data[i - 3] - data[i + 5] - data[i - 1599] - data[i + 1601]));
  return edges.sort((a, b) => a - b)[Math.floor(edges.length * .95)];
}

// Siempre acerca: apunta a cosas concretas, compara recortes y lo borroso resta.
async function chooseCrop(view, hd) {
  say('Buscando árboles, montañas, personas y más…');
  let things = [];
  try { things = (await analyze({ locate: pixels(view, { x: 0, y: 0, s: 1 }, 512) })).things; }
  catch (error) { console.error(error); }
  const far = scenic(view);
  // En paisajes se ignoran las matas, flores y rocas cercanas de la parte baja.
  const aimed = things.filter(t => !(far && t.y + t.h / 2 > .65 && ['planta', 'flor', 'roca'].includes(t.name))).map(t => {
    const s = Math.max(.32, Math.min(.75, Math.max(t.w, t.h) * 1.2));
    const place = center => Math.max(0, Math.min(1 - s, center - s / 2));
    return { x: place(t.x + t.w / 2), y: place(t.y + t.h / 2), s, name: t.name, extra: .3 * t.weight };
  });
  const list = [...aimed, ...candidates(view)];
  const scores = await rank(list.map(c => pixels(view, c, 224)), (n, all) => say(`Eligiendo encuadre: ${n} de ${all}. Ya puedes moverte.`));
  const sharp = list.map(c => sharpness(pixels(hd, c, 400)));
  const top = Math.max(...sharp) || 1;
  const total = scores.map((s, i) => s + (list[i].extra ?? 0) - .6 * (1 - sharp[i] / top));
  return list[total.indexOf(Math.max(...total))];
}

function showCrop(freeze, crop) {
  video.crop = crop;
  freeze.style.transform = `scale(${1 / crop.s}) translate(${-crop.x * 100}%, ${-crop.y * 100}%)`;
  say(`Encuadre elegido${crop.name ? `: ${crop.name}` : ''}, zoom ${(1 / crop.s).toFixed(1)}×`);
}

// Toma 6 fotos seguidas y se queda con la mejor.
$('burst').onclick = async () => {
  if (video.dataset.busy) return;
  if (!video.srcObject || !video.videoWidth) return say('Primero activa la cámara.');
  let known;
  try { known = localStorage.getItem('lumen-model'); } catch {}
  if (!known && !confirm('La primera vez se descarga un modelo de unos 90 MB (mejor con wifi). ¿Continuar?')) return;
  reset();
  if ($('ai').getAttribute('aria-pressed') === 'true') $('ai').click();
  const id = run, shots = [];
  $('burst').disabled = $('reframe').disabled = true;
  $('wide').hidden = false;
  video.dataset.busy = '1';
  try {
    for (let i = 0; i < 6 && id === run; i++) {
      say(`Ráfaga: ${i + 1} de 6. Sigue apuntando.`);
      shots.push(await createImageBitmap(video));
      await sleep(300);
    }
    if (id === run) {
      say('Listo, ya puedes moverte. Eligiendo la mejor…');
      const inputs = shots.map(s => pixels(grab(960, s), { x: 0, y: 0, s: 1 }, 224));
      const sharp = shots.map(s => sharpness(pixels(grab(960, s), { x: 0, y: 0, s: 1 }, 400)));
      const scores = await rank(inputs, (n, total) => say(`Comparando fotos: ${n} de ${total}`));
      try { localStorage.setItem('lumen-model', '1'); } catch {}
      if (id === run) {
        const top = Math.max(...sharp) || 1;
        const total = scores.map((s, i) => s + sharp[i] / top);
        const best = total.indexOf(Math.max(...total));
        const freeze = Object.assign(grab(2400, shots[best]), { id: 'freeze' });
        freeze.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transform-origin:0 0;transition:transform .8s ease';
        video.after(freeze);
        say(`Elegí la foto ${best + 1} de 6. Ahora busco el encuadre…`);
        await sleep(400);
        const crop = await chooseCrop(grab(960, shots[best]), freeze);
        if (id === run) {
          showCrop(freeze, crop);
          await sleep(1200);
        }
        if (id === run) {
          video.frozen = shots.splice(best, 1)[0];
          $('shutter').click();
          delete video.frozen;
        }
      }
    }
  } catch (error) {
    console.error(error);
    say('No se pudo completar la ráfaga. Revisa la conexión e intenta de nuevo.');
  }
  shots.forEach(s => s.close());
  $('burst').disabled = $('reframe').disabled = false;
  if (!$('freeze')) $('wide').hidden = true;
  delete video.dataset.busy;
};

$('wide').onclick = reset;
for (const [element, event] of [[video, 'emptied'], [$('ratio'), 'click'], [$('zoom'), 'input']]) element.addEventListener(event, reset);
