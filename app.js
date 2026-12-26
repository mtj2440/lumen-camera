// app.js: conecta la interfaz con la cámara y la galería.
import { Camera } from './camera.js';
import { savePhoto, deletePhoto, listPhotos } from './storage.js';

const $ = id => document.getElementById(id);
const video = $('video');
const camera = new Camera(video);
const RATIOS = { '3:4': 3 / 4, '1:1': 1, '9:16': 9 / 16 };
let prefs = { ratio: '3:4', grid: false };
try { prefs = { ...prefs, ...JSON.parse(localStorage.getItem('lumen')) }; } catch {}
const remember = () => { try { localStorage.setItem('lumen', JSON.stringify(prefs)); } catch {} };

let resume = false, busy = false, current, toastTimer, thumbUrls = [];

function toast(text) {
  $('toast').textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').textContent = '', 3500);
}

function layout() {
  const r = RATIOS[prefs.ratio] ?? .75;
  $('frame').style.setProperty('--r', video.videoWidth > video.videoHeight ? 1 / r : r);
  $('ratio').textContent = prefs.ratio;
  $('gridlines').hidden = !prefs.grid;
  $('grid').setAttribute('aria-pressed', prefs.grid);
}

const ERRORS = {
  NotAllowedError: 'No diste permiso. Toca el candado junto a la dirección, permite la cámara y vuelve a intentar.',
  NotFoundError: 'No se encontró ninguna cámara.',
  NotReadableError: 'Otra app está usando la cámara. Ciérrala y vuelve a intentar.',
  NotSupportedError: 'Abre LUMEN con https en Chrome para usar la cámara.'
};

async function startCamera() {
  $('start').disabled = true;
  $('shutter').disabled = $('flip').disabled = true;
  try {
    await camera.start();
    $('intro').hidden = true;
    $('shutter').disabled = $('flip').disabled = false;
    video.classList.toggle('mirror', camera.facing === 'user');
    layout();
    const { zoom, torch } = camera.caps;
    $('torch').hidden = !torch;
    $('torch').setAttribute('aria-pressed', 'false');
    $('zoomBox').hidden = !zoom;
    if (zoom) {
      const value = camera.track.getSettings().zoom ?? zoom.min;
      Object.assign($('zoom'), { min: zoom.min, max: zoom.max, step: zoom.step || .1, value });
      $('zoomValue').textContent = `${Number(value).toFixed(1)}×`;
    }
  } catch (err) {
    stopCamera(ERRORS[err.name] ?? `No se pudo abrir la cámara (${err.name}).`);
  }
  $('start').disabled = false;
}

function stopCamera(message) {
  camera.stop();
  $('intro').hidden = false;
  $('msg').textContent = message;
  $('torch').hidden = $('zoomBox').hidden = true;
  $('shutter').disabled = $('flip').disabled = true;
}

function view(photo) {
  current = photo;
  URL.revokeObjectURL($('photo').src);
  $('photo').src = URL.createObjectURL(photo.blob);
  $('info').textContent = `${photo.width} × ${photo.height} · ${(photo.blob.size / 1e6).toFixed(1)} MB · ${new Date(photo.id).toLocaleString('es-CO')}`;
  if (!$('viewer').open) $('viewer').showModal();
}

async function renderGallery() {
  const photos = await listPhotos();
  thumbUrls.forEach(URL.revokeObjectURL);
  thumbUrls = [];
  $('empty').hidden = photos.length > 0;
  $('thumbs').replaceChildren(...photos.map(photo => {
    const button = document.createElement('button');
    const img = new Image();
    img.src = URL.createObjectURL(photo.thumb);
    thumbUrls.push(img.src);
    img.alt = `Foto del ${new Date(photo.id).toLocaleString('es-CO')}`;
    button.append(img);
    button.onclick = () => view(photo);
    return button;
  }));
}

async function makeThumb(blob) {
  const bmp = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = 240;
  canvas.height = Math.round(240 * bmp.height / bmp.width);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return new Promise(ok => canvas.toBlob(ok, 'image/jpeg', .8));
}

$('start').onclick = () => {
  globalThis.DeviceMotionEvent?.requestPermission?.().catch(() => {});
  startCamera();
};

$('shutter').onclick = async () => {
  if (busy || !camera.active) return;
  busy = true;
  $('shutter').disabled = true;
  $('frame').classList.add('shot');
  try {
    const shot = await camera.capture(RATIOS[prefs.ratio]);
    const photo = { id: Date.now(), ...shot, thumb: await makeThumb(shot.blob) };
    try { await savePhoto(photo); toast('Foto guardada en la galería'); }
    catch { toast('Sin espacio en la galería. Guarda la foto en el teléfono ahora.'); }
    view(photo);
  } catch {
    toast('No se pudo tomar la foto. Intenta de nuevo.');
  }
  busy = false;
  $('shutter').disabled = !camera.active;
  $('frame').classList.remove('shot');
};

$('flip').onclick = () => {
  camera.facing = camera.facing === 'user' ? 'environment' : 'user';
  startCamera();
};
$('ratio').onclick = () => {
  const keys = Object.keys(RATIOS);
  prefs.ratio = keys[(keys.indexOf(prefs.ratio) + 1) % keys.length];
  remember(); layout();
};
$('grid').onclick = () => { prefs.grid = !prefs.grid; remember(); layout(); };
$('torch').onclick = async () => {
  const on = $('torch').getAttribute('aria-pressed') !== 'true';
  try { await camera.apply({ torch: on }); $('torch').setAttribute('aria-pressed', on); }
  catch { toast('Esta cámara no permitió usar el flash.'); }
};
$('zoom').oninput = async e => {
  $('zoomValue').textContent = `${Number(e.target.value).toFixed(1)}×`;
  try { await camera.apply({ zoom: Number(e.target.value) }); } catch { toast('No se pudo cambiar el zoom.'); }
};

$('openGallery').onclick = async () => {
  try { await renderGallery(); $('gallery').showModal(); }
  catch { toast('El navegador no permite guardar fotos aquí (¿modo incógnito?).'); }
};
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
$('save').onclick = () => {
  const a = document.createElement('a');
  a.href = $('photo').src;
  a.download = `LUMEN_${current.id}.jpg`;
  a.click();
};
$('remove').onclick = async () => {
  if (!confirm('¿Eliminar esta foto? No se puede deshacer.')) return;
  await deletePhoto(current.id);
  $('viewer').close();
  if ($('gallery').open) renderGallery();
};

// Nivel: desviación respecto al ángulo recto más cercano.
addEventListener('devicemotion', ({ accelerationIncludingGravity: g }) => {
  if (!g || g.x === null || Math.hypot(g.x, g.y) < 4) { $('level').style.visibility = 'hidden'; return; }
  const angle = Math.atan2(g.x, g.y) * 180 / Math.PI;
  const tilt = ((angle + 45) % 90 + 90) % 90 - 45;
  $('level').dataset.tilt = tilt;
  $('level').style.visibility = 'visible';
  $('level').classList.toggle('ok', Math.abs(tilt) < 1.5);
  $('level').firstChild.style.transform = `rotate(${tilt}deg)`;
});

// Apaga la cámara al salir de la app.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && camera.active) { resume = true; stopCamera('Cámara en pausa.'); }
  else if (!document.hidden && resume) { resume = false; startCamera(); }
});
video.addEventListener('resize', layout);
layout();
