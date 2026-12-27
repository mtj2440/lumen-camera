// reframe-worker.js: puntúa recortes con CLIP + predictor estético, sin enviar imágenes a internet.
import { pipeline, AutoProcessor, CLIPVisionModelWithProjection, RawImage } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5';
import { W, B } from './aesthetic-weights.js';

const ID = 'Xenova/clip-vit-base-patch32';
let ready;

const progress_callback = p => {
  if (p.status === 'progress' && p.file.endsWith('.onnx')) postMessage({ type: 'download', percent: Math.round(p.progress) });
};
const load = () => ready ??= Promise.all([
  AutoProcessor.from_pretrained(ID),
  CLIPVisionModelWithProjection.from_pretrained(ID, { dtype: 'q8', progress_callback })
]).catch(e => { ready = null; throw e; });

// Cosas que vale la pena encuadrar: clase del modelo -> [nombre, interés].
const THINGS = { mountain: ['montaña', 1], hill: ['colina', .8], tree: ['árbol', .8], palm: ['palmera', 1], flower: ['flor', 1], plant: ['planta', .4], waterfall: ['cascada', 1], falls: ['cascada', 1], sea: ['mar', .8], lake: ['lago', .8], river: ['río', .8], water: ['agua', .6], person: ['persona', 1], animal: ['animal', 1], car: ['carro', .8], boat: ['barco', .9], ship: ['barco', .9], house: ['casa', .7], building: ['edificio', .6], tower: ['torre', .8], bridge: ['puente', .8], sculpture: ['escultura', .9], fountain: ['fuente', .9], rock: ['roca', .4], minibike: ['moto', .8], bicycle: ['bicicleta', .7] };
let finder;

// Separa cada mancha de la máscara y devuelve su caja (rejilla de 64 x 64).
function boxes(mask, N = 64) {
  const on = i => mask.data[(Math.floor((i / N | 0) * mask.height / N) * mask.width + Math.floor((i % N) * mask.width / N)) * mask.channels] > 127;
  const seen = new Uint8Array(N * N), found = [];
  for (let start = 0; start < N * N; start++) {
    if (seen[start] || !on(start)) continue;
    let x0 = N, y0 = N, x1 = 0, y1 = 0, area = 0;
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop(), x = i % N, y = i / N | 0;
      area++;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const j of [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, i - N, i + N]) {
        if (j >= 0 && j < N * N && !seen[j] && on(j)) { seen[j] = 1; stack.push(j); }
      }
    }
    if (area > N * N * .015) found.push({ x: x0 / N, y: y0 / N, w: (x1 - x0 + 1) / N, h: (y1 - y0 + 1) / N, area: area / N / N });
  }
  return found;
}

async function findThings({ data, width, height }) {
  finder ??= pipeline('image-segmentation', 'Xenova/segformer-b0-finetuned-ade-512-512', { dtype: 'q8' }).catch(e => { finder = null; throw e; });
  const parts = await (await finder)(new RawImage(data, width, height, 4).rgb(), { subtask: 'semantic' });
  return parts.flatMap(({ label, mask }) => {
    const thing = THINGS[label.split(/[;,]/)[0].trim()];
    return thing ? boxes(mask).map(box => ({ ...box, name: thing[0], weight: thing[1] })) : [];
  }).sort((a, b) => b.weight * Math.sqrt(b.area) - a.weight * Math.sqrt(a.area)).slice(0, 6);
}

onmessage = async ({ data: images }) => {
  try {
    if (images.locate) return postMessage({ type: 'things', things: await findThings(images.locate) });
    const [processor, model] = await load();
    const scores = [], embeddings = [];
    for (const { data, width, height } of images) {
      const { image_embeds } = await model(await processor(new RawImage(data, width, height, 4).rgb()));
      const v = image_embeds.data;
      const norm = Math.hypot(...v);
      embeddings.push(Array.from(v, x => x / norm));
      scores.push(v.reduce((sum, x, i) => sum + x / norm * W[i], B));
      postMessage({ type: 'step', done: scores.length, total: images.length });
    }
    postMessage({ type: 'scores', scores, embeddings });
  } catch (error) {
    postMessage({ type: 'error', message: String(error) });
  }
};
