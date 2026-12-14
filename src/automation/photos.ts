// Tiny local luminance samples provide a visual hint only. Never merge or publish a photo based on this score.
export function samplePhoto(img: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 12;
  const ctx = canvas.getContext("2d");
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, 12, 12);
  const rgba = ctx.getImageData(0, 0, 12, 12).data;
  return Array.from({ length: 144 }, (_, i) =>
    Math.round(rgba[4 * i] * 0.299 + rgba[4 * i + 1] * 0.587 + rgba[4 * i + 2] * 0.114),
  );
}
export function similar(a: number[], b: number[]) {
  if (!a.length || a.length !== b.length) return false;
  return a.reduce((sum, x, i) => sum + Math.abs(x - b[i]), 0) / a.length < 9;
}
