/**
 * How the line of the open route turns. It is drawn beside the road at a distance that stays the same on the screen, so all of this is in
 * pixels (y points down) and holds for one zoom.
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

/** A point of the line as it is drawn. `at` is how far along the road it belongs, so that the part beside one road can be found again. */
export interface Spot extends Px {
  at: number;
}
/** `bent`: how far the road has turned until here, in radians to the right. */
interface Bent extends Spot {
  bent: number;
}
const U_TURN = (172 * Math.PI) / 180;
/** The line beside the road before its corners are rounded: around the outside of a turn in an arc, on the inside with both ends, which then cross. */
function shifted(c: Px[], off: number): Bent[] {
  const p: Bent[] = [];
  let bent = 0;
  let run = 0;
  c.forEach((q, i) => {
    const d = i ? len(c[i - 1], q) : 0;
    run += d;
    if (!p.length || len(p[p.length - 1], q) > 0.01) p.push({ x: q.x, y: q.y, at: run, bent: 0 });
  });
  if (p.length < 2) return p;
  const out: Bent[] = [],
    put = (q: Spot, d: Px) => out.push({ ...add(q, right(d), off), at: q.at, bent });
  put(p[0], unit(p[0], p[1]));
  for (let i = 1; i < p.length - 1; i++) {
    const u = unit(p[i - 1], p[i]),
      v = unit(p[i], p[i + 1]);
    let turn = turnOf(u, v);
    // Where the route turns back on the spot, the line goes round the end of the road.
    if (Math.abs(turn) > U_TURN) turn = -Math.sign(off || 1) * Math.abs(turn);
    if (Math.abs(turn) < 0.02 || !off) put(p[i], unit(add(p[i], u, -1), add(p[i], v, 1)));
    else if (turn * off > 0) {
      put(p[i], u);
      bent += turn;
      put(p[i], v);
    } else {
      const n = Math.max(1, Math.ceil(Math.abs(turn) / 0.4));
      for (let k = 0; k <= n; k++) {
        const a = (turn * k) / n;
        put(p[i], { x: u.x * Math.cos(a) - u.y * Math.sin(a), y: u.x * Math.sin(a) + u.y * Math.cos(a) });
      }
      bent += turn;
    }
  }
  put(p[p.length - 1], unit(p[p.length - 2], p[p.length - 1]));
  return out;
}
const cross = (a: Px, b: Px, c: Px) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
/** Where two pieces cross, as a part of each. */
function meet(a: Px, b: Px, c: Px, d: Px): [number, number] | null {
  const k = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
  if (Math.abs(k) < 1e-9) return null;
  const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / k,
    s = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / k;
  return t >= 0 && t <= 1 && s >= 0 && s <= 1 ? [t, s] : null;
}
/**
 * On the inside of a turn the line beside the road crosses itself, and what lies beyond that point is cut off.
 * A loop that the route really drives stays: it goes round the other way, or the road there turns to the other side.
 */
