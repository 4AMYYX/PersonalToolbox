/** A bounded, static displacement texture for the bevel of a rounded pane.
 * The centre stays neutral: only the backdrop at the rim bends, never UI text. */
export function createGlassMap(width, height, radius, control = false) {
  if (![width, height, radius].every(Number.isFinite) || width <= 0 || height <= 0 || radius < 0) {
    throw new RangeError('Invalid glass dimensions');
  }
  const limit = 256;
  const ratio = Math.min(1, limit / Math.max(width, height));
  const mapWidth = Math.max(16, Math.round(width * ratio));
  const mapHeight = Math.max(16, Math.round(height * ratio));
  const r = Math.min(radius, width / 2, height / 2);
  const bezel = Math.max(2, Math.min(control ? 8 : 12, Math.min(width, height) / 4));
  const data = new Uint8ClampedArray(mapWidth * mapHeight * 4);
  const distance = (x, y) => {
    const qx = Math.abs(x - width / 2) - (width / 2 - r);
    const qy = Math.abs(y - height / 2) - (height / 2 - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  };
  for (let y = 0; y < mapHeight; y++) {
    for (let x = 0; x < mapWidth; x++) {
      const px = (x + 0.5) * width / mapWidth;
      const py = (y + 0.5) * height / mapHeight;
      const d = -distance(px, py);
      let red = 128, green = 128;
      if (d > 0 && d < bezel) {
        const dx = distance(px + 0.5, py) - distance(px - 0.5, py);
        const dy = distance(px, py + 0.5) - distance(px, py - 0.5);
        const length = Math.hypot(dx, dy) || 1;
        const bend = 106 * Math.sin(Math.PI * d / bezel);
        red += dx / length * bend;
        green += dy / length * bend;
      }
      const index = (y * mapWidth + x) * 4;
      data[index] = Math.round(red);
      data[index + 1] = Math.round(green);
      data[index + 2] = 128;
      data[index + 3] = 255;
    }
  }
  return { width: mapWidth, height: mapHeight, data, scale: control ? 18 : 26 };
}
