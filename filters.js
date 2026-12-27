// filters.js: la IA reconoce el contenido y elige un filtro. La edición es procesamiento tradicional.
import { detect, measure } from './ai-analysis.js';
import { rank, analyze } from './reframe.js?v=8';
import { learn, forget, propose, report } from './taste.js';

const $ = id => document.getElementById(id);
function choose({ objects, faces, labels }, { lum, green, sky }) {
  const has = (...names) => objects.some(o => names.includes(o.name));
  const seen = regex => labels.some(l => regex.test(l));
  if (faces.length || objects.some(o => o.name === 'person' && o.h > .5)) return ['Retrato', 'una persona'];
  if (seen(/seashore|sandbar|promontory|lakeside/)) return ['Cálido', 'una playa o la orilla del agua'];
  if (lum < 60) return ['Cine', 'una escena oscura'];
  if (has('car', 'bus', 'truck', 'motorcycle') || seen(/sports car|convertible|racer|limousine|jeep/)) return ['Frío', 'un vehículo'];
  if (green > .2 || sky > .35 || seen(/\balp\b|valley|volcano|cliff/) || has('dog', 'cat', 'bird', 'horse')) return ['Vívido', 'naturaleza o paisaje'];
  return ['Natural', 'una escena general'];
}

const SLIDERS = { luz: 'Luz', contraste: 'Contraste', altas: 'Altas luces', sombras: 'Sombras', negro: 'Punto negro', saturacion: 'Saturación', temperatura: 'Temperatura', matiz: 'Matiz', nitidez: 'Nitidez', desvanecer: 'Desvanecer', vineta: 'Viñeta' };
const POSITIVE = ['nitidez', 'desvanecer', 'vineta'];
const FILTERS = {
  Original: {},
  Natural: { contraste: 10, saturacion: 10, nitidez: 20 },
  Cálido: { temperatura: 55, saturacion: 18, luz: 6 },
  Frío: { temperatura: -55, contraste: 22, nitidez: 30 },
  Vívido: { saturacion: 40, contraste: 18, sombras: 15, nitidez: 25 },
  Retrato: { luz: 8, contraste: -8, sombras: 20, temperatura: 15 },
  Cine: { contraste: 28, saturacion: -20, negro: 20, temperatura: -15, vineta: 35 },
  'Blanco y negro': { saturacion: -100, contraste: 25 }
};

$('photo').insertAdjacentHTML('afterend', `<canvas id="preview" title="Mantén pulsado para ver la original"></canvas>
<div id="compare"><button id="compareOn" aria-pressed="false">Antes y después</button><input id="split" type="range" min="0" max="100" value="50" aria-label="Divisor antes y después" hidden></div>
<div id="editor">
  <label>Filtro <select id="filter">${Object.keys(FILTERS).map(n => `<option>${n}</option>`).join('')}</select></label>
  <label>Intensidad <input id="strength" type="range" min="0" max="100" value="80"></label>
  ${Object.entries(SLIDERS).map(([k, n]) => `<label>${n} <input id="adj-${k}" type="range" min="${POSITIVE.includes(k) ? 0 : -100}" max="100" value="0"></label>`).join('')}
  <button id="aiEdit" class="primary">Editar con IA</button>
  <button id="resetEdit">Restablecer</button>
</div>`);
$('photo').hidden = true;
let scene = 'Natural', original, small, token = 0, frame = 0, holding = false;

function values() {
  const preset = FILTERS[$('filter').value], s = $('strength').value / 100;
  return Object.fromEntries(Object.keys(SLIDERS).map(k => [k, ((preset[k] ?? 0) * s + Number($('adj-' + k).value)) / 100]));
}

function scaled(max) {
  const k = Math.min(1, max / Math.max(original.width, original.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(original.width * k), height: Math.round(original.height * k) });
  c.getContext('2d', { willReadFrequently: true }).drawImage(original, 0, 0, c.width, c.height);
  return c;
}

