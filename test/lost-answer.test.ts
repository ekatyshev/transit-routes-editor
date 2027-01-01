import { beforeEach, expect, it, vi } from 'vitest';
import { m, N, W } from './helpers';

/** The app without a page around it: storage, and an OSM that saves but may not say so. */
const kept = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => void kept.set(k, v),
  removeItem: (k: string) => void kept.delete(k),
});
vi.stubGlobal('location', { href: 'http://127.0.0.1/', search: '', hash: '', pathname: '/' });
vi.stubGlobal('window', globalThis);
vi.mock('../src/osm/auth', () => ({
  finishSignIn: () => null,
  whoAmI: async () => null,
  signedFetch: () => async () => new Response(''),
}));
const { App } = await import('../src/app');
const { LostAnswer } = await import('../src/osm/backend');

beforeEach(() => kept.clear());
function start(arrived: boolean) {
  kept.set('tre:settings', JSON.stringify({ server: 'sandbox' }));
  const app = new App(),
    sent: number[] = [];
  app.backend = Object.assign(Object.create(app.backend), {
    current: async () => [],
    arrived: async () => arrived,
    upload: async () => {
      sent.push(sent.length + 1);
      if (sent.length === 1) throw new LostAnswer(7);
      return { changeset: 8, rows: [] };
    },
  });
  app.ds.load([N(1, 0, 0), N(2, 1, 0), W(10, [1, 2])], 'api');
  app.ds.change('New route', tx =>
    tx.create({ type: 'relation', tags: { type: 'route', route: 'bus' }, members: [m('w10')] }),
  );
  return { app, sent };
}
it('does not send the same changes again when they have arrived', async () => {
  const { app, sent } = start(true);
  await app.saving.save('c', '');
  expect(app.saving.changes).toBe(1);
  await app.saving.save('c', '');
  expect(sent).toHaveLength(1);
  expect(app.saving.changes).toBe(0);
  expect(app.saving.lastSaved).toBe('7');
});
it('sends them again when they have not', async () => {
  const { app, sent } = start(false);
  await app.saving.save('c', '');
  await app.saving.save('c', '');
  expect(sent).toHaveLength(2);
  expect(app.saving.lastSaved).toBe('8');
});
it('warns when more was changed since, and sends only when asked again', async () => {
  const { app, sent } = start(true);
  await app.saving.save('c', '');
  app.ds.change('Edit tags', tx => tx.tags('node', 1, () => ({ name: 'x' })));
  await app.saving.save('c', '');
  expect(sent).toHaveLength(1);
  expect(app.saving.changes).toBe(2);
  expect(app.toasts.at(-1)!.text).toContain('did arrive');
  await app.saving.save('c', '');
  expect(sent).toHaveLength(2);
});
