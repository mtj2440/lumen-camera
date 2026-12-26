// composition.js: tipo de escena, puntuación orientativa (0-100) e indicaciones.
const ANIMALS = ['bird', 'cat', 'dog', 'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe'];
const STREET = ['car', 'bus', 'truck', 'traffic light', 'stop sign', 'bicycle', 'motorcycle'];
const LANDSCAPE = /seashore|lakeside|\balp\b|valley|volcano|promontory|sandbar|cliff|geyser/;
const BUILDING = /church|castle|palace|monastery|mosque|dome|library|arch|bridge|stupa|barn/;
const ES = { person: 'persona', dog: 'perro', cat: 'gato', bird: 'ave', car: 'carro', bus: 'bus', truck: 'camión', bicycle: 'bicicleta', motorcycle: 'moto', chair: 'silla', couch: 'sofá', 'dining table': 'mesa', 'potted plant': 'planta', bottle: 'botella', cup: 'taza', book: 'libro', laptop: 'portátil', 'cell phone': 'celular', tv: 'televisor', 'traffic light': 'semáforo', backpack: 'morral', vase: 'florero' };

const biggest = list => [...list].sort((a, b) => b.w * b.h - a.w * a.h)[0];

export function evaluate({ objects, faces, labels, stats, tilt }) {
  const face = biggest(faces);
  const person = biggest(objects.filter(o => o.name === 'person'));
  const animal = biggest(objects.filter(o => ANIMALS.includes(o.name)));
  const thing = biggest(objects);
  const subject = face || person || animal || thing;

  const scene = stats.lum < 55 ? 'Fotografía nocturna'
    : (face && face.w * face.h > .02) || (person && person.h > .5) ? 'Retrato'
    : animal ? 'Naturaleza'
    : labels.some(l => LANDSCAPE.test(l)) || (stats.sky > .35 && !person) ? 'Paisaje'
    : labels.some(l => BUILDING.test(l)) || stats.vertical > .45 ? 'Arquitectura'
    : objects.some(o => STREET.includes(o.name)) ? 'Fotografía urbana'
    : stats.green > .3 ? 'Naturaleza'
    : thing ? 'Fotografía de objetos' : 'Escena general';

  const symmetric = stats.symmetry > .72;
  let technique, anchor, target;
  if (subject) {
    anchor = { x: subject.x + subject.w / 2, y: subject.y + subject.h * (face ? .4 : .5) };
    const close = subject.w * subject.h > .25;
    if (symmetric || close) {
      technique = symmetric ? 'Centrado y simetría' : 'Centrado en primer plano';
      target = { x: .5, y: face ? .38 : anchor.y };
    } else {
      technique = stats.space > .7 && subject.w * subject.h < .08 ? 'Espacio negativo' : 'Regla de los tercios';
      target = { x: anchor.x < .5 ? 1 / 3 : 2 / 3, y: face ? 1 / 3 : person ? anchor.y : anchor.y < .5 ? 1 / 3 : 2 / 3 };
    }
  } else {
    technique = symmetric ? 'Simetría' : stats.diagonal > .3 ? 'Líneas guía' : stats.horizon != null ? 'Horizonte en tercios' : 'Equilibrio visual';
  }

  const parts = [];
  const add = (name, value, weight) => parts.push({ name, value: Math.max(0, Math.min(1, value)), weight });
  const cut = subject && (subject.x < .02 || subject.x + subject.w > .98 || (face && face.y < .07));
  if (subject) {
    add('Posición del sujeto', 1 - Math.hypot(anchor.x - target.x, anchor.y - target.y) / .35, 35);
    add('Márgenes', cut ? .25 : 1, 15);
  }
  if (tilt != null) add('Horizonte nivelado', 1 - Math.max(0, Math.abs(tilt) - 1) / 8, 20);
  if (stats.horizon != null && !face) add('Altura del horizonte', 1 - Math.min(Math.abs(stats.horizon - 1 / 3), Math.abs(stats.horizon - 2 / 3)) / .17, scene === 'Paisaje' ? 20 : 8);
  if (symmetric) add('Simetría', stats.symmetry, 15);
  else add('Equilibrio', stats.balance, 15);
  add('Espacio negativo', 1 - Math.abs(stats.space - .55) / .55, 10);
  if (stats.diagonal > .3) add('Líneas guía', 1, 8);

  const empty = !subject && stats.space > .92;
  const score = empty ? null : Math.round(100 * parts.reduce((s, p) => s + p.value * p.weight, 0) / parts.reduce((s, p) => s + p.weight, 0));

  const hints = [];
  if (empty) hints.push('Apunta a una escena con más detalle');
  if (tilt != null && Math.abs(tilt) > 2.5) hints.push('Endereza el horizonte');
  if (stats.lum < 55) hints.push('Hay poca luz: apoya el teléfono y mantenlo quieto');
  if (stats.lum > 205) hints.push('Hay demasiada luz: evita el fondo brillante');
  if (face && face.y < .07) hints.push('Deja más espacio sobre la cabeza');
  else if (cut) hints.push('El sujeto está demasiado cerca del borde');
  if (subject) {
    const dx = target.x - anchor.x, dy = target.y - anchor.y;
    if (Math.abs(dx) > .08) hints.push(`Mueve el teléfono ligeramente hacia la ${dx > 0 ? 'izquierda' : 'derecha'}`);
    if (Math.abs(dy) > .09) hints.push(`Inclina un poco la cámara hacia ${dy > 0 ? 'arriba' : 'abajo'}`);
    if (subject.w * subject.h < .025 && scene !== 'Paisaje') hints.push('Acércate o usa el zoom para destacar el sujeto');
  }
  if (scene === 'Paisaje' && stats.horizon != null && Math.abs(stats.horizon - .5) < .08) hints.push('Lleva el horizonte al tercio superior o inferior');
  if (scene === 'Arquitectura') hints.push('Mantén las líneas verticales rectas');
  if (!hints.length) hints.push(score >= 70 ? 'La composición está equilibrada' : 'Busca un elemento principal más claro');

  const elements = [...new Set([...(face ? ['rostro'] : []), ...objects.map(o => ES[o.name] ?? o.name)])].join(', ');
  return { score, scene, technique, hints, parts, subject, anchor, target, elements };
}
