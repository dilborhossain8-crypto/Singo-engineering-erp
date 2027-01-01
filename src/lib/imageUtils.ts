/**
 * Normalizes an uploaded signature or company seal image on an offscreen canvas:
 * - Caps dimensions so localStorage stays lean and crisp for A4 printing
 * - Optionally removes near-white paper backgrounds so scanned wet-ink signatures
 *   and rubber stamps sit cleanly on the official Singo letterhead
 */
export async function processUploadedStampOrSignature(
  file: File,
  options: { maxWidth: number; maxHeight: number; removeWhiteBg: boolean }
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please upload a PNG, JPG, or WebP image file.');
  }
  if (file.size > 6 * 1024 * 1024) {
    throw new Error('Image file is too large (max 6 MB).');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Unable to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid or unsupported image file.'));
    el.src = dataUrl;
  });

  const scale = Math.min(
    1,
    options.maxWidth / Math.max(1, img.naturalWidth),
    options.maxHeight / Math.max(1, img.naturalHeight)
  );
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;

  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  if (options.removeWhiteBg) {
    const imageData = ctx.getImageData(0, 0, w, h);
    const d = imageData.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const a = d[i + 3];
      if (a === 0) continue;
      // Treat bright low-saturation paper pixels as transparent with soft edge feathering
      const minC = Math.min(r, g, b);
      const maxC = Math.max(r, g, b);
      const sat = maxC - minC;
      if (minC >= 235 && sat <= 24) {
        d[i + 3] = 0;
      } else if (minC >= 205 && sat <= 28) {
        const factor = (235 - minC) / 30;
        d[i + 3] = Math.round(a * Math.max(0, Math.min(1, factor)));
      }
    }
    ctx.putImageData(imageData, 0, 0);
  }

  return canvas.toDataURL('image/png');
}
