// filters.js: la IA reconoce el contenido y elige un filtro (el filtro es procesamiento tradicional).
import { detect, measure } from './ai-analysis.js';

const $ = id => document.getElementById(id);
// [ajustes de color, tono superpuesto, opacidad del tono]
const FILTERS = {
  Original: ['none'],
  Natural: ['contrast(1.06) saturate(1.08)'],
  Cálido: ['saturate(1.18) brightness(1.03)', '#ff9a2e', .45],
  Frío: ['contrast(1.14) saturate(.92)', '#1f6fff', .4],
  Vívido: ['saturate(1.38) contrast(1.1)'],
  Retrato: ['brightness(1.05) contrast(.97) saturate(1.04)', '#ffb08a', .25],
  Cine: ['contrast(1.18) saturate(.85) brightness(1.04)', '#0b6e75', .3]
};

$('photo').insertAdjacentHTML('afterend', `<div id="filterBar">
  <label>Filtro <select id="filter">${Object.keys(FILTERS).map(n => `<option>${n}</option>`).join('')}</select></label>
  <input id="strength" type="range" min="0" max="100" value="80" aria-label="Intensidad del filtro"></div>`);

let original, shown, token = 0;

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

async function render() {
  const id = ++token;
  const [css, tone, alpha] = FILTERS[$('filter').value];
  const canvas = Object.assign(document.createElement('canvas'), { width: original.width, height: original.height });
  const ctx = canvas.getContext('2d');
  ctx.drawImage(original, 0, 0);
  const strength = $('strength').value / 100;
  ctx.globalAlpha = strength;
  ctx.filter = css;
  ctx.drawImage(original, 0, 0);
  ctx.filter = 'none';
  if (tone) {
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = alpha * strength;
    ctx.fillStyle = tone;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  const blob = await new Promise(ok => canvas.toBlob(ok, 'image/jpeg', .95));
  if (id !== token || !blob) return;
  shown = URL.createObjectURL(blob);
  const old = $('photo').src;
  $('photo').src = shown;
  URL.revokeObjectURL(old);
}

// Cada foto que abre el visor y aún no se ha procesado.
$('photo').addEventListener('load', async () => {
  if ($('photo').src === shown) return;
  const id = ++token, source = $('photo').src;
  $('filter').disabled = $('strength').disabled = true;
  try {
    const bitmap = await createImageBitmap(await (await fetch(source)).blob());
    if (id !== token) return;
    original = bitmap;
    $('filter').value = 'Original';
    const scale = 384 / Math.max(bitmap.width, bitmap.height);
    const small = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
    small.getContext('2d').drawImage(bitmap, 0, 0, small.width, small.height);
    $('info').textContent = 'Eligiendo el filtro…';
    const [name, what] = choose(await detect(small, true), measure(small));
    if (id !== token) return;
    $('filter').value = name;
    $('info').textContent = `Detecté ${what}: filtro ${name}`;
    await render();
  } catch (error) {
    console.error(error);
    $('info').textContent = 'No pude elegir el filtro. Puedes escogerlo tú.';
  }
  $('filter').disabled = $('strength').disabled = !original;
});
$('filter').onchange = $('strength').onchange = () => original && render();
$('viewer').addEventListener('close', () => { token++; original = null; });
