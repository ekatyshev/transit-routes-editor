import { afterEach, expect, it } from 'vitest';
import { searchText, setLang } from '../src/ui/lang';

afterEach(() => setLang(''));
it('finds a line by its own number and name only', () => {
  const line = { ref: '519', name: 'Minibus #519', 'name:ka': 'მიკროავტობუსი #519', operator: 'Company 49' };
  const s = searchText(
    { ref: '519', name: 'Minibus #519: Street 49 → East Point', from: 'Street 49', to: 'East Point' },
    line,
  );
  expect(s).toContain('519');
  expect(s).toContain('minibus');
  expect(s).not.toContain('49');
  setLang('ka');
  expect(searchText({}, line)).toContain('მიკროავტობუსი');
});
it('takes from the variant what the line lacks', () => {
  expect(searchText({ ref: '7', name: 'North – South' }, { type: 'route_master' })).toBe('7 north – south');
});
it('finds a route without a line by the name its row shows', () => {
  expect(searchText({ ref: '4', name: 'Bus 4', from: 'Harbour', to: 'Mill', operator: 'X', network: 'Y' })).toBe(
    '4 bus 4 harbour – mill',
  );
});
