import { expect, it } from 'vitest';
import { editorLinks } from '../src/osm/backend';

it('links a saved relation to other editors on the server it came from', () => {
  expect(editorLinks(5, 'live').map(l => l.name)).toEqual(['JOSM', 'iD']);
  expect(editorLinks(5, 'live')[1].url).toBe('https://www.openstreetmap.org/edit?editor=id&relation=5');
  expect(editorLinks(5, 'sandbox').map(l => l.url)).toEqual([
    'https://master.apis.dev.openstreetmap.org/edit?editor=id&relation=5',
  ]);
  expect(editorLinks(-5, 'live')).toEqual([]);
  expect(editorLinks(5, 'demo')).toEqual([]);
});
