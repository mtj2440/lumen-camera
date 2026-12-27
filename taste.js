// taste.js: proceso gaussiano que aprende tus notas. Todo queda en este teléfono.
const KEY = 'lumen-gustos-v2';
let data = [], model = null;
try { data = JSON.parse(localStorage.getItem(KEY)) ?? []; } catch {}

const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const gap = (a, b) => a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0);

// Parecido entre dos fotos: aspecto, edición y tipo de escena.
function kernel(x, y, h) {
  const look = Math.exp((dot(x.e, y.e) - 1) / h.look);
  if (!x.a) return look;
  const same = x.s === y.s;
  return look + h.edit * Math.exp(-gap(x.a, y.a) / .6) * (same ? 1 : .25) + (same ? .3 : 0);
}

function forward(L, b) {
  const z = new Float64Array(b.length);
  for (let i = 0; i < b.length; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= L[i][k] * z[k];
    z[i] = s / L[i][i];
  }
  return z;
}

// Ajusta con unos parámetros y mide el error dejando una foto fuera cada vez.
function solve(h, y) {
  const n = data.length;
  const L = data.map(() => new Float64Array(n));
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = kernel(data[i], data[j], h);
    if (i === j) s += h.noise * (1 + (n - 1 - i) / 60); // las notas antiguas pesan menos
    for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
    L[i][j] = i === j ? Math.sqrt(s) : s / L[j][j];
  }
  const inverse = data.map((_, c) => forward(L, data.map((_, i) => +(i === c))));
  const z = forward(L, y);
  const alpha = inverse.map(col => dot(col, z));
  const mse = inverse.reduce((s, col, i) => s + (alpha[i] / dot(col, col)) ** 2, 0) / n;
  return { h, L, alpha, mse };
}

function train() {
  model = null;
  const n = data.length;
  if (n < 3) return;
  const mean = data.reduce((s, d) => s + d.r, 0) / n;
  const y = data.map(d => d.r - mean);
  let best;
  for (const look of [.05, .15, .35]) for (const edit of [.5, 2]) for (const noise of [.6, 1.6]) {
    const m = solve({ look, edit, noise }, y);
    if (!best || m.mse < best.mse) best = m;
  }
  const baseline = y.reduce((s, v) => s + (v * n / (n - 1)) ** 2, 0) / n;
  const skill = baseline ? 1 - best.mse / baseline : 0;
  // La influencia depende de si de verdad acierta más que tu nota promedio.
  model = { ...best, mean, skill, trust: Math.min(1, n / 12) * (.2 + .8 * clamp(2 * skill, 0, 1)) };
}

function predict(x) {
  const k = data.map(d => kernel(x, d, model.h));
  const v = forward(model.L, k);
  return { mean: dot(k, model.alpha), doubt: Math.sqrt(Math.max(0, kernel(x, x, model.h) - dot(v, v))) };
}

// Puntos que se suman al modelo estético. La duda anima a explorar al principio.
export function bonus(e, edit) {
  if (!model) return 0;
  const { mean, doubt } = predict({ e, a: edit?.a, s: edit?.s });
  return model.trust * (.2 * mean + .08 * doubt / Math.sqrt(1 + data.length / 10));
}

// Cruza y muta tus mejores ediciones; devuelve las 2 más prometedoras.
export function propose(e, s, mins) {
  if (!model) return [];
  const good = [...data].sort((a, b) => b.r - a.r).slice(0, Math.ceil(data.length / 2));
  const pick = () => good[Math.floor(Math.random() ** 2 * good.length)].a;
  const pool = Array.from({ length: 300 }, () => {
    const p = pick(), q = pick();
    const a = p.map((x, i) => {
      const gene = Math.random() < .5 ? x : q[i];
      return clamp(gene + (Math.random() < .3 ? (Math.random() - .5) * .5 : 0), mins[i], 1);
    });
    const { mean, doubt } = predict({ e, a, s });
    return { a, value: mean + .5 * doubt };
  }).sort((x, y) => y.value - x.value);
  const second = pool.find(c => gap(c.a, pool[0].a) > .15);
  return [pool[0], second].filter(Boolean).map(c => c.a);
}

export function learn(sample) {
  data = [...data, { ...sample, e: sample.e.map(x => +x.toFixed(4)) }].slice(-150);
  train();
  localStorage.setItem(KEY, JSON.stringify(data));
}

export function forget() {
  data = [];
  model = null;
  localStorage.removeItem(KEY);
}

// Resumen legible: acierto y tendencias de tus notas.
export function report(names) {
  const n = data.length;
  if (!model) return `Faltan ${3 - n} notas para empezar a aprender.`;
  let text = `Aprendido de ${n} fotos. Influencia: ${Math.round(model.trust * 100)} %.`;
  if (n < 5) return text;
  text += model.skill > 0 ? ` Error típico: ±${Math.sqrt(model.mse).toFixed(1)} puntos.` : ' Aún no acierta mejor que tu nota promedio.';
  const center = v => { const m = v.reduce((a, b) => a + b, 0) / n; return v.map(x => x - m); };
  const ratings = center(data.map(d => d.r));
  const trends = names.map((name, i) => {
    const v = center(data.map(d => d.a[i]));
    return { name, c: dot(v, ratings) / (Math.sqrt(dot(v, v) * dot(ratings, ratings)) || 1) };
  }).filter(t => Math.abs(t.c) > .35).sort((a, b) => Math.abs(b.c) - Math.abs(a.c)).slice(0, 3);
  if (trends.length) text += ` Sueles puntuar mejor con ${trends.map(t => `${t.c > 0 ? 'más' : 'menos'} ${t.name.toLowerCase()}`).join(', ')}.`;
  return text;
}
train();