function uncrossed(c: Bent[], off: number): Spot[] {
  if (!off) return c;
  const most = 14 * Math.abs(off) + 30,
    out: Spot[] = [c[0]],
    side = Math.sign(off);
  for (let i = 0; i < c.length - 1; ) {
    const a = out[out.length - 1],
      b = c[i + 1];
    let cut: { j: number; p: Spot } | null = null;
    for (let j = i + 2, inner = false; j < c.length - 1 && c[j].at - b.at <= most; j++) {
      inner ||= c[j].at === c[j - 1].at && len(c[j], c[j - 1]) > 0.01;
      const x = inner ? meet(a, b, c[j], c[j + 1]) : null;
      if (!x) continue;
      const p = add(a, { x: b.x - a.x, y: b.y - a.y }, x[0]);
      let area = 0;
      for (let k = i + 1; k < j; k++) area += cross(p, c[k], c[k + 1]);
      if (area * side < 0 && (c[j].bent - c[i].bent) * side > -2)
        cut = { j, p: { ...p, at: (a.at + (b.at - a.at) * x[0] + c[j].at + (c[j + 1].at - c[j].at) * x[1]) / 2 } };
    }
    if (cut) {
      out.push(cut.p);
      i = cut.j;
    } else {
      out.push(b);
      i++;
    }
  }
  return out;
}
/** Corners become curves, also where several short pieces make up one turn: near them each point is the mean of the line around it. */
function smooth(c: Spot[], size: number): Spot[] {
  const at = [0];
  for (let i = 1; i < c.length; i++) at.push(at[i - 1] + len(c[i - 1], c[i]));
  const all = at[at.length - 1],
    near = 2.5 * size,
    zones: [number, number][] = [];
  for (let i = 1; i < c.length - 1; i++)
    if (Math.abs(turnOf(unit(c[i - 1], c[i]), unit(c[i], c[i + 1]))) > 0.05) {
      const z = zones[zones.length - 1],
        from = Math.max(0, at[i] - near),
        to = Math.min(all, at[i] + near);
      z && from <= z[1] ? (z[1] = to) : zones.push([from, to]);
    }
  if (!zones.length) return c;
  let k = 0;
  const on = (s: number): Spot => {
    while (k < c.length - 2 && at[k + 1] < s) k++;
    while (k > 0 && at[k] > s) k--;
    const t = at[k + 1] > at[k] ? (s - at[k]) / (at[k + 1] - at[k]) : 0,
      a = c[k],
      b = c[k + 1];
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, at: a.at + (b.at - a.at) * t };
  };
  const mean = (s: number): Spot => {
    // It gets narrower towards the ends of the line, which stay where they are.
    const w = Math.min(size, s / 2.5, (all - s) / 2.5);
    if (w < 0.05) return on(s);
    let x = 0,
      y = 0,
      sum = 0;
    for (let i = -6; i <= 6; i++) {
      const q = on(s + (i / 6) * 2.5 * w),
        g = Math.exp(-((i / 6) ** 2) * 3.125);
      x += q.x * g;
      y += q.y * g;
      sum += g;
    }
    return { x: x / sum, y: y / sum, at: on(s).at };
  };
  const out: Spot[] = [];
  let i = 0;
  for (const [from, to] of zones) {
    for (; i < c.length && at[i] < from; i++) out.push(c[i]);
    const n = Math.max(2, Math.ceil((to - from) / Math.max(1.2, size / 3)));
    for (let j = 0; j <= n; j++) out.push(mean(from + ((to - from) * j) / n));
    while (i < c.length && at[i] <= to) i++;
  }
  for (; i < c.length; i++) out.push(c[i]);
  out[0] = c[0];
  out[out.length - 1] = c[c.length - 1];
  return out;
}
/** The line beside the road, ready to be drawn: `radius` is how wide its corners turn. */
export const beside = ({ c, off }: Stretch, radius: number): Spot[] => {
  const s = shifted(c, off);
  return s.length < 3 ? s : smooth(uncrossed(s, off), radius * 0.55);
};
/** The same for a road that is closed: it starts in the middle of the longest piece, so that its ends meet without a notch. */
export function besideRing(s: Stretch, radius: number): Px[] {
  const c = s.c.slice(0, -1),
    next = (i: number) => c[(i + 1) % c.length];
  let at = 0;
  c.forEach((p, i) => {
    if (len(p, next(i)) > len(c[at], next(at))) at = i;
  });
  const a = c[at],
    b = next(at),
    mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  return beside({ c: [mid, ...c.slice(at + 1), ...c.slice(0, at + 1), { ...mid }], off: s.off }, radius);
}
/** The part of a drawn line that belongs to the road between two places along it. */
export function partOf(c: Spot[], from: number, to: number): Px[] {
  const out: Px[] = [],
    at = (a: Spot, b: Spot, s: number): Px => {
      const t = (s - a.at) / (b.at - a.at);
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    };
  for (let i = 1; i < c.length; i++) {
    const a = c[i - 1],
      b = c[i];
    if (b.at < from || a.at > to || (a.at === b.at && (a.at <= from || a.at >= to))) continue;
    if (!out.length) out.push(a.at < from ? at(a, b, from) : a);
    out.push(b.at > to ? at(a, b, to) : b);
  }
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
  if (size > (turn * a.off > 0 ? U_TURN : BACK)) {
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