function process(image, v) {
  const { data: d, width: w, height: h } = image;
  const gain = 2 ** v.luz, black = v.negro * .2, contrast = 1 + v.contraste * .6;
  for (let i = 0; i < d.length; i += 4) {
    const x = (i / 4) % w, y = Math.floor(i / 4 / w);
    let r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
    const l = Math.min(1, (.299 * r + .587 * g + .114 * b) * gain);
    const tone = v.sombras * .35 * (1 - l) ** 2 + v.altas * .35 * l * l;
    const fix = c => (((c * gain - black) / (1 - black) + tone) - .5) * contrast + .5;
    r = fix(r) + v.temperatura * .12;
    g = fix(g) - v.matiz * .1;
    b = fix(b) - v.temperatura * .12;
    const gray = .299 * r + .587 * g + .114 * b;
    const dist = ((x / w - .5) ** 2 + (y / h - .5) ** 2) * 2;
    const shade = 1 - v.vineta * .7 * Math.max(0, dist - .2);
    const out = c => ((gray + (c - gray) * (1 + v.saturacion)) * (1 - v.desvanecer * .25) + v.desvanecer * .15) * shade * 255;
    d[i] = out(r);
    d[i + 1] = out(g);
    d[i + 2] = out(b);
  }
  if (v.nitidez > 0) {
    const src = d.slice(), row = w * 4, a = v.nitidez * .6;
    for (let i = row; i < d.length - row; i++) {
      if (i % 4 === 3 || i % row < 4 || i % row >= row - 4) continue;
      d[i] = src[i] + a * (4 * src[i] - src[i - 4] - src[i + 4] - src[i - row] - src[i + row]);
    }
  }
  return image;
}

function paint(source, target) {
  target.width = source.width;
  target.height = source.height;
  const image = source.getContext('2d').getImageData(0, 0, source.width, source.height);
  target.getContext('2d').putImageData(holding ? image : process(image, values()), 0, 0);
}

function draw() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    if (!small) return;
    paint(small, $('preview'));
    if ($('split').hidden) return;
    // Izquierda: original. Derecha: editada.
    const c = $('preview'), ctx = c.getContext('2d'), x = c.width * $('split').value / 100;
    if (x >= 1) ctx.drawImage(small, 0, 0, x, c.height, 0, 0, x, c.height);
    ctx.fillStyle = '#4aa8ff';
    ctx.fillRect(x - 2, 0, 4, c.height);
  });
}

$('photo').addEventListener('load', async () => {
  const id = ++token;
  original = small = null;
  $('preview').width = 0;
  try {
    const bitmap = await createImageBitmap(await (await fetch($('photo').src)).blob());
    if (id !== token) return;
    original = bitmap;
    small = scaled(900);
    $('filter').value = 'Original';
    $('resetEdit').click();
    $('info').textContent = 'Eligiendo el filtro…';
    const tiny = scaled(384);
    const [name, what] = choose(await detect(tiny, true), measure(tiny));
    if (id !== token) return;
    scene = name;
    $('filter').value = name;
    $('info').textContent = `Detecté ${what}: filtro ${name}`;
  } catch (error) {
    console.error(error);
    $('info').textContent = 'No pude elegir el filtro. Puedes editar a mano.';
  }
  draw();
  if (id === token) aiEdit();
});

$('compareOn').onclick = () => {
  $('split').hidden = !$('split').hidden;
  $('compareOn').setAttribute('aria-pressed', !$('split').hidden);
  draw();
};
$('split').oninput = draw;
$('editor').addEventListener('input', () => { token++; draw(); });
$('resetEdit').onclick = () => {
  $('strength').value = 80;
  for (const k in SLIDERS) $('adj-' + k).value = 0;
  draw();
};
for (const [event, value] of [['pointerdown', true], ['pointerup', false], ['pointerleave', false], ['pointercancel', false]]) {
  $('preview').addEventListener(event, () => { holding = value; draw(); });
}

