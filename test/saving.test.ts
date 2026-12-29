import { describe, expect, it } from 'vitest';
import { canSave, DEFAULT_OVERPASS, LiveBackend, SandboxBackend, type Settings } from '../src/osm/backend';

const settings = (server: Settings['server']): Settings => ({ server, overpass: DEFAULT_OVERPASS, clientId: { live: 'x', sandbox: 'x' } });
describe('saving', () => {
  it('never sends anything to the live database while saving is off', async () => {
    let sent = 0; const signed = async () => { sent++; return new Response('1'); };
    expect(canSave('live')).toBe(false);
    await expect(new LiveBackend(settings('live')).upload(() => '', {}, signed)).rejects.toThrow('switched off');
    expect(sent).toBe(0);
  });
  it('still sends to the practice server', async () => {
    const paths: string[] = [];
    await new SandboxBackend(settings('sandbox')).upload(() => '', {}, async path => { paths.push(path); return new Response('1'); }).catch(() => {});
    expect(canSave('sandbox')).toBe(true); expect(paths[0]).toContain('master.apis.dev.openstreetmap.org');
  });
});
