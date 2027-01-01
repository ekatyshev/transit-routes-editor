import { expect, test } from 'vitest';
import { removeRelation } from '../src/model/create';
import { toAdiff } from '../src/osm/adiff';
import { N, Rel, W, world } from './helpers';

test('the file for a change viewer has both states with positions, and needs no server', () => {
  const d = world(N(1, 0, 0), N(2, 1, 0), N(3, 2, 0), W(10, [1, 2]), W(11, [2, 3]), Rel(50, 'n1@platform w10'), Rel(51, 'w11'), Rel(52, 'w99'));
  d.change('x', tx => { tx.members(50, ms => [...ms, { type: 'way', ref: 11, role: '' }]); removeRelation(tx, 51); tx.create({ type: 'node', lat: 0.5, lon: 0.25, tags: { name: 'A & "B"' } }); tx.tags('relation', 52, t => ({ ...t, ref: '9' })); });
  const x = toAdiff(d), part = (id: number) => x.split('\n').find(l => l.includes(`<relation id="${id}"`))!;
  expect(x).toContain('generator="Overpass API');
  const [old, now] = part(50).split('</old>');
  expect(part(50)).toMatch(/^.*<action type="modify"><old>/);
  expect(old).toContain('<member type="node" ref="1" role="platform" lat="0" lon="0">'); expect(old).not.toContain('ref="11"');
  expect(now).toContain('<member type="way" ref="11" role=""><nd ref="2" lat="0" lon="0.001"/><nd ref="3" lat="0" lon="0.002"/></member>');
  expect(part(51)).toContain('<action type="delete"><old>'); expect(part(51)).toContain('visible="false"');
  expect(part(52)).toContain('<member type="way" ref="99" role=""></member>');
  expect(x).toMatch(/<action type="create"><node id="-1" version="0" lat="0.5" lon="0.25"><tag k="name" v="A &#38; &#34;B&#34;"\/>/);
});
