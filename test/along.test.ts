import { afterEach, expect, it, vi } from 'vitest';
import { boxesAlong, SandboxBackend, SMALL } from '../src/osm/backend';
import type { LonLat } from '../src/osm/types';

const back = () => new SandboxBackend({ server: 'sandbox', overpass: [], clientId: { live: 'x', sandbox: 'x' } });
const city: LonLat[] = [
  [44.74, 41.75],
  [44.77, 41.73],
  [44.8, 41.7],
  [44.84, 41.68],
];
afterEach(() => vi.unstubAllGlobals());
/** A server that refuses boxes over a size and answers with one point for each. */
function server(most: number) {
  const asked: number[][] = [];
  vi.stubGlobal('fetch', async (u: string) => {
    const b = new URL(u).searchParams.get('bbox')!.split(',').map(Number);
    asked.push(b);
    if ((b[2] - b[0]) * (b[3] - b[1]) > most) return new Response('You requested too many nodes', { status: 400 });
    return new Response(
      JSON.stringify({
        elements: [
          { type: 'node', id: 1, lat: 0, lon: 0 },
          { type: 'node', id: asked.length + 1, lat: b[1], lon: b[0] },
        ],
      }),
    );
  });
  return asked;
}

it('covers the surroundings of a line across a city, but not the whole city', () => {
  const l = boxesAlong(city);
  for (let i = 1; i < city.length; i++)
    for (let k = 0; k <= 50; k++)
      for (const [dx, dy] of [
        [0, 0],
        [0.005, 0],
        [-0.005, 0],
        [0, 0.005],
        [0, -0.005],
      ]) {
        const x = city[i - 1][0] + ((city[i][0] - city[i - 1][0]) * k) / 50 + dx,
          y = city[i - 1][1] + ((city[i][1] - city[i - 1][1]) * k) / 50 + dy;
        expect(l.some(b => b[0] <= x && b[2] >= x && b[1] <= y && b[3] >= y)).toBe(true);
      }
  expect(l.every(b => (b[2] - b[0]) * (b[3] - b[1]) < SMALL)).toBe(true);
  expect(l.reduce((n, b) => n + (b[2] - b[0]) * (b[3] - b[1]), 0)).toBeLessThan(0.112 * 0.082 * 0.75);
  expect(
    boxesAlong([
      [44.78, 41.7],
      [44.785, 41.702],
    ]),
  ).toHaveLength(1);
});
it('reads roads across a city piece by piece, and full pieces in quarters', async () => {
  const asked = server(0.0002),
    got = await back().roadsAlong(city, 'bus', new AbortController().signal);
  const full = asked.filter(b => (b[2] - b[0]) * (b[3] - b[1]) > 0.0002);
  expect(full.length).toBeGreaterThan(0);
  expect(got).toHaveLength(asked.length - full.length + 1); // the point they share comes once
});
it('gives up with the reason when even a corner is refused', async () => {
  const asked = server(0);
  await expect(back().stopsAlong(city, new AbortController().signal)).rejects.toThrow('along this line');
  expect(asked.length).toBeLessThan(20);
});
