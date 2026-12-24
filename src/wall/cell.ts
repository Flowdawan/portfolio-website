/**
 * Edge length of a cube: about 6,000 cubes on a laptop, fewer and still chunky
 * on a phone. The layout also runs this as an inline script before the first
 * paint, so it must not use anything from outside its own body.
 */
export function cellFor(width: number, height: number) {
  const ideal = Math.sqrt((width * height) / (width < 700 ? 2100 : 5600));
  return width / Math.round(width / Math.min(26, Math.max(11, ideal)));
}
