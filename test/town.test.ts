import { expect, it } from 'vitest';
import { buildTown } from '../src/demo/town';
import { validateRoute } from '../src/model/validate';
import { Dataset } from '../src/osm/dataset';

it('the sample town contains the flaws it advertises, and clean routes besides', () => {
  const d = new Dataset();
  d.load(buildTown(), 'api');
  const by = (ref: string) =>
    ([...d.all('relation')] as any[])
      .filter(r => r.tags.ref === ref && r.tags.type === 'route')
      .map(r =>
        validateRoute(d, r)
          .filter(i => i.severity !== 'maybe')
          .map(i => i.title),
      );
  if (process.env.SHOW) for (const r of ['1', '2', '3', '4', '5', '7', '10', 'M8', 'T1']) console.log(r, by(r));
  expect(by('3')[0].join()).toMatch(/gap/);
  expect(by('5')[0].join()).toMatch(/gap/);
  expect(by('1')).toEqual([[], []]);
  expect(by('T1')).toEqual([[]]);
});
