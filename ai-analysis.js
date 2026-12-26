// ai-analysis.js: modelos de MediaPipe (en el teléfono) y medidas de la imagen.
const LIB = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODELS = 'https://storage.googleapis.com/mediapipe-models/';
const cache = {};

// Carga cada recurso una sola vez; si falla, permite reintentar.
const once = (key, make) => cache[key] ??= make().catch(e => { delete cache[key]; throw e; });

const model = (kind, path, options) => once(kind, async () => {
  const [vision, files] = await once('lib', async () => {
    const v = await import(`${LIB}/vision_bundle.mjs`);
    return [v, await v.FilesetResolver.forVisionTasks(`${LIB}/wasm`)];
  });
  return vision[kind].createFromOptions(files, { baseOptions: { modelAssetPath: MODELS + path }, runningMode: 'IMAGE', ...options });
});

export async function detect(canvas, full) {
  const things = await model('ObjectDetector', 'object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite', { scoreThreshold: .4, maxResults: 8 });
  const faces = await model('FaceDetector', 'face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite');
  const scene = full && await model('ImageClassifier', 'image_classifier/efficientnet_lite0/int8/1/efficientnet_lite0.tflite', { maxResults: 5 });
  const box = ({ boundingBox: b }) => ({ x: b.originX / canvas.width, y: b.originY / canvas.height, w: b.width / canvas.width, h: b.height / canvas.height });
  return {
    objects: things.detect(canvas).detections.map(d => ({ ...box(d), name: d.categories[0].categoryName })),
    faces: faces.detect(canvas).detections.map(box),
    labels: scene ? scene.classify(canvas).classifications[0].categories.filter(c => c.score > .15).map(c => c.categoryName) : []
  };
}

const small = document.createElement('canvas');

// Medidas clásicas (no son IA): luz, color, bordes, horizonte y simetría.
export function measure(image) {
  const W = 72, H = Math.round(W * image.height / image.width);
  small.width = W;
  small.height = H;
  const ctx = small.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const g = new Float32Array(W * H);
  let lum = 0, green = 0, sky = 0;
  for (let i = 0; i < g.length; i++) {
    const r = d[i * 4], v = d[i * 4 + 1], b = d[i * 4 + 2];
    lum += g[i] = .299 * r + .587 * v + .114 * b;
    if (v > r * 1.1 && v > b * 1.1) green++;
    if (i < g.length / 3 && b > r + 15 && b >= v - 5 && g[i] > 90) sky++;
  }
  let total = 0, left = 0, flat = 0, vertical = 0, diagonal = 0, diff = 0;
  const rows = new Array(H).fill(0);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    const dx = g[i + 1] - g[i - 1], dy = g[i + W] - g[i - W];
    const e = Math.hypot(dx, dy);
    diff += Math.abs(g[i] - g[y * W + W - 1 - x]);
    if (e < 14) { flat++; continue; }
    total += e;
    if (x < W / 2) left += e;
    const a = Math.abs(Math.atan2(dy, dx) * 180 / Math.PI);
    if (a > 78 && a < 102) rows[y]++;
    else if (a < 12 || a > 168) vertical += e;
    else if ((a > 25 && a < 65) || (a > 115 && a < 155)) diagonal += e;
  }
  const n = (W - 2) * (H - 2);
  const bands = rows.map((v, y) => v + (rows[y - 1] || 0) + (rows[y + 1] || 0));
  const best = Math.max(...bands);
  return {
    lum: lum / g.length, green: green / g.length, sky: sky / (g.length / 3),
    space: flat / n,
    balance: total ? 1 - Math.abs(2 * left - total) / total : 1,
    symmetry: Math.max(0, 1 - diff / n / 50),
    vertical: total ? vertical / total : 0,
    diagonal: total ? diagonal / total : 0,
    horizon: best > W * .6 ? bands.indexOf(best) / H : null
  };
}
