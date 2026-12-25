// Where a slope is slick. The wet doesn't lie evenly on a hillside: water seeps out along some of it and leaves
// drift thick there, and a stride away it is stony and drains. The same field says how the ground takes your
// boots (player.js) and where it shines (materials.js, the ground), so what you see is what you will stand on.
// Patches of about 5 to 8 m: sines only, so both sides work out the same number.
const step = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
export function slickPatch(x, z) {
  return step(-0.9, 1.1, Math.sin(x * 0.43 + 1.7 * Math.sin(z * 0.19 + 0.6)) + Math.sin(z * 0.37 + 1.3 * Math.sin(x * 0.27 + 2.1)) + 0.6 * Math.sin((x + z) * 0.71 + 0.9 * Math.sin(x * 0.47 - z * 0.24)));
}
// how much of the ground's slickness is felt in a patch (1) and between them (0), and on a trodden way
export const SLICK_LOW = 0.2, SLICK_SPAN = 1.05, SLICK_TRAIL = 0.2;
export const slickHow = (x, z) => SLICK_LOW + SLICK_SPAN * slickPatch(x, z);
export const SLICK_GLSL = /* glsl */`
float slickHow(vec2 p) {
  float a = sin(p.x * 0.43 + 1.7 * sin(p.y * 0.19 + 0.6)) + sin(p.y * 0.37 + 1.3 * sin(p.x * 0.27 + 2.1)) + 0.6 * sin((p.x + p.y) * 0.71 + 0.9 * sin(p.x * 0.47 - p.y * 0.24));
  return ${SLICK_LOW.toFixed(2)} + ${SLICK_SPAN.toFixed(2)} * smoothstep(-0.9, 1.1, a);
}`;
