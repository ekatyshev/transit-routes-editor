import { expect, it } from 'vitest';
import { boxCentre, boxContains, boxOf, growBox, inBox } from '../src/model/geo';
import { roadMode } from '../src/model/modes';
import { counted, plural } from '../src/model/words';

it('counts in words', () => {
  expect([counted(1, 'route'), counted(0, 'route'), counted(2, 'old road was', 'old roads were')]).toEqual([
    '1 route',
    '0 routes',
    '2 old roads were',
  ]);
  expect(plural(1, 'use')).toBe('use');
});
it('measures boxes', () => {
  const b = boxOf([
    [3, 1],
    [1, 5],
  ]);
  expect(b).toEqual([1, 1, 3, 5]);
  expect(boxOf([[3, 1]], 1)).toEqual([2, 0, 4, 2]);
  expect(growBox(b, 0.5)).toEqual([0, -1, 4, 7]);
  expect(boxCentre(b)).toEqual([2, 3]);
  expect([boxContains(growBox(b, 0.1), b), boxContains(b, growBox(b, 0.1)), boxContains(b, b)]).toEqual([
    true,
    false,
    true,
  ]);
  expect([inBox(b, [2, 2]), inBox(b, [4, 2])]).toEqual([true, false]);
});
it('takes a route of an unknown type for a bus', () => {
  expect([roadMode({ route: 'tram' }), roadMode({ route: 'hovercraft' }), roadMode()]).toEqual(['tram', 'bus', 'bus']);
});
