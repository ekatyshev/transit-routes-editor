// Drives the built app on the sample town in a real browser: npm run build && npm run preview & npm run e2e
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const url = process.env.URL ?? 'http://127.0.0.1:4173/?demo', shots = process.env.SHOTS;
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
const shot = async n => shots && p.screenshot({ path: `${shots}/${n}.png` });
const idle = () => p.waitForFunction(() => !window.app.busy);
const st = f => p.evaluate(f);
const step = async (name, f) => { await f(); console.log('ok', name); };
const row = t => p.locator('.item > button', { hasText: t }).first();
const gaps = () => st(() => app.issuesOf(app.selected).some(i => i.code === 'gaps'));
try {
  await p.goto(url);
  await p.waitForFunction(() => window.app?.listed.length > 5, null, { timeout: 20000 });
  await step('lists the routes in view', async () => { assert.equal(await p.locator('.item').count(), await st(() => app.listed.length)); await p.waitForTimeout(1200); await shot('1-browse'); });
  await step('filters by text and by problems', async () => {
    await p.getByLabel('Filter routes').fill('island vans'); assert.equal(await p.locator('.item').count(), 1);
    await p.getByLabel('Filter routes').fill(''); await p.getByLabel('Only with problems').check();
    assert.ok(await p.locator('.item').count() < await st(() => app.listed.length)); await p.getByLabel('Only with problems').uncheck();
  });
  await step('fills a gap, asking before roads are split', async () => {
    await p.locator('.item > button', { hasText: /Town transit/ }).first().click(); await idle(); assert.ok(await gaps());
    await p.waitForTimeout(1200); await shot('2-gap');
    await p.locator('.issues').getByRole('button', { name: /^Fill/ }).click();
    const ok = p.getByRole('button', { name: 'Split and continue' });
    await Promise.race([ok.waitFor(), p.waitForFunction(() => !app.issuesOf(app.selected).some(i => i.code === 'gaps'))]);
    if (await ok.isVisible()) { await shot('3-split'); await ok.click(); }
    await p.waitForFunction(() => !app.issuesOf(app.selected).some(i => i.code === 'gaps'));
  });
  await step('undo and redo', async () => { await p.getByRole('button', { name: 'Undo', exact: true }).click(); assert.ok(await gaps()); await p.getByRole('button', { name: 'Redo', exact: true }).click(); assert.ok(!(await gaps())); });
  await step('builds a path from stops', async () => {
    await row('Harbour / West').click(); await idle();
    const id = await st(() => app.selected);
    await p.getByRole('button', { name: 'Build path from stops' }).click();
    const ok = p.getByRole('button', { name: 'Split and continue' });
    await p.waitForTimeout(800); if (await ok.isVisible()) await ok.click();
    await idle(); assert.equal(await st(() => app.selected), id); assert.ok(!(await gaps()));
    await p.waitForTimeout(900); await shot('4-route');
  });
  await step('splits a PTv1 route in two', async () => {
    await p.locator('.item', { hasText: 'Bus 7' }).locator('> button').click(); await idle(); const n = await st(() => app.listed.length);
    await p.getByRole('button', { name: /^More/ }).click(); await p.getByRole('button', { name: 'Split into two PTv2 routes' }).click(); await idle();
    await p.waitForFunction(n => app.listed.length === n + 1, n);
    assert.deepEqual(await st(() => app.issuesOf(app.selected).filter(i => i.severity !== 'hint')), []); await shot('5-v2');
  });
  await step('creates the opposite direction', async () => {
    await p.locator('.item > button', { hasText: 'Trolleybus' }).first().click(); await idle(); const n = await st(() => app.listed.length);
    await p.getByRole('button', { name: /^More/ }).click(); await p.getByRole('button', { name: 'Create the opposite direction' }).click();
    await p.getByRole('button', { name: /^Create with/ }).waitFor(); await shot('6-opposite'); await p.getByRole('button', { name: /^Create with/ }).click();
    await p.waitForFunction(n => app.listed.length === n + 1, n); await p.waitForTimeout(800);
    const ok = p.getByRole('button', { name: 'Split and continue' }); if (await ok.isVisible()) await ok.click();
    await idle(); await p.waitForFunction(() => app.route.members.some(m => m.type === 'way')); assert.ok(!(await gaps())); await p.waitForTimeout(700); await shot('7-opposite-done');
  });
  await step('creates a route by clicking stops on the map', async () => {
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
    await p.evaluate(() => app.flyTo([-0.014, -0.010, 0.014, 0.010])); await p.waitForTimeout(900);
    await p.getByRole('button', { name: 'New route' }).click(); await p.getByLabel('Number').fill('99'); await p.getByRole('button', { name: 'Create and pick stops' }).click(); await idle(); await p.waitForTimeout(800);
    await p.evaluate(() => app.flyTo([-0.017, -0.010, 0.017, 0.010])); await p.waitForTimeout(900);
    const pts = await st(() => { const n = app.stopNodes(), f = s => n.find(x => x.tags.name === s); return ['High / West', 'High / Chapel', 'High / School'].map(s => f(s)).map(n => [n.lon, n.lat]); });
    for (const q of pts) { const xy = await p.evaluate(q => window.mapView.map.project(q), q); const box = await p.locator('.map').boundingBox(); await p.mouse.click(box.x + xy.x, box.y + xy.y); await p.waitForTimeout(500); }
    assert.equal(await st(() => app.route.members.length), 3); await shot('8-pick');
    await p.getByRole('button', { name: 'Build path from stops' }).click(); await p.waitForTimeout(900);
    const ok = p.getByRole('button', { name: 'Split and continue' }); if (await ok.isVisible()) await ok.click(); await idle();
    await p.waitForFunction(() => app.route.members.some(m => m.type === 'way')); await p.keyboard.press('Escape');
  });
  await step('edits tags', async () => {
    await p.getByRole('tab', { name: 'Tags' }).click(); await p.getByLabel('Value of ref').fill('100'); await shot('9-tags'); await p.getByRole('button', { name: 'Apply tags' }).click();
    await p.waitForFunction(() => app.route.tags.ref === '100');
  });
  await step('edits many routes at once', async () => {
    await p.getByLabel('Filter routes').fill('town'); await p.locator('.head input').check(); await p.getByRole('button', { name: 'Edit selected' }).click();
    await p.getByLabel('New value').fill('Town Transit Ltd'); await shot('10-bulk'); await p.locator('.modal-body > button.main').first().click(); await idle();
    assert.ok(await st(() => [...app.checked].every(i => app.ds.relation(i).tags.operator === 'Town Transit Ltd')));
    const boxes = p.locator('.modal-body .plain input'); for (let i = 0; i < await boxes.count(); i++) await boxes.nth(i).check();
    await p.getByRole('button', { name: 'Apply fixes' }).click(); await idle(); await p.getByRole('button', { name: 'Close', exact: true }).click(); await p.getByLabel('Filter routes').fill('');
  });
  await step('applies a stretch to other routes', async () => {
    const id = await st(() => { const r = app.routes().find(r => r.tags.ref === '1'); app.open(r.id); return r.id; }); await idle();
    await p.getByRole('tab', { name: /^Ways/ }).click(); await p.locator('.ways .text').first().click(); await p.locator('.ways .text').nth(1).click({ modifiers: ['Shift'] });
    await p.getByRole('button', { name: 'Apply to other routes' }).click(); await shot('11-segment'); await p.getByRole('button', { name: 'Cancel' }).last().click(); assert.ok(id);
  });
  await step('saves', async () => {
    await p.getByRole('button', { name: /^Review/ }).click(); await p.getByLabel('What did you change').fill('Test'); await p.waitForTimeout(300); await shot('12-save');
    await p.getByRole('button', { name: 'Save to the sample' }).click(); await p.waitForFunction(() => app.ds.edits.size === 0);
    assert.ok(await st(() => app.listed.every(i => i > 0)));
  });
  await step('works on a phone-sized screen', async () => { await p.setViewportSize({ width: 390, height: 800 }); await p.waitForTimeout(600); await shot('13-phone'); assert.ok(await st(() => document.documentElement.scrollWidth <= innerWidth)); });
  assert.deepEqual(errors, []);
} catch (e) { await shot('fail'); console.error(e.message, errors); process.exitCode = 1; }
await b.close();