const wait = ms => new Promise(ok => setTimeout(ok, ms));

// Mueve un control a la vista.
function set(k, value) {
  const input = $('adj-' + k);
  input.value = value;
  return input.parentElement;
}

// Muestra en la foto el resultado final, un ajuste a la vez.
async function replay(best, id) {
  for (const k in SLIDERS) set(k, 0);
  draw();
  await wait(100);
  for (const [k, value] of Object.entries(best)) {
    if (!value || id !== token) continue;
    const row = set(k, 0);
    row.classList.add('active');
    $('editor').scrollTo({ top: row.offsetTop - $('editor').offsetTop - 40, behavior: 'smooth' });
    for (let step = 1; step <= 3 && id === token; step++) {
      set(k, Math.round(value * step / 3));
      $('info').textContent = `Aplicando ${SLIDERS[k]}: ${$('adj-' + k).value}`;
      draw();
      await wait(50);
    }
    await wait(50);
    row.classList.remove('active');
  }
}

// La IA prueba valores y conserva los que el modelo estético puntúa mejor.
async function aiEdit() {
  const id = token;
  if (!original) return;
  let known;
  try { known = localStorage.getItem('lumen-model'); } catch {}
  if (!known && !confirm('La edición con IA descarga una vez un modelo de unos 90 MB. ¿Continuar?')) return;
  $('aiEdit').disabled = true;
  try {
    const c = Object.assign(document.createElement('canvas'), { width: 224, height: 224 });
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(original, 0, 0, 224, 224);
    const base = ctx.getImageData(0, 0, 224, 224);
    const render = v => process(new ImageData(base.data.slice(), 224, 224), Object.fromEntries(Object.keys(SLIDERS).map(k => [k, (v[k] ?? 0) / 100])));
    const vector = v => Object.keys(SLIDERS).map(k => (v[k] ?? 0) / 100);
    const score = list => rank(list.map(render), (n, total) => {
      if (id !== token) return;
      for (const k in SLIDERS) set(k, list[n - 1][k] ?? 0);
      draw();
      $('info').textContent = `La IA está probando: ${n} de ${total}`;
    }, list.map(v => ({ a: vector(v), s: scene })));
    const preset = FILTERS[$('filter').value], strength = $('strength').value / 100;
    const start = Object.fromEntries(Object.entries(preset).map(([k, v]) => [k, Math.round(v * strength)]));
    $('filter').value = 'Original';
    // Ideas del modelo de gustos para esta foto; el modelo de imagen las verifica.
    const look = (await analyze([render({})])).embeddings[0];
    const mins = Object.keys(SLIDERS).map(k => POSITIVE.includes(k) ? 0 : -1);
    const ideas = propose(look, scene, mins).map(a => Object.fromEntries(Object.keys(SLIDERS).map((k, i) => [k, Math.round(a[i] * 100)])));
    const initial = [{}, start, ...ideas];
    const first = await score(initial);
    if (id !== token) return;
    let top = Math.max(...first), best = initial[first.indexOf(top)];
    const tries = ['luz', 'contraste', 'altas', 'sombras', 'negro', 'saturacion', 'temperatura', 'matiz'].flatMap(k =>
      [-3, -2, -1, 1, 2, 3].map(step => ({ k, value: Math.max(-100, Math.min(100, (best[k] ?? 0) + step * (k === 'luz' ? 8 : 12))) })));
    const scores = await score(tries.map(t => ({ ...best, [t.k]: t.value })));
    if (id !== token) return;
    const gains = {};
    tries.forEach((t, i) => { if (scores[i] > top + .03 && scores[i] > (gains[t.k]?.score ?? 0)) gains[t.k] = { ...t, score: scores[i] }; });
    const singles = Object.values(gains).sort((a, b) => b.score - a.score);
    if (singles.length) {
      const all = { ...best, ...Object.fromEntries(singles.map(g => [g.k, g.value])) };
      const one = { ...best, [singles[0].k]: singles[0].value };
      const [a, b] = await score([all, one]);
      if (id !== token) return;
      best = a >= b ? all : one;
    }
    // Nitidez, desvanecer y viñeta: siempre suaves; la IA elige entre seis niveles.
    const soft = [['nitidez', 12, 18, 24, 30, 36, 44], ['desvanecer', 3, 6, 9, 12, 15, 18], ['vineta', 8, 12, 16, 22, 28, 34]];
    const levels = await score(soft.flatMap(([k, ...options]) => options.map(value => ({ ...best, [k]: value }))));
    if (id !== token) return;
    soft.forEach(([k, ...options], i) => {
      const group = levels.slice(i * 6, i * 6 + 6);
      best = { ...best, [k]: options[group.indexOf(Math.max(...group))] };
    });
    try { localStorage.setItem('lumen-model', '1'); } catch {}
    await replay(best, id);
    if (id !== token) return;
    const list = Object.entries(best).filter(([, v]) => v).map(([k, v]) => `${SLIDERS[k]} ${v > 0 ? '+' : ''}${v}`);
    $('info').textContent = list.length ? `Edición de la IA: ${list.join(', ')}` : 'La IA prefirió la foto sin cambios.';
  } catch (error) {
    console.error(error);
    if (id === token) $('info').textContent = 'La IA no pudo editar. Revisa la conexión y toca «Editar con IA».';
  } finally {
    $('aiEdit').disabled = false;
  }
}
$('aiEdit').onclick = aiEdit;

