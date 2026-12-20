export async function loadImage(src: string) {
  if (src !== "fixture:stamp") return null;
  const width = 192,
    height = 80;
  const gray = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const sun = (x - 130) ** 2 + (y - 26) ** 2 < 17 ** 2;
      const ridge = Math.min(
        18 + Math.abs(x - 65) * 0.8,
        32 + Math.abs(x - 144) * 0.71,
      );
      gray[y * width + x] =
        y >= ridge ? 40 + 2 * (y - ridge) : sun ? 255 : 125 + 1.5 * y;
    }
  return { width, height, gray };
}
