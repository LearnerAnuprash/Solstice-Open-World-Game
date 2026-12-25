/** What several animals are made with: skeletons, lumps of muscle, feet and mouths. */
import { PART } from './sculptor.mjs';

const { sin, cos, PI } = Math;
/** The same scatter every time the models are baked. */
export function dice(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
export const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Bones of the trunk and four legs; each leg is [shoulder, elbow, wrist, knuckle]. */
export function frame({ body, chest, hips, neck1, neck2, head, jaw, ear, tail, fore, hind }) {
  const at = (name, parent, [x, f, u]) => [name, parent, x, f, u];
  const bones = [
    at('body', null, body),
    at('chest', 'body', chest),
    at('hips', 'body', hips),
    at('neck1', 'chest', neck1),
    at('neck2', 'neck1', neck2),
    at('head', 'neck2', head),
    at('jaw', 'head', jaw),
    ...tail.map((p, i) => at(`tail${i + 1}`, i ? `tail${i}` : 'hips', p)),
  ];
  for (const side of ['R', 'L']) {
    const s = side === 'R' ? 1 : -1;
    const m = ([x, f, u]) => [x * s, f, u];
    bones.push(at(`ear${side}`, 'head', m(ear)));
    for (const [name, joints, root] of [
      ['fore', fore, 'chest'],
      ['hind', hind, 'hips'],
    ])
      joints.forEach((p, i) =>
        bones.push(
          at(`${name}${'ABCD'[i]}${side}`, i ? `${name}${'ABCD'[i - 1]}${side}` : root, m(p)),
        ),
      );
  }
  return bones;
}
/** A single lump of muscle or bone. */
export const lump = (bone, x, f, u, w, a, b, k = 0.05, part = 0, more = {}) => ({
  pts: [[x, f, u, w, a, b, bone]],
  k,
  part,
  mirror: x !== 0,
  cap: 1,
  ...more,
});
/** A muscle or a tendon: a line of [x, f, u, thickness], as thick one way as the other. */
export const cord = (bone, k, ...pts) => ({
  k,
  mirror: pts.some((p) => p[0] !== 0),
  cap: 1,
  ref: 'fwd',
  pts: pts.map(([x, f, u, r, r2 = r]) => [x, f, u, r, r2, r2, bone]),
});
/** A crease: the same, cut in. */
export const crease = (k, ...pts) => ({
  k,
  mirror: pts.some((p) => p[0] !== 0),
  cap: 1,
  ref: 'fwd',
  pts: pts.map(([x, f, u, r, r2 = r]) => [x, f, u, r, r2, r2, '']),
});
/**
 * A paw on the ground: `w` half its width, `h` its height, `l` from its middle to its
 * claws. Four toes, each arched at the knuckle, the middle two ahead; pads beneath.
 */
export const paw = (bone, x, f, w, h, l) => [
  {
    k: w * 0.22,
    mirror: true,
    cap: 0.9,
    pts: [
      [x, f - l * 0.35, h * 0.62, w * 0.72, h * 0.5, h * 0.42, bone],
      [x, f + l * 0.25, h * 0.58, w * 0.86, h * 0.4, h * 0.46, bone],
    ],
  },
  ...[-0.68, -0.235, 0.235, 0.68].map((s) => {
    const out = Math.abs(s) > 0.5 ? 0.78 : 1;
    return {
      k: w * 0.045,
      mirror: true,
      cap: 1,
      pts: [
        [x + s * w * 0.86, f + l * 0.12, h * 0.58, w * 0.2, h * 0.3, h * 0.4, bone],
        [x + s * w * 1.02, f + l * 0.52 * out, h * 0.62, w * 0.235, h * 0.33, h * 0.48, bone],
        [x + s * w * 1.06, f + l * 0.86 * out, h * 0.36, w * 0.225, h * 0.3, h * 0.32, bone],
      ],
    };
  }),
];
/** Claws, half drawn in between the hairs of the toes. */
export const claws = (bone, x, f, w, h, l, size, part = PART.horn) =>
  [-0.68, -0.235, 0.235, 0.68].map((s) => {
    const out = Math.abs(s) > 0.5 ? 0.78 : 1;
    const tip = f + l * (0.86 * out) + w * 0.18;
    return {
      bone,
      part,
      sides: 7,
      steps: 2,
      pts: [
        [x + s * w * 1.06, tip - size * 0.2, h * 0.4, size * 0.16, size * 0.24],
        [x + s * w * 1.06, tip + size * 0.45, h * 0.36, size * 0.12, size * 0.18],
        [x + s * w * 1.06, tip + size * 0.85, h * 0.16, size * 0.02, size * 0.03],
      ],
    };
  });
/** Whiskers, fine and springy, from the pads either side of the nose. */
export function whiskers(rng, { x, f, u, gap, length, width, rows = 3, each = 4, tint = 1 }) {
  const out = [];
  for (const s of [1, -1])
    for (let r = 0; r < rows; r++)
      for (let i = 0; i < each; i++)
        out.push({
          root: [s * (x + r * gap * 0.12), f - i * gap, u + (r - (rows - 1) / 2) * gap * 0.75],
          way: [s, 0.25 - i * 0.22, -0.12 + r * 0.16],
          length: length * (0.65 + rng() * 0.4),
          width,
          bone: 'head',
          droop: 0.35,
          segments: 4,
          lift: 0.0001,
          face: [0, 0.4, 1],
          tint,
          fine: true,
        });
  return out;
}
/** Shorten a face: everything ahead of `from` (and above `over`) drawn back toward it. */
export function shorten(spec, from, over, share, deeper = 1) {
  const back = (f) => (f > from ? from + (f - from) * share : f);
  const move = (p, thick = false) => {
    if (p[1] <= from || p[2] < over) return p;
    const q = [...p];
    q[1] = back(p[1]);
    if (thick) for (const i of [3, 4, 5]) if (q[i] !== undefined) q[i] *= deeper;
    return q;
  };
  for (const list of [spec.tubes, spec.cuts, spec.hard])
    for (const part of list) part.pts = part.pts.map((p) => move(p, list === spec.tubes));
  for (const eye of spec.eyes) eye.at = move(eye.at);
  for (const w of spec.whiskers ?? []) w.root = move(w.root);
  if (spec.bite) {
    spec.bite.back = back(spec.bite.back);
    spec.bite.front = back(spec.bite.front);
    spec.bite.line = spec.bite.line.map(([f, u]) => [back(f), u]);
  }
  return spec;
}
export { sin, cos, PI };
