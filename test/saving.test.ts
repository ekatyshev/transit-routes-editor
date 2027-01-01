import { describe, expect, it } from 'vitest';
import { canSave, DEFAULT_OVERPASS, LiveBackend, SandboxBackend, type Settings } from '../src/osm/backend';

const settings = (server: Settings['server']): Settings => ({
  server,
  overpass: DEFAULT_OVERPASS,
  clientId: { live: 'x', sandbox: 'x' },
});
describe('saving', () => {
  it('never sends anything to the live database unless that was chosen', async () => {
    let sent = 0;
    const signed = async () => {
      sent++;
      return new Response('1');
    };
    for (const s of [settings('live'), { ...settings('live'), saving: false }]) {
      expect(canSave(s)).toBe(false);
      await expect(new LiveBackend(s).upload(() => '', {}, signed)).rejects.toThrow('reading only');
    }
    expect(sent).toBe(0);
  });
  it('sends to the live database once that was chosen', async () => {
    const paths: string[] = [],
      s = { ...settings('live'), saving: true };
    await new LiveBackend(s)
      .upload(
        () => '',
        {},
        async path => {
          paths.push(path);
          return new Response('1');
        },
      )
      .catch(() => {});
    expect(canSave(s)).toBe(true);
    expect(paths[0]).toContain('https://api.openstreetmap.org/');
  });
  it('still sends to the practice server', async () => {
    const paths: string[] = [];
    await new SandboxBackend(settings('sandbox'))
      .upload(
        () => '',
        {},
        async path => {
          paths.push(path);
          return new Response('1');
        },
      )
      .catch(() => {});
    expect(canSave(settings('sandbox'))).toBe(true);
    expect(paths[0]).toContain('master.apis.dev.openstreetmap.org');
  });
});
