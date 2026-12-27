// reframe-worker.js: puntúa recortes con CLIP + predictor estético, sin enviar imágenes a internet.
import { AutoProcessor, CLIPVisionModelWithProjection, RawImage } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5';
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

onmessage = async ({ data: images }) => {
  try {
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
