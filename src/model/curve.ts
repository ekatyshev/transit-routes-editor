/**
 * How the line of the open route turns. It is drawn beside the road at a distance that stays the same on the screen, so all of this is in
 * pixels (y points down) and holds for one zoom. The map moves the line away from the road, so what is rounded here is the line along the road.
 */
export interface Px {
  x: number;
  y: number;
}
/** A stretch of the line, `off` pixels to the right of the road; less than 0 is to the left. */
export interface Stretch {
  c: Px[];
  off: number;
}

const len = (a: Px, b: Px) => Math.hypot(b.x - a.x, b.y - a.y);
const unit = (a: Px, b: Px): Px => {
  const d = len(a, b) || 1;
  return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
};
const add = (p: Px, d: Px, k: number): Px => ({ x: p.x + d.x * k, y: p.y + d.y * k });
const right = (d: Px): Px => ({ x: -d.y, y: d.x });
/** From one heading to the other in radians, positive to the right. */
const turnOf = (u: Px, v: Px) => Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y);
const STEP = 0.2,
  BACK = (150 * Math.PI) / 180;

/** Each corner becomes an arc, such that the line beside the road turns with this radius. It is smaller where the pieces are short. */
export function rounded({ c, off }: Stretch, radius: number): Px[] {
  const p = c.filter((q, i) => !i || i === c.length - 1 || len(c[i - 1], q) > 0.01),
    far = Math.abs(off),
    out = [p[0]];
  for (let i = 1; i < p.length - 1; i++) {
    const u = unit(p[i - 1], p[i]),
      v = unit(p[i], p[i + 1]),
      turn = turnOf(u, v),
      half = Math.tan(Math.abs(turn) / 2),
      inner = turn * off > 0;
    const room = Math.min(
      len(p[i - 1], p[i]) * (i === 1 ? 1 : 0.5),
      len(p[i], p[i + 1]) * (i === p.length - 2 ? 1 : 0.5),
    );
    const r = Math.min(inner ? far + radius : Math.max(radius - far, 4), room / half);
    // On the inside an arc that is too small would cross itself. There the corner stays.
    if (Math.abs(turn) < 0.1 || Math.abs(turn) > BACK || (inner && r < far + 1.5)) {
      out.push(p[i]);
      continue;
    }
    const from = add(p[i], u, -r * half),
      side = Math.sign(turn),
      mid = add(from, right(u), r * side),
      n = Math.ceil(Math.abs(turn) / STEP),
      a = Math.atan2(from.y - mid.y, from.x - mid.x);
    for (let k = 0; k <= n; k++)
      out.push({ x: mid.x + r * Math.cos(a + (turn * k) / n), y: mid.y + r * Math.sin(a + (turn * k) / n) });
  }
  if (p.length > 1) out.push(p[p.length - 1]);
  return out;
}

/** A curve that leaves a along u and arrives at b along v, where the line has changed its heading by `turn`. */
function bend(a: Px, u: Px, b: Px, v: Px, handle: number, n: number): Px[] {
  const p = add(a, u, handle),
    q = add(b, v, -handle);
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n,
      s = 1 - t,
      f = (k: 'x' | 'y') => s * s * s * a[k] + 3 * s * s * t * p[k] + 3 * s * t * t * q[k] + t * t * t * b[k];
    return { x: f('x'), y: f('y') };
  });
}
/**
 * Two stretches that follow each other at a point but do not lie in one line, because the route turns back there or its distance from the road
 * changes. Both are shortened where they have to be, and the curve between them is returned. It is drawn just where it is, not beside anything.
 */
export function connect(a: Stretch, b: Stretch, radius: number): Px[] | null {
  const p = b.c[0],
    from = a.c[a.c.length - 2],
    to = b.c[1],
    u = unit(from, p),
    v = unit(p, to),
    turn = turnOf(u, v),
    size = Math.abs(turn);
  const end = (k: number) => add(add(p, u, k), right(u), a.off),
    start = (k: number) => add(add(p, v, k), right(v), b.off);
  if (size > BACK) {
    const far = (Math.abs(a.off) + Math.abs(b.off)) / 2,
      side = Math.sign(a.off);
    // Around the end of the road: to the left where the line is on the right.
    const sweep = turn * side > 0 ? 2 * Math.PI - size : size;
    return far < 0.5
      ? null
      : bend(end(0), u, start(0), v, (4 / 3) * Math.tan(sweep / 4) * far, Math.ceil(sweep / STEP));
  }
  const room = [len(from, p), len(p, to)];
  let cut: [number, number], handle: number;
  if (Math.abs(Math.sin(turn)) < 0.4) {
    const d = Math.min(radius, room[0] / 2, room[1] / 2);
    cut = [d, d];
    handle = d;
  } // straight on
  else {
    // How far the first has to go on, and the second to start later, for them to meet in a corner. From there the curve goes back.
    const sin = Math.sin(turn),
      cos = Math.cos(turn),
      meet = [(a.off * cos - b.off) / sin, (a.off - b.off * cos) / sin],
      most = [room[0] * 0.9 + meet[0], room[1] * 0.9 - meet[1]];
    const r = Math.min(radius, Math.min(...most) / Math.tan(size / 2));
    if (r < 1) return null;
    const t = r * Math.tan(size / 2);
    cut = [t - meet[0], meet[1] + t];
    handle = (4 / 3) * Math.tan(size / 4) * r;
  }
  const out = bend(end(-cut[0]), u, start(cut[1]), v, handle, Math.max(6, Math.ceil(size / STEP)));
  a.c[a.c.length - 1] = add(p, u, -cut[0]);
  b.c[0] = add(p, v, cut[1]);
  return out;
}
