import { afterEach, describe, expect, it } from 'vitest';
import { hexOf } from '../src/model/colours';
import { autoName } from '../src/model/create';
import { colorOf } from '../src/model/modes';
import { fillTemplate, learnRules, ruleFor, STYLES, setNameRules } from '../src/model/names';

afterEach(() => setNameRules(() => []));
describe('templates for names', () => {
  // Names and tags as they are in OSM.
  const real: [string, Record<string, string>, string, string?][] = [
    [
      'tbilisi',
      { route: 'bus', colour: 'green', ref: '370', from: 'ქვემო ავჭალა', to: 'ნიკო ფიროსმანის მოედანი' },
      'ავტობუსი #370: ქვემო ავჭალა → ნიკო ფიროსმანის მოედანი',
    ],
    [
      'tbilisi',
      { route: 'bus', colour: 'blue', ref: '430', from: 'პეტრე სარაჯიშვილის ქუჩა', to: 'თეთრი დუქნის ქუჩა' },
      'მიკროავტობუსი #430: პეტრე სარაჯიშვილის ქუჩა → თეთრი დუქნის ქუჩა',
    ],
    ['tbilisi', { route: 'bus', from: 'ზუგდიდი', to: 'თბილისი' }, 'საქალაქთაშორისო ავტობუსი: ზუგდიდი → თბილისი'],
    [
      'moscow',
      { route: 'bus', ref: '382', from: 'Савёловский вокзал', to: 'Ямское Поле' },
      'Автобус 382: Савёловский вокзал => Ямское Поле',
    ],
    [
      'moscow',
      { route: 'bus', by_night: 'only', ref: 'н16', from: 'Метро «Китай-город»', to: 'Проезд Карамзина' },
      'Ночной автобус н16: Метро «Китай-город» => Проезд Карамзина',
    ],
    [
      'moscow',
      { route: 'subway', ref: '4', from: 'Москва-Сити', to: 'Александровский сад' },
      'Филёвская линия: Москва-Сити → Александровский сад',
      'Филёвская линия',
    ],
    [
      'munich',
      { route: 'bus', ref: '64', from: 'Arabellapark (U)', to: 'Lorettoplatz' },
      'Bus 64: Arabellapark (U) => Lorettoplatz',
    ],
    [
      'munich',
      {
        route: 'bus',
        ref: '55',
        from: 'Ostbahnhof (S/U/R)',
        to: 'Putzbrunn, Michael-Haslbeck-Straße',
        via: 'Waldperlach',
      },
      'Bus 55: Ostbahnhof (S/U/R) => Waldperlach => Putzbrunn, Michael-Haslbeck-Straße',
    ],
    [
      'munich',
      { route: 'bus', network: 'Flixbus', ref: '134', from: 'Berlin ZOB', to: 'München ZOB' },
      'Flixbus 134: Berlin ZOB => München ZOB',
    ],
    [
      'munich',
      { route: 'train', service: 'commuter', ref: 'S5', from: 'Kreuzstraße', to: 'Weßling' },
      'S-Bahn S5: Kreuzstraße => Weßling',
    ],
    [
      'munich',
      { route: 'train', service: 'regional', ref: 'RE 4', from: 'München Hbf', to: 'Simbach (Inn)' },
      'RE 4: München Hbf => Simbach (Inn)',
    ],
  ];
  it('give the names used in Tbilisi, Moscow and Munich', () => {
    for (const [city, tags, name, line] of real) {
      setNameRules(() => STYLES.find(s => s.id === city)!.rules);
      expect(autoName(tags, undefined, line)).toBe(name);
    }
  });
  it('leave out empty fields with the text before them', () => {
    const t = { from: 'A', to: 'B' };
    expect(fillTemplate('Bus #{ref}: {from} → {via} → {to}', t)).toBe('Bus: A → B');
    expect(fillTemplate('{ref}: {from} → {to}', t)).toBe('A → B');
    expect(fillTemplate('{network} {ref}: {from} → {to}', { ...t, network: 'N' })).toBe('N: A → B');
    expect(fillTemplate('{network} {ref}: {from} → {to}', { ...t, ref: '5' })).toBe('5: A → B');
    expect(fillTemplate('{ref}: {from} → {via} → {to}', { ...t, ref: '5', via: 'C; D' })).toBe('5: A → C → D → B');
    expect(fillTemplate('{ref}: {from} → {to} ({network:short})', { ...t, ref: '5', 'network:short': 'X' })).toBe(
      '5: A → B (X)',
    );
    expect(fillTemplate('{ref}: {from} → {to}', { ref: '5', from: 'A' })).toBe('');
  });
  it('are chosen by type and tag, the first that fits', () => {
    const r = [
      { route: 'bus', tag: 'ref=N*', template: 'a' },
      { route: 'tram', tag: '', template: 'b' },
      { route: '', tag: 'fee', template: 'c' },
      { route: '', tag: '', template: ' ' },
    ];
    expect(
      [{ route: 'bus', ref: 'N5' }, { route: 'tram' }, { route: 'bus', ref: '5', fee: 'no' }, { route: 'bus' }].map(
        t => ruleFor(r, t as any)?.template,
      ),
    ).toEqual(['a', 'b', 'c', undefined]);
  });
  it('fall back to the usual wording for other types', () => {
    setNameRules(() => STYLES[0].rules);
    expect(autoName({ route: 'ferry', ref: '1', from: 'A', to: 'B' })).toBe('Ferry 1: A => B');
  });
});
describe('templates worked out from existing names', () => {
  const R = (n: number, f: (i: number) => Record<string, string>) =>
    Array.from({ length: n }, (_, i) => ({
      tags: { type: 'route', from: `A${i}`, to: `B${i}`, ref: String(10 + i), ...f(i) } as Record<string, string>,
    }));
  const named = (rs: ReturnType<typeof R>, f: (t: any) => string) =>
    rs.map(r => ({ tags: { ...r.tags, name: f(r.tags) } }));
  it('find the usual wording and the tag that tells another one apart', () => {
    const rules = learnRules([
      ...named(
        R(9, () => ({ route: 'bus', colour: 'green', fee: 'yes' })),
        t => `ავტობუსი #${t.ref}: ${t.from} → ${t.to}`,
      ),
      ...named(
        R(5, () => ({ route: 'bus', colour: 'blue', fee: 'yes' })),
        t => `მიკროავტობუსი #${t.ref}: ${t.from} → ${t.to}`,
      ),
      ...named(
        R(3, () => ({ route: 'bus', ref: '' })),
        t => `Intercity: ${t.from} → ${t.to}`,
      ),
      ...named(
        R(1, () => ({ route: 'bus' })),
        t => `Odd ${t.ref} from ${t.from} → ${t.to}`,
      ),
    ]);
    expect(rules).toEqual([
      { route: 'bus', tag: 'colour=blue', template: 'მიკროავტობუსი #{ref}: {from} → {to}' },
      { route: 'bus', tag: 'ref', template: 'ავტობუსი #{ref}: {from} → {to}' },
      { route: 'bus', tag: '', template: 'Intercity: {from} → {to}' },
    ]);
  });
  it('know the line, the via stops and names whose ends differ from the tags', () => {
    const line = 'Филёвская линия',
      bus = R(4, () => ({ route: 'bus', via: 'C' }));
    expect(
      learnRules([{ tags: { route: 'subway', ref: '4', from: 'A', to: 'B', name: `${line}: A → B` }, line }]),
    ).toEqual([{ route: 'subway', tag: '', template: '{line}: {from} → {to}' }]);
    expect(learnRules(named(bus, t => `Bus ${t.ref}: ${t.from} => C => ${t.to}`))[0].template).toBe(
      'Bus {ref}: {from} => {via} => {to}',
    );
    expect(learnRules(named(bus, t => `Bus ${t.ref}: ${t.from} => ${t.to}`))[0].template).toBe(
      'Bus {ref}: {from} => {to}',
    );
    expect(learnRules(named(bus, t => `RE ${t.ref}: X => Y`))[0].template).toBe('RE {ref}: {from} => {to}');
    expect(learnRules(named(bus, t => `${t.ref}: ${t.from} – ${t.to}`))[0].template).toBe('{ref}: {from} – {to}');
  });
  it('give nothing where names have no pattern', () => {
    expect(
      learnRules([{ tags: { route: 'bus', ref: '1', name: 'Bus 1' } }, { tags: { route: 'bus', ref: '2' } }]),
    ).toEqual([]);
  });
});
it('reads colour names as well as hex codes', () => {
  expect(['green', 'Dark Green', '#ABC', '#0b63ce', ' red ', 'greenish', '', undefined].map(hexOf)).toEqual([
    '#008000',
    '#006400',
    '#aabbcc',
    '#0b63ce',
    '#ff0000',
    undefined,
    undefined,
    undefined,
  ]);
  expect(colorOf({ route: 'bus', colour: 'blue' })).toBe('#0000ff');
  expect(colorOf({ route: 'bus', colour: 'no idea' })).toBe(colorOf({ route: 'bus' }));
});
