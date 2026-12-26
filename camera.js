// camera.js: acceso a la cámara, zoom, flash y captura.
export class Camera {
  constructor(video) {
    this.video = video;
    this.facing = 'environment';
    this.caps = {};
  }

  async start() {
    this.stop();
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotSupportedError');
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: this.facing }, width: { ideal: 4032 }, height: { ideal: 3024 } }
    });
    this.video.srcObject = this.stream;
    await this.video.play();
    this.track = this.stream.getVideoTracks()[0];
    // Algunos Android tardan un momento en informar zoom y flash.
    await new Promise(r => setTimeout(r, 350));
    this.caps = this.track.getCapabilities?.() ?? {};
  }

  stop() {
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  get active() { return Boolean(this.stream); }

  apply(setting) { return this.track.applyConstraints({ advanced: [setting] }); }

  // Devuelve un JPEG recortado al centro. ratio = ancho/alto en vertical.
  async capture(ratio) {
    const crop = this.video.crop;
    const frozen = this.video.frozen;
    let source = frozen;
    if (!source && 'ImageCapture' in window) {
      try {
        const shooter = new ImageCapture(this.track);
        const max = await shooter.getPhotoCapabilities().catch(() => null);
        const blob = await shooter.takePhoto(max?.imageWidth?.max
          ? { imageWidth: max.imageWidth.max, imageHeight: max.imageHeight.max } : {});
        source = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      } catch { /* se usa el fotograma de vídeo */ }
    }
    source ??= await createImageBitmap(this.video);

    const { width: w, height: h } = source;
    const target = w > h ? 1 / ratio : ratio;
    const bw = Math.min(w, h * target), bh = Math.min(h, w / target);
    // Recorte del auto encuadre, en coordenadas de lo que se ve en pantalla.
    const { x = 0, y = 0, s = 1 } = crop ?? {};
    const left = this.video.classList.contains('mirror') ? 1 - x - s : x;
    const cw = Math.round(bw * s), ch = Math.round(bh * s);
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    canvas.getContext('2d').drawImage(source, (w - bw) / 2 + left * bw, (h - bh) / 2 + y * bh, bw * s, bh * s, 0, 0, cw, ch);
    source.close();
    const blob = await new Promise((ok, fail) =>
      canvas.toBlob(b => b ? ok(b) : fail(new Error('Sin memoria')), 'image/jpeg', 0.95));
    return { blob, width: cw, height: ch };
  }
}