// Nota del 1 al 10.
$('editor').insertAdjacentHTML('beforebegin', `<div id="rating"><p id="learned"></p>
  <div>${Array.from({ length: 10 }, (_, i) => `<button data-n="${i + 1}">${i + 1}</button>`).join('')}</div>
  <button id="forget">Borrar lo aprendido</button></div>`);
const notes = () => [...$('rating').querySelectorAll('[data-n]')];
const ask = () => {
  notes().forEach(b => { b.disabled = false; b.setAttribute('aria-pressed', 'false'); });
  $('learned').textContent = `¿Cuánto te gusta esta foto? ${report(Object.values(SLIDERS))}`;
};
$('photo').addEventListener('load', ask);
for (const button of notes()) button.onclick = async () => {
  if (!original) return;
  notes().forEach(b => b.disabled = true);
  button.setAttribute('aria-pressed', 'true');
  $('learned').textContent = 'Aprendiendo…';
  try {
    const c = Object.assign(document.createElement('canvas'), { width: 224, height: 224 });
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(original, 0, 0, 224, 224);
    const v = values();
    const image = process(ctx.getImageData(0, 0, 224, 224), v);
    const a = Object.keys(SLIDERS).map(k => v[k]), s = scene;
    const { embeddings } = await analyze([image]);
    learn({ e: embeddings[0], a, s, r: Number(button.dataset.n) });
    $('learned').textContent = `Guardado. ${report(Object.values(SLIDERS))}`;
  } catch (error) {
    console.error(error);
    notes().forEach(b => b.disabled = false);
    $('learned').textContent = 'No se pudo guardar la nota. Intenta de nuevo.';
  }
};
$('forget').onclick = () => {
  if (confirm('¿Borrar todo lo que LUMEN aprendió de tus notas?')) { forget(); ask(); }
};

// Exporta a resolución completa.
$('save').onclick = () => {
  if (!original) return;
  const out = document.createElement('canvas');
  holding = false;
  paint(scaled(Infinity), out);
  out.toBlob(blob => {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `LUMEN_${Date.now()}.jpg` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, 'image/jpeg', .95);
};
$('viewer').addEventListener('close', () => { token++; original = small = null; });
