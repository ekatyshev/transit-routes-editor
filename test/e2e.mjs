// Drives the built app on the sample town in a real browser: npm run build && npm run preview & npm run e2e

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const url = process.env.URL ?? 'http://127.0.0.1:4173/?demo',
  shots = process.env.SHOTS;
const b = await chromium.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
p.on('pageerror', e => errors.push(e.message));
p.on('console', m => m.type() === 'error' && errors.push(m.text()));
const shot = async n => shots && p.screenshot({ path: `${shots}/${n}.png` });
const idle = () =>
  p.waitForFunction(() => !window.app.busy && window.app.settling === null && window.app.filling === null);
const st = f => p.evaluate(f);
// ONLY="part of a name" runs just that step. Steps without a page of their own go on from the ones before, so those run too.
const ONLY = process.env.ONLY,
  OWN = /b\.new(Page|Context)\(|await town\(/,
  wanted =
    ONLY &&
    readFileSync(new URL(import.meta.url), 'utf8')
      .split(/^ {2}await step\('/m)
      .slice(1)
      .find(s => s.split("'")[0].includes(ONLY));
if (ONLY && !wanted) {
  console.error(`No step is called "${ONLY}"`);
  process.exit(1);
}
let done = false;
const step = async (name, f) => {
  const it = ONLY && !done && name.includes(ONLY);
  if (ONLY && !it && (done || OWN.test(wanted) || OWN.test(f))) return;
  await f();
  console.log('ok', name);
  done ||= !!it;
};
const lines = () =>
  st(() => {
    const m = new Set(),
      a = window.app;
    let n = 0;
    for (const i of a.listed) {
      const p = a.ds.parents('relation', i).find(p => p.tags?.type === 'route_master');
      p ? m.add(p.id) : n++;
    }
    return [m.size, m.size + n];
  });
let clicked;
const row = t => p.locator('.rows .item > button', { hasText: t }).first();
const edit = () => p.locator('.panel').getByRole('button', { name: 'Edit', exact: true }).click();
const gaps = () => st(() => app.issuesOf(app.selected).some(i => i.code === 'gaps'));
try {
  await p.goto(url);
  await p.waitForFunction(() => window.app?.listed.length > 5, null, { timeout: 20000 });
  await step('lists each line once, without its variants', async () => {
    const [masters, all] = await lines();
    assert.ok(masters >= 2 && all < (await st(() => app.listed.length)));
    assert.equal(await p.locator('.rows .line').count(), masters);
    assert.equal(await p.locator('.rows .item').count(), all);
    await p.waitForTimeout(1200);
    await shot('1-browse');
  });
  await step('filters by text and by problems', async () => {
    const find = async t => {
      await p.getByLabel('Filter routes').fill(t);
      return p.locator('.rows .item').count();
    };
    assert.equal(await find('m8'), 1);
    assert.equal(await find('weaver'), 1);
    assert.equal(await find('island vans'), 0);
    for (const id of await st(() => app.listed.filter(i => String(i).length > 2)))
      assert.equal(await find(String(id)), 0);
    await p.getByLabel('Filter routes').fill('');
    const types = p.getByRole('button', { name: 'Filters', exact: true });
    await types.click();
    await p.getByLabel('Only with problems').check();
    assert.match(await types.getAttribute('data-tip'), /only with problems/);
    assert.ok((await p.locator('.rows .item').count()) < (await st(() => app.listed.length)));
    await p.getByLabel('Only with problems').uncheck();
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('.modes').count(), 0);
  });
  await step('offers the route types found here, with icons', async () => {
    const want = await st(() => [...new Set(app.listed.map(i => app.ds.relation(i).tags.route))].sort());
    assert.ok(want.length >= 3 && want.length < 13);
    await p.getByRole('button', { name: 'Filters', exact: true }).click();
    const chips = p.locator('.modes label:has(.kind)');
    assert.equal(await chips.count(), want.length);
    assert.equal(await p.locator('.modes .mode-icon').count(), want.length);
    await shot('1d-types');
    await chips.filter({ hasText: 'Tram' }).click();
    assert.equal(await p.locator('.rows [data-mode=tram]').count(), 0);
    assert.equal(await chips.count(), want.length);
    // A type that is off stays on offer after reading an area again, and its routes are drawn once it is on.
    await p.evaluate(() => app.loadView());
    await idle();
    assert.equal(await chips.count(), want.length);
    assert.equal(await p.locator('.rows [data-mode=tram]').count(), 0);
    await chips.filter({ hasText: 'Tram' }).click();
    await idle();
    assert.equal(await p.locator('.rows [data-mode=tram]').count(), 1);
    assert.ok(
      await st(() => {
        const r = app.routes().find(r => r.tags.route === 'tram');
        return r.members.every(m => app.ds.get(m.type[0] + m.ref));
      }),
    );
    await p.getByRole('button', { name: 'Filters', exact: true }).click();
  });
  await step('shows the variants of a line on the right', async () => {
    await row('Bus 2').click();
    await idle();
    const v = p.locator('.panel nav .item:not(.whole)');
    assert.equal(await v.count(), 2);
    assert.equal(await p.locator('.panel nav .item.on').count(), 1);
    const a = await st(() => app.selected);
    await p.locator('.panel nav .item:not(.on,.whole) > button').click();
    await idle();
    const b = await st(() => app.selected);
    assert.notEqual(a, b);
    assert.equal(await p.locator('.rows .line.on').count(), 1);
    await row('Bus 2').click();
    await idle();
    assert.equal(await st(() => app.selected), b); // stays on the chosen variant
    // A variant outside the view is not known yet and gets read when the line is opened.
    await p.evaluate(
      ([a, b]) => {
        app.open(null);
        app.listed = app.listed.filter(i => i !== a);
        app.ds.base.delete('r' + a);
        app.ds.touch();
        app.open(b);
      },
      [a, b],
    );
    await p.waitForFunction(() => document.querySelectorAll('.panel nav .item:not(.whole)').length === 2);
    await p.waitForTimeout(500);
    await shot('1b-variants');
    await p.evaluate(a => {
      app.listed = [...app.listed, a];
      app.emit();
    }, a);
    await p.keyboard.press('Escape');
  });
  await step('numbers the stops as on the map', async () => {
    await row('Bus 2').click();
    await idle();
    const list = await p.locator('.stops .num:not(.dot)').allTextContents(),
      n = list.length;
    assert.deepEqual(
      list,
      Array.from({ length: n }, (_, i) => String(i + 1)),
    );
    assert.ok(n > 5);
    const off = await st(() => {
      const li = document.querySelector('.stops li:nth-child(2)'),
        c = li.querySelector('.num').getBoundingClientRect(),
        s = getComputedStyle(li, '::before');
      return c.x + c.width / 2 - (li.getBoundingClientRect().x + parseFloat(s.left) + parseFloat(s.width) / 2);
    });
    assert.ok(Math.abs(off) < 0.1);
    await p.locator('.stops .text').nth(2).click();
    await p.waitForTimeout(700);
    await shot('1c-stops');
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape');
  });
  await step('drops the stop numbers when zoomed out', async () => {
    await row('Bus 2').click();
    await idle();
    const seen = (z, want) =>
      p
        .waitForFunction(
          ([z, want]) => {
            // The flight to the route that was just opened may start late on a slow machine, so the zoom is set again after it.
            const m = mapView.map;
            if (m.isMoving()) return false;
            if (Math.abs(m.getZoom() - z) > 0.01) {
              m.jumpTo({ zoom: z });
              return false;
            }
            return (
              ['selstops', 'selstops-n'].map(l => m.queryRenderedFeatures({ layers: [l] }).length > 0).join() === want
            );
          },
          [z, want],
          { timeout: 8000 },
        )
        .catch(async e => {
          throw new Error(
            `zoom ${z}: ${JSON.stringify(await st(() => [mapView.map.getZoom(), mapView.map.isMoving(), mapView.map.loaded(), app.selected, ...['selstops', 'selstops-n'].map(l => mapView.map.queryRenderedFeatures({ layers: [l] }).length)]))}`,
            { cause: e },
          );
        });
    const z = await st(() => mapView.map.getZoom());
    await seen(12.9, 'true,false');
    await shot('1d-far');
    await seen(13.1, 'false,true');
    await p.evaluate(z => mapView.map.jumpTo({ zoom: z }), z);
    await p.waitForTimeout(500);
    await p.keyboard.press('Escape');
  });
  await step('only looks at a route until Edit is pressed', async () => {
    await row('Bus 2').click();
    await idle();
    assert.equal(await st(() => app.editing), false);
    await p.waitForTimeout(700);
    await p.locator('.stops .text').nth(2).click();
    await p.waitForTimeout(500);
    assert.equal(await p.locator('.panel .acts, .panel input:not([type=checkbox]), .panel select').count(), 0);
    const n = await st(() => app.route.members.length);
    await p.keyboard.press('Delete');
    assert.equal(await st(() => app.route.members.length), n);
    await p.getByRole('tab', { name: 'Info' }).click();
    assert.equal(await p.locator('.panel .scroll input').count(), 0);
    assert.ok(await p.locator('.tagview').getByText('Town Transit', { exact: true }).isVisible());
    await shot('1e-view');
    await edit();
    assert.ok((await p.locator('.tagedit input').count()) > 5);
    await shot('1f-edit');
    await p.getByRole('button', { name: 'Done', exact: true }).click();
    assert.equal(await st(() => app.editing), false);
    await p.getByRole('tab', { name: /^Stops/ }).click();
    // The buttons of a row show on hover, left of the number of problems.
    const r = p.locator('.rows .item', { hasText: 'Chapel Street' }),
      pen = r.getByRole('button', { name: /^Edit/ });
    await r.hover();
    await p.waitForTimeout(100);
    await shot('1g-hover');
    assert.ok((await pen.boundingBox()).x < (await r.locator('.flag:not(.maybe)').boundingBox()).x);
    await pen.click();
    await idle();
    assert.ok(await st(() => app.editing && app.route.tags.ref === '5'));
    // Ticking a route does not move the list.
    const head = async () => (await p.locator('.rows').boundingBox()).y,
      y = await head();
    await r.hover();
    await r.locator('input').check();
    assert.ok(await p.getByRole('button', { name: 'Edit selected' }).isVisible());
    assert.equal(await head(), y);
    await shot('1h-ticked');
    await r.locator('input').uncheck();
    // Editing starts with every member read from the OSM API.
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape');
    await row('Bus 2').click();
    await idle();
    await p.evaluate(() => {
      for (const m of app.route.members.slice(0, 5)) {
        app.ds.fresh.delete(m.type[0] + m.ref);
        app.ds.base.delete(m.type[0] + m.ref);
      }
      app.ds.touch();
    });
    await edit();
    await idle();
    assert.ok(await st(() => app.route.members.every(m => app.ds.fresh.has(m.type[0] + m.ref))));
    await p.getByRole('button', { name: 'Done', exact: true }).click();
    await row('Bus 2').click();
    await idle();
    assert.equal(await st(() => app.editing), false);
    for (let i = 0; i < 4 && (await st(() => app.selected !== null)); i++) await p.keyboard.press('Escape');
  });
  await step('downloads all members soon after a route is selected', async () => {
    const forget = () =>
      p.evaluate(() => {
        for (const i of app.listed)
          for (const m of app.ds.relation(i).members) {
            app.ds.fresh.delete('r' + i);
            app.ds.fresh.delete(m.type[0] + m.ref);
          }
        window.reads = [];
        const b = app.backend;
        window.full ??= b.full.bind(b);
        b.full = async id => {
          window.reads.push(id);
          if (window.broken) throw new Error('No answer');
          return window.full(id);
        };
      });
    const lose = () =>
      p.evaluate(() => {
        for (const m of app.ds.relation(app.listed.find(i => app.ds.relation(i).tags.ref === '5')).members.slice(0, 5))
          app.ds.base.delete(m.type[0] + m.ref);
        app.ds.touch();
      });
    await forget();
    await p.evaluate(async () => {
      for (const t of ['Bus 1', 'Bus 2', 'Chapel Street']) {
        [...document.querySelectorAll('.rows .item > button')].find(e => e.textContent.includes(t)).click();
        await new Promise(r => setTimeout(r, 60));
      }
    });
    await idle();
    assert.equal(await st(() => window.reads.join()), await st(() => String(app.selected)));
    assert.ok(await st(() => app.route.members.every(m => app.ds.fresh.has(m.type[0] + m.ref))));
    assert.equal(await p.locator('.lack').count(), 0);
    await p.keyboard.press('Escape');
    await forget();
    await lose();
    await p.evaluate(() => {
      window.broken = true;
    });
    await row('5').click();
    await idle();
    await p.locator('.lack').waitFor();
    assert.match(await p.locator('.lack').innerText(), /^5 members not downloaded/);
    await shot('35-lack');
    await p.evaluate(() => {
      window.broken = false;
    });
    await p.locator('.lack button').click();
    await idle();
    assert.equal(await p.locator('.lack').count(), 0);
    for (const k of ['Control+e', 'Meta+e']) {
      assert.equal(await st(() => app.editing), false);
      await p.keyboard.press(k);
      assert.equal(await st(() => app.editing), true);
      await idle();
      await p.getByRole('button', { name: 'Done', exact: true }).click();
    }
    await p.getByLabel('Filter routes').focus();
    await p.keyboard.press('Control+e');
    assert.equal(await st(() => app.editing), true);
    await p.evaluate(() => {
      app.toasts = [];
      app.backend.full = window.full;
      app.open(null);
    });
  });
  await step('fills a gap, asking before roads are split', async () => {
    await p.locator('.rows .item > button', { hasText: 'West Gate 1' }).first().click();
    await idle();
    assert.ok(await gaps());
    assert.equal(await p.locator('.issues').getByRole('button', { name: /^Fill/ }).count(), 0);
    await edit();
    await p.waitForTimeout(1200);
    await shot('2-gap');
    await p.locator('.issues').getByRole('button', { name: /^Fill/ }).click();
    const ok = p.getByRole('button', { name: 'Split and continue' });
    await Promise.race([
      ok.waitFor(),
      p.waitForFunction(() => !app.issuesOf(app.selected).some(i => i.code === 'gaps')),
    ]);
    if (await ok.isVisible()) {
      await shot('3-split');
      await ok.click();
    }
    await p.waitForFunction(() => !app.issuesOf(app.selected).some(i => i.code === 'gaps'));
  });
  await step('zooms to the ways beside a gap', async () => {
    const id = await st(() =>
      app.listed.find(
        i => i > 0 && app.issuesOf(i).some(x => x.code === 'gaps') && app.ds.relation(i).tags.ref === '5',
      ),
    );
    assert.ok(id);
    const was = await st(() => app.selected);
    await p.evaluate(i => app.open(i, true), id);
    await idle();
    await p.waitForTimeout(700);
    await p.getByRole('tab', { name: /^Ways/ }).click();
    await p.evaluate(() => mapView.map.jumpTo({ center: [-0.01, -0.01], zoom: 16 }));
    await p.locator('.gap .text').first().click();
    await p.waitForTimeout(800);
    await shot('45-gap-zoom');
    assert.ok(
      await st(() => {
        const at = app.issuesOf(app.selected).find(i => i.code === 'gaps').members[0],
          ways = app.route.members.map((m, i) => ({ m, i })).filter(x => x.m.type === 'way'),
          k = ways.findIndex(x => x.i === at),
          b = app.view().bbox;
        return [ways[k - 1], ways[k]]
          .flatMap(x => app.ds.way(x.m.ref).nodes)
          .every(n => {
            const c = app.ds.coord(n);
            return c[0] > b[0] && c[0] < b[2] && c[1] > b[1] && c[1] < b[3];
          });
      }),
    );
    await p.evaluate(i => app.open(i, true), was);
    await idle();
    await p.getByRole('tab', { name: /^Stops/ }).click();
  });
  await step('undo and redo', async () => {
    await p.getByRole('button', { name: 'Undo', exact: true }).click();
    assert.ok(await gaps());
    await p.getByRole('button', { name: 'Redo', exact: true }).click();
    assert.ok(!(await gaps()));
  });
  await step('switches the language of names in the header', async () => {
    const l = await st(() => app.languages()[0]),
      pick = async n => {
        await p.getByRole('button', { name: 'Language of names' }).click();
        await p.locator('.menu').getByRole('button', { name: n }).click();
        assert.ok(!(await p.locator('.menu').isVisible()));
      };
    assert.equal(l, 'de');
    await pick('German');
    assert.equal(await st(() => app.lang), l);
    assert.ok(await p.locator('.rows .line', { hasText: 'Buslinie' }).count());
    await shot('2b-german');
    await pick('Local language');
    assert.equal(await st(() => app.lang), '');
  });
  await step('builds a path from stops', async () => {
    await row('Harbour / West').click();
    await idle();
    await edit();
    const id = await st(() => app.selected);
    await p.getByRole('button', { name: 'Build path from stops' }).click();
    const ok = p.getByRole('button', { name: 'Split and continue' });
    await p.waitForTimeout(800);
    if (await ok.isVisible()) await ok.click();
    await idle();
    assert.equal(await st(() => app.selected), id);
    assert.ok(!(await gaps()));
    await p.waitForTimeout(900);
    await shot('4-route');
  });
  await step('splits a route into its two directions, after showing both', async () => {
    const c = await b.newContext({ viewport: { width: 1280, height: 800 } }),
      q = await c.newPage();
    q.on('pageerror', e => errors.push(String(e)));
    await q.goto(url);
    await q.waitForFunction(() => window.app?.listed.length > 5 && !app.busy);
    const dialog = q.locator('dialog'),
      cols = dialog.locator('.halves section'),
      names = k => cols.nth(k).locator('li span').allInnerTexts();
    // One relation that runs along High Street and back: the two variants of line 1, one after the other.
    await q.evaluate(async () => {
      const r = app.ds.parents(
          'relation',
          app.listed.find(i => app.ds.relation(i).tags.ref === '1'),
        )[0],
        [a, b] = r.members.map(m => app.ds.relation(m.ref)),
        of = (x, t) => x.members.filter(m => m.type === t);
      window.two = a.id;
      await app.open(a.id, true, true);
      await app.edit([a.id], 'x', tx =>
        tx.members(a.id, () => [...of(a, 'node'), ...of(b, 'node'), ...of(a, 'way'), ...of(b, 'way')]),
      );
    });
    const open = async () => {
      await q.getByRole('button', { name: 'More', exact: true }).click();
      await q.getByRole('button', { name: 'Split into two directions' }).click();
      await cols.first().waitFor();
    };
    await open();
    const [out, back] = [await names(0), await names(1)];
    assert.equal(out.length, 10);
    assert.equal(back.length, 10);
    assert.deepEqual([...back].reverse(), out);
    if (shots) await q.screenshot({ path: `${shots}/80-directions.png` });
    // A stop can change sides, and the turn can be somewhere else.
    await cols.nth(0).getByRole('button', { name: /^Move/ }).nth(1).click();
    assert.equal((await names(0)).length, 9);
    assert.equal((await names(1)).length, 11);
    await dialog.getByRole('combobox').click();
    await q.locator('.options [role=option]').nth(4).click();
    assert.equal((await names(0)).length, 6);
    assert.equal((await names(1)).length, 15);
    await q.setViewportSize({ width: 390, height: 800 });
    if (shots) await q.screenshot({ path: `${shots}/81-directions-phone.png` });
    assert.ok(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth));
    await q.setViewportSize({ width: 1280, height: 800 });
    await q.keyboard.press('Escape');
    await open();
    const n = await q.evaluate(() => app.listed.length);
    await dialog.getByRole('button', { name: 'Split', exact: true }).click();
    await q.waitForFunction(n => app.listed.length === n + 1, n);
    assert.deepEqual(
      await q.evaluate(() => [
        app.selected === two,
        ...[two, app.listed.at(-1)].flatMap(i => {
          const r = app.ds.relation(i);
          return [
            r.members.filter(m => m.type === 'node').length,
            app.issuesOf(i).filter(x => x.severity !== 'maybe').length,
          ];
        }),
      ]),
      [true, 10, 0, 10, 0],
    );
    if (shots) await q.screenshot({ path: `${shots}/82-directions-done.png` });
    await q.keyboard.press('Control+z');
    assert.equal(await q.evaluate(() => app.ds.relation(two).members.filter(m => m.type === 'node').length), 20);
    await c.close();
  });
  await step('converts a PTv1 route to PTv2', async () => {
    await p.locator('.rows .item', { hasText: 'Bus 7' }).locator('> button').click();
    await idle();
    await edit();
    const n = await st(() => app.listed.length);
    await shot('5a-v1');
    await p.getByRole('button', { name: 'Convert to PTv2', exact: true }).click();
    await idle();
    await p.waitForFunction(n => app.listed.length === n + 1, n);
    assert.deepEqual(await st(() => app.issuesOf(app.selected).filter(i => i.severity !== 'maybe')), []);
    assert.equal(await p.getByRole('button', { name: 'Convert to PTv2', exact: true }).count(), 0);
    assert.ok(await st(() => app.route.members.every(m => ['', 'stop', 'platform'].includes(m.role))));
    await shot('5-v2');
  });
  await step('creates the opposite direction', async () => {
    await p
      .locator('.rows .item > button', { has: p.locator('[data-mode=trolleybus]') })
      .first()
      .click();
    await idle();
    await edit();
    const n = await st(() => app.listed.length);
    const menu = p.locator('.more'),
      open = () => p.getByRole('button', { name: /^More/ }).click();
    await open();
    await menu.waitFor();
    await shot('46-more');
    await p.mouse.click(600, 850);
    await menu.waitFor({ state: 'detached' });
    await open();
    await p.keyboard.press('Escape');
    await menu.waitFor({ state: 'detached' });
    assert.ok(await st(() => app.editing));
    await open();
    await open();
    assert.equal(await menu.count(), 0);
    await open();
    await p.getByRole('button', { name: 'Create the opposite direction' }).click();
    await p.getByRole('button', { name: /^Create with/ }).waitFor();
    await shot('6-opposite');
    await p.getByRole('button', { name: /^Create with/ }).click();
    await p.waitForFunction(n => app.listed.length === n + 1, n);
    await p.waitForTimeout(800);
    const ok = p.getByRole('button', { name: 'Split and continue' });
    if (await ok.isVisible()) await ok.click();
    await idle();
    await p.waitForFunction(() => app.route.members.some(m => m.type === 'way'));
    assert.ok(!(await gaps()));
    await p.waitForTimeout(700);
    await shot('7-opposite-done');
  });
  await step('creates a route by clicking stops on the map', async () => {
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape');
    await p.evaluate(() => app.flyTo([-0.014, -0.01, 0.014, 0.01]));
    await p.waitForTimeout(900);
    const all = await st(() => app.listed.length),
      edits = await st(() => app.ds.edits.size);
    await p.getByRole('button', { name: 'Create new route' }).click();
    await p.waitForFunction(() => app.editing && app.selected < 0);
    assert.ok(await p.locator('#tag-ref').isVisible());
    assert.equal(await p.locator('dialog').count(), 0);
    await shot('7-new');
    // Left as it is, it goes away again.
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape');
    assert.equal(await st(() => app.selected), null);
    assert.equal(await st(() => app.listed.length), all);
    assert.equal(await st(() => app.ds.edits.size), edits);
    await p.getByRole('button', { name: 'Create new route' }).click();
    await p.waitForFunction(() => app.editing);
    await p.locator('#tag-ref').fill('99');
    await p.keyboard.press('Enter');
    await idle();
    await p.waitForTimeout(500);
    await p.evaluate(() => mapView.map.jumpTo({ center: [-0.0082, 0.0015], zoom: 15.05 }));
    await p.waitForTimeout(900);
    assert.ok(await st(() => app.closeUp));
    const pts = await st(() => {
      const n = app.stopNodes(),
        f = s => n.find(x => x.tags.name === s);
      return ['High / West', 'High / Chapel', 'High / School'].map(s => f(s)).map(n => [n.lon, n.lat]);
    });
    for (const q of pts) {
      const xy = await p.evaluate(q => window.mapView.map.project(q), q);
      const box = await p.locator('.map').boundingBox();
      await p.mouse.click(box.x + xy.x, box.y + xy.y);
      await p.waitForTimeout(500);
    }
    assert.equal(await st(() => app.route.members.length), 3);
    await shot('8-pick');
    await p.getByRole('button', { name: 'Build path from stops' }).click();
    await p.waitForTimeout(900);
    const ok = p.getByRole('button', { name: 'Split and continue' });
    if (await ok.isVisible()) await ok.click();
    await idle();
    await p.waitForFunction(() => app.route.members.some(m => m.type === 'way'));
    for (let i = 0; i < 4 && (await st(() => app.selected !== null)); i++) await p.keyboard.press('Escape');
  });
  // A slow machine may still be drawing the last change.
  const settled = async () => {
    for (let i = 0; i < 2; i++) {
      await p.waitForTimeout(80);
      await p.waitForFunction(
        () => !app.busy && !app.waiting && !app.reading && !mapView.map.isMoving() && mapView.map.loaded(),
      );
    }
  };
  const click = async q => {
    clicked = q;
    await settled();
    const xy = await p.evaluate(q => window.mapView.map.project(q), q),
      box = await p.locator('.map').boundingBox();
    await p.mouse.click(box.x + xy.x, box.y + xy.y);
  };
  const sound = () =>
    st(() =>
      app.listed
        .filter(i => i > 0)
        .map(i => (app.issuesOf(i).some(x => x.code === 'gaps') ? i : 0))
        .filter(Boolean)
        .join(),
    );
  let gapsBefore = '';
  await step('fetches all routes of a clicked road before opening one', async () => {
    await p.keyboard.press('Escape');
    await st(() => app.open(null));
    const jump = z => p.evaluate(z => window.mapView.map.jumpTo({ center: [0, 0], zoom: z }), z);
    // One route knows its road only from OSM: it is forgotten here, as if it had not been fetched.
    const q = await st(() => {
      const all = app.routes(),
        uses = w => all.filter(r => r.members.some(m => m.type === 'way' && m.ref === w));
      const ways = [...new Set(all.flatMap(r => r.members.filter(m => m.type === 'way').map(m => m.ref)))].filter(
          w => w > 0 && app.ds.way(w)?.tags?.highway,
        ),
        pick = n =>
          ways
            .filter(w => uses(w).length === n && uses(w).every(r => r.id > 0))
            .map(w => {
              const c = app.ds.way(w).nodes.map(i => app.ds.coord(i)),
                a = c[0],
                b = c[1];
              return { w, at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ids: uses(w).map(r => r.id) };
            })
            .sort((x, y) => Math.hypot(...x.at) - Math.hypot(...y.at))[0];
      return { one: pick(1), two: pick(2) };
    });
    assert.ok(q.one && q.two);
    await jump(14.6);
    await p.evaluate(({ two }) => {
      const real = app.backend.parents.bind(app.backend);
      window.release = null;
      app.backend.parents = async (t, i) => {
        await new Promise(f => {
          window.release = f;
        });
        return real(t, i);
      };
      const hide = 'r' + two.ids[1];
      window.hidden = [hide, app.ds.base.get(hide)];
      app.ds.base.delete(hide);
      app.ds.touch();
      app.emit();
    }, q);
    await click(q.two.at);
    await p.locator('.over .uses .spinner').waitFor();
    assert.equal(await st(() => app.selected), null);
    assert.equal(await p.locator('.over li').count(), 1);
    await shot('41-road-checking');
    const line = () =>
        p.locator('.uses').evaluate(e => {
          const b = e.getBoundingClientRect();
          return [b.top, b.height].join();
        }),
      tall = await line();
    await st(() => release());
    await p.waitForFunction(() => app.picked && !app.picked.checking);
    assert.equal(await p.locator('.over li').count(), 2);
    assert.equal(await st(() => app.selected), null);
    assert.equal(await line(), tall);
    await p.waitForTimeout(300);
    await shot('42-road-two');
    // The same road again within a minute: nothing is fetched. After a minute, or once a route on it was saved, it is.
    const again = async () => {
      await st(() => {
        app.unpick();
        release = null;
      });
      await click(q.two.at);
      await p.waitForFunction(() => app.picked);
      return st(() => app.picked.checking);
    };
    assert.equal(await again(), false);
    assert.equal(await p.locator('.over li').count(), 2);
    await p.evaluate(w => app.askedUses.set('w' + w, Date.now() - 61000), q.two.w);
    assert.equal(await again(), true);
    await st(() => release());
    await p.waitForFunction(() => !app.picked.checking);
    // An error goes away as soon as the same is tried again.
    await p.evaluate(() => {
      app.askedUses.clear();
      window.good = app.backend.parents;
      app.backend.parents = async () => {
        throw new Error('no answer');
      };
    });
    await again();
    await p.locator('.toasts .error').waitFor();
    await st(() => {
      app.backend.parents = good;
    });
    assert.equal(await again(), true);
    assert.equal(await p.locator('.toasts .error').count(), 0);
    await st(() => release());
    await p.waitForFunction(() => !app.picked.checking);
    await p.evaluate(() => {
      app.unpick();
    });
    await click(q.one.at);
    await p.locator('.over .uses .spinner').waitFor();
    await st(() => release());
    await p.waitForFunction(() => app.picked && !app.picked.checking);
    assert.equal(await st(() => app.selected), null);
    assert.equal(await p.locator('.over li').count(), 1);
    await p.locator('.over li button').first().click();
    await p.waitForFunction(id => app.selected === id, q.one.ids[0]);
    await p.evaluate(() => {
      delete app.backend.parents;
      app.open(null);
    });
  });
  await step('offers to fetch routes by zoom', async () => {
    const jump = (z, c = [0, 0]) => p.evaluate(([z, c]) => window.mapView.map.jumpTo({ center: c, zoom: z }), [z, c]),
      ask = p.getByRole('button', { name: 'Show routes in this area' }),
      far = p.getByText('Zoom in to fetch routes');
    await jump(10);
    await far.waitFor();
    assert.equal(await ask.count(), 0);
    await jump(10.1);
    await ask.waitFor();
    await shot('43-ask');
    await jump(12.9, [0.1, 0.1]);
    await ask.waitFor();
    await p.waitForTimeout(1000);
    assert.ok(await ask.isVisible());
    // From 13 it goes by itself after a moment. A cancelled or failed one is not repeated until the map moves.
    await p.evaluate(() => {
      const real = app.backend.routes.bind(app.backend);
      window.asked = 0;
      app.backend.routes = async (t, m, s) => {
        asked++;
        await new Promise((f, no) => {
          setTimeout(f, 2500);
          s.addEventListener('abort', () => no(new Error('stop')));
        });
        if (window.fail) throw new Error('Too much data, zoom in');
        return real(t, m, s);
      };
    });
    // It can be cancelled from the first moment, before anything has been asked for, and the badge keeps its size.
    // The wait is short, so this happens inside the page.
    const early = (c, stop) =>
      p.evaluate(
        async ([c, stop]) => {
          mapView.map.jumpTo({ center: c, zoom: 13 });
          await new Promise(f => setTimeout(f, 100));
          const x = document.querySelector('.fetch [aria-label=Cancel]'),
            wide = document.querySelector('.fetch').offsetWidth,
            was = app.waiting;
          if (stop) x.click();
          else {
            while (!app.busy) await new Promise(f => setTimeout(f, 20));
            await new Promise(f => setTimeout(f, 60));
          }
          return [was, !!x, wide, document.querySelector('.fetch').offsetWidth];
        },
        [c, stop],
      );
    assert.deepEqual((await early([0.3, 0.3], true)).slice(0, 2), [true, true]);
    await ask.waitFor();
    await p.waitForTimeout(1200);
    assert.equal(await st(() => asked), 0);
    const [was, x, before, after] = await early([0.3, 0.2], false);
    assert.ok(was && x);
    assert.equal(after, before);
    await st(() => app.cancel());
    await st(() => {
      asked = 0;
    });
    await jump(13, [0.2, 0.2]);
    await p.locator('.fetch .spinner').waitFor();
    assert.equal(await ask.count(), 0);
    await p.waitForFunction(() => asked === 1 && app.busy);
    await shot('44-fetching');
    await p.getByRole('button', { name: 'Cancel' }).click();
    await ask.waitFor();
    await p.waitForTimeout(1200);
    assert.equal(await st(() => asked), 1);
    await st(() => {
      fail = true;
    });
    await jump(13.2, [0.2, 0.21]);
    await p.locator('.toasts .error').waitFor();
    await ask.waitFor();
    await p.waitForTimeout(1200);
    assert.equal(await st(() => asked), 2);
    await st(() => {
      fail = false;
      app.toasts = [];
    });
    await jump(14, [0, 0]);
    await p.waitForFunction(() => !app.waiting && !app.busy && app.fetching === 'have');
    assert.ok(await st(() => app.listed.length > 5));
    assert.equal(await p.locator('.fetch').count(), 0);
    await p.evaluate(() => {
      delete app.backend.routes;
    });
  });
  await step('shows the routes at a road or stop picked on the map', async () => {
    await p.keyboard.press('Escape');
    gapsBefore = await sound();
    await p.evaluate(() => app.flyTo([-0.009, -0.005, 0.009, 0.008]));
    await p.waitForTimeout(900);
    assert.equal(await p.getByRole('button', { name: 'Pick on map' }).count(), 0);
    const road = await st(() => {
      const w = [...app.ds.all('way')].find(w => w.tags?.name === 'High Street' && w.nodes.length > 2),
        a = app.ds.coord(w.nodes[0]),
        b = app.ds.coord(w.nodes[1]);
      return { id: w.id, at: [(a[0] * 3 + b[0]) / 4, (a[1] * 3 + b[1]) / 4] };
    });
    await p.evaluate(q => app.flyTo(q), road.at);
    await p.waitForTimeout(700);
    await click(road.at);
    await p.waitForFunction(() => app.picked?.type === 'way' && !app.picked.checking);
    const stop = await st(() => {
      const n = app.stopNodes().find(x => x.tags.name === 'Park / West');
      return [n.lon, n.lat];
    });
    await p.evaluate(q => app.flyTo(q), stop);
    await p.waitForTimeout(700);
    await click(stop);
    await p.waitForFunction(() => app.picked?.type === 'node' && !app.picked.checking);
    assert.ok((await p.locator('.over li').count()) >= 1);
    {
      const o = await p.locator('.over').boundingBox(),
        l = await p.locator('.list').boundingBox(),
        m = await p.locator('main').boundingBox();
      assert.deepEqual(o, l);
      assert.ok(o.x + o.width <= m.x);
    }
    await p.waitForTimeout(300);
    await shot('14-pick');
  });
  const rightClick = async q => {
    await settled();
    const xy = await p.evaluate(q => window.mapView.map.project(q), q),
      box = await p.locator('.map').boundingBox();
    await p.mouse.click(box.x + xy.x, box.y + xy.y, { button: 'right' });
    await p.locator('.context').waitFor();
    return p.locator('.context button').allTextContents();
  };
  await step('opens a menu on right click for a road, a stop and an empty place', async () => {
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => !app.picked);
    const q = await st(() => {
      const v = app.view().bbox,
        x = (v[0] + v[2]) / 2,
        y = (v[1] + v[3]) / 2,
        w = [...app.ds.all('way')]
          .filter(w => w.tags?.highway)
          .flatMap(w =>
            w.nodes.slice(1).map((n, i) => {
              const a = app.ds.coord(w.nodes[i]),
                b = app.ds.coord(n);
              return { id: w.id, q: [(a[0] * 3 + b[0] * 2) / 5, (a[1] * 3 + b[1] * 2) / 5] };
            }),
          )
          .sort((a, b) => Math.hypot(a.q[0] - x, a.q[1] - y) - Math.hypot(b.q[0] - x, b.q[1] - y))[0];
      return w;
    });
    assert.deepEqual(await rightClick(q.q), ['Split', 'Copy link', 'New route from here']);
    await shot('27-menu-road');
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('.context').count(), 0);
    const off = [q.q[0] + 0.0011, q.q[1] + 0.0011];
    assert.deepEqual(await rightClick(off), ['Add new stop']);
    const had = await st(() => app.stopNodes().length);
    await p.getByRole('menuitem', { name: 'Add new stop' }).click();
    await p.locator('form.pop input').waitFor();
    assert.equal(await st(() => app.stopNodes().length), had + 1);
    assert.equal(await p.locator('form.pop .picker').count(), 0);
    await p.locator('form.pop input').fill('Test Stop');
    await shot('28-new-stop');
    await p.keyboard.press('Enter');
    assert.equal(await p.locator('form.pop').count(), 0);
    await p.waitForFunction(() => app.stopNodes().some(n => n.tags.name === 'Test Stop'));
    await p.getByRole('button', { name: 'Undo', exact: true }).click();
    await p.waitForFunction(() => !app.stopNodes().some(n => n.tags.name === 'Test Stop'));
    const stop = await st(() => {
      const n = app.stopNodes().find(x => x.tags.name === 'Park / West');
      return [n.lon, n.lat];
    });
    {
      await settled();
      const xy = await p.evaluate(q => mapView.map.project(q), stop),
        box = await p.locator('.map').boundingBox();
      await p.mouse.move(box.x + xy.x + 1, box.y + xy.y);
      await p.waitForFunction(() => !document.querySelector('.stop-name').hidden);
      assert.equal(await p.locator('.stop-name').textContent(), 'Park / West');
      await shot('29-stop-name');
      await p.mouse.move(box.x + xy.x + 60, box.y + xy.y + 45);
      assert.ok(await p.locator('.stop-name').isHidden());
    }
    assert.deepEqual(await rightClick(stop), ['Edit stop', 'Copy link', 'New route from here']);
    await shot('30-menu-stop');
    await p.getByRole('menuitem', { name: 'New route from here' }).click();
    await p.waitForFunction(() => app.tool === 'drive' && app.editing);
    await idle();
  });
  await step('lays a route from the keyboard', async () => {
    await p.waitForFunction(() => app.drive?.choices.length === 2);
    assert.equal(await st(() => app.route.members.length), 1);
    {
      const c = await p.locator('.card').boundingBox(),
        r = await p.locator('.panel').boundingBox();
      assert.ok(c.x + c.width <= r.x && r.x - c.x - c.width < 30);
    }
    await p.locator('#tag-ref').fill('55');
    await p.keyboard.press('Enter');
    await p.waitForFunction(() => app.route.tags.ref === '55' && app.drive?.choices.length === 2);
    await p.evaluate(() => document.activeElement.blur());
    await p.waitForTimeout(700);
    await shot('15-direction');
    const go = async k => {
      await p.keyboard.press(k);
      await p.waitForTimeout(700);
      const ok = p.getByRole('button', { name: 'Split and continue' });
      if (await ok.isVisible()) {
        await p.waitForTimeout(700);
        asked++;
        assert.ok(
          await st(
            () =>
              app.dialog.roads.every(r => r.cuts.length) &&
              mapView.map.queryRenderedFeatures({ layers: ['splitpts'] }).length > 0,
          ),
        );
        await shot('19-split');
        await p.keyboard.press('Space');
        await p.waitForTimeout(200);
        assert.ok(await ok.isVisible());
        await p.keyboard.press('Enter');
        await p.waitForFunction(() => app.drive && !app.drive.busy && !app.dialog);
        await p.waitForTimeout(500);
      }
    };
    let asked = 0;
    const laid = () => st(() => app.drive.laid.length),
      members = () => st(() => app.route.members.map(m => m.type[0] + m.ref).join());
    await go(await st(() => app.drive.choices.find(c => c.busy > c.near).key));
    assert.equal(await laid(), 1);
    assert.ok(await st(() => app.route.members.some(m => m.type === 'way')));
    await shot('16-options');
    const one = await members();
    await go('Shift+Space');
    await shot('17-busy');
    await go('Backspace');
    assert.equal(await laid(), 1);
    assert.equal(await members(), one);
    await go('Space');
    const side = await st(() => app.drive.choices.find(c => !c.straight && !c.uturn).key);
    await go('Digit' + side);
    await go('1');
    assert.equal(await laid(), 4);
    assert.ok(asked > 0);
    assert.ok(!(await gaps()));
    await shot('18-laid');
    // Undo and Redo go through the same steps.
    const four = await members();
    await go('Control+z');
    assert.equal(await laid(), 3);
    await go('Control+Shift+z');
    assert.equal(await laid(), 4);
    assert.equal(await members(), four);
    await go('Escape');
    await p.waitForFunction(() => app.tool === 'none' && app.route?.tags.ref === '55' && app.editing);
    assert.equal(await members(), four);
    assert.equal(await sound(), gapsBefore);
    await p.waitForTimeout(600);
    await shot('20-made');
  });
  await step('continues a route by clicking a point on the map', async () => {
    const n = await st(() => app.route.members.length);
    await p.getByRole('button', { name: 'Continue by keyboard' }).click();
    await p.waitForFunction(() => app.drive?.choices.length > 0);
    await p.waitForTimeout(900);
    const at = await st(() => {
      const c = app.drive.choices.find(c => !c.uturn);
      return c.points.find(x => x.edges === c.near).at;
    });
    const had = await st(() => app.drive.laid.length);
    await click(at);
    await p.waitForTimeout(700);
    {
      const ok = p.getByRole('button', { name: 'Split and continue' });
      if (await ok.isVisible()) await ok.click();
    }
    await p.waitForFunction(n => app.drive.laid.length === n + 1, had);
    await p.keyboard.press('Enter');
    await p.waitForFunction(() => app.tool === 'none');
    assert.ok((await st(() => app.route.members.length)) >= n);
    assert.ok(!(await gaps()));
    assert.equal(await sound(), gapsBefore);
    await p.getByRole('button', { name: 'Undo', exact: true }).click();
    assert.equal(await st(() => app.route.members.length), n);
  });
  await step('adds and selects roads and stops with no tool on', async () => {
    const n = await st(() => app.route.members.length);
    assert.equal(await st(() => app.tool), 'none');
    const spot = async () =>
      st(() => {
        const r = app.route,
          used = new Set(r.members.map(m => m.type[0] + m.ref)),
          v = app.view().bbox,
          x = (v[0] + v[2]) / 2,
          y = (v[1] + v[3]) / 2,
          near = q => Math.hypot(q[0] - x, q[1] - y);
        const s = app
          .stopNodes()
          .filter(s => s.tags.highway === 'bus_stop' && !used.has('n' + s.id))
          .map(s => [s.lon, s.lat])
          .sort((a, b) => near(a) - near(b))[0];
        const w = [...app.ds.all('way')]
          .filter(w => w.tags?.highway && !used.has('w' + w.id))
          .map(w => {
            const a = app.ds.coord(w.nodes[0]),
              b = app.ds.coord(w.nodes[1]);
            return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          })
          .sort((a, b) => near(a) - near(b))[0];
        return { s, w };
      });
    await p.evaluate(() => mapView.map.setZoom(16));
    await p.waitForTimeout(700);
    const q = await spot();
    // The stop across the road is close to the mark of the route's own stop, and can still be clicked.
    {
      const o = await st(() => {
        const s = servedStop(0),
          c = p => mapView.map.project(p),
          a = c(s);
        return app
          .stopNodes()
          .map(n => [n.lon, n.lat])
          .map(x => [x, Math.hypot(c(x).x - a.x, c(x).y - a.y)])
          .filter(x => x[1] > 6)
          .sort((x, y) => x[1] - y[1])[0];
        function servedStop(i) {
          const m = app.route.members.filter(m => m.role.startsWith('platform'))[i];
          return app.ds.coord(m.ref);
        }
      });
      assert.ok(o[1] < 30, `nearest stop is ${o[1]} px away`);
      await click(o[0]);
      await p.waitForFunction(n => app.route.members.length === n + 1, n);
      await p.keyboard.press('Delete');
      await p.waitForFunction(n => app.route.members.length === n, n);
    }
    await click(q.s);
    await p.waitForFunction(n => app.route.members.length === n + 1, n);
    await p.keyboard.press('Delete');
    await p.waitForFunction(n => app.route.members.length === n, n);
    const shiftClick = async q => {
      await p.keyboard.down('Shift');
      await click(q);
      await p.keyboard.up('Shift');
    };
    await click(q.s);
    await p.waitForFunction(n => app.route.members.length === n + 1, n);
    await p.waitForTimeout(500);
    await shiftClick(q.s);
    await p.waitForFunction(n => app.route.members.length === n, n);
    await p.waitForTimeout(400);
    await shiftClick(q.w);
    await p.waitForTimeout(300);
    assert.equal(await st(() => app.route.members.length), n);
    await click(q.w);
    await p.waitForFunction(n => app.route.members.length === n + 1, n);
    await p.waitForTimeout(500);
    await shiftClick(q.w);
    await p.waitForFunction(n => app.route.members.length === n, n);
    await p.waitForTimeout(400);
    // The same with the map zoomed far out, where nothing can be added.
    await click(q.w);
    await p.waitForFunction(n => app.route.members.length === n + 1, n);
    await p.evaluate(q => mapView.map.jumpTo({ center: q, zoom: 13.5 }), q.w);
    await p.waitForTimeout(700);
    await shiftClick(q.w);
    await p.waitForFunction(n => app.route.members.length === n, n);
    await p.evaluate(q => mapView.map.jumpTo({ center: q, zoom: 16 }), q.w);
    await p.waitForTimeout(700);
    await click(q.w);
    await p.waitForFunction(n => app.route.members.length === n + 1, n);
    await p.waitForTimeout(300);
    await click(q.w);
    await p.waitForTimeout(300);
    assert.equal(await st(() => app.route.members.length), n + 1);
    await shot('21-touch');
    await p.keyboard.press('Delete');
    await p.waitForFunction(n => app.route.members.length === n, n);
  });
  await step('shows the line of travel and splits a road by hand', async () => {
    await p.getByRole('tab', { name: /^Ways/ }).click();
    await shot('21-ways');
    assert.deepEqual(await p.locator('.ways .rail[data-tip]').evaluateAll(l => l.map(e => e.dataset.tip)), [
      'The route starts here',
      'The route ends here',
    ]);
    const rows = await p.locator('.ways li').count();
    assert.equal(await p.locator('.ways .rail').count(), rows);
    assert.equal(await p.locator('.ways .rail.torn').count(), 0);
    const i = await st(() =>
      [...document.querySelectorAll('.ways li')].findIndex((_, k) => {
        const w = app.route.members.filter(m => m.type === 'way')[k];
        return app.ds.way(w.ref).nodes.length > 3;
      }),
    );
    assert.ok(i >= 0);
    await p.locator('.ways .text').nth(i).click();
    await p.waitForTimeout(700);
    await p.getByRole('button', { name: 'Split…' }).click();
    await p.waitForTimeout(900);
    await shot('22-split');
    await click(await st(() => app.splitPoints().find(q => q.junction).at));
    const ok = p.getByRole('button', { name: 'Split and continue' });
    await ok.waitFor();
    await p.waitForTimeout(700);
    await shot('23-confirm');
    // Meanwhile the map can be moved, and the rest of the editor waits.
    {
      const at = () =>
          st(() => {
            const c = mapView.map.getCenter();
            return [c.lng, c.lat, mapView.map.getZoom()];
          }),
        n = await st(() => app.route.members.length),
        a = await at(),
        box = await p.locator('.map').boundingBox();
      await p.mouse.move(box.x + 150, box.y + 600);
      await p.mouse.down();
      await p.mouse.move(box.x + 250, box.y + 520, { steps: 4 });
      await p.mouse.up();
      await p.waitForTimeout(600);
      const c = await at();
      assert.notEqual(c[0], a[0]);
      await p.mouse.wheel(0, 400);
      await p.waitForTimeout(700);
      assert.ok((await at())[2] < c[2]);
      await p.keyboard.press('Delete');
      await p.mouse.click(box.x + 200, box.y + 500);
      await p.waitForTimeout(200);
      assert.ok(await ok.isVisible());
      assert.equal(await st(() => app.route.members.length), n);
      assert.deepEqual(await p.evaluate(() => ['.top', '.list', '.panel'].map(s => document.querySelector(s).inert)), [
        true,
        true,
        true,
      ]);
      await p.locator('.roads button').click();
      await p.waitForTimeout(900);
      assert.ok((await at())[2] > 15.5);
      assert.ok(await st(() => mapView.map.queryRenderedFeatures({ layers: ['splitpts'] }).length > 0));
    }
    await p.locator('.map canvas').focus();
    await p.keyboard.press('Enter');
    await p.waitForFunction(n => document.querySelectorAll('.ways li').length === n, rows + 1);
    assert.ok(!(await gaps()));
    assert.equal(await sound(), gapsBefore);
    await p.locator('.ways .text').nth(1).click();
    await p.keyboard.press('Delete');
    await p.waitForTimeout(300);
    await shot('24-gap');
    assert.equal(
      await p.locator('.ways .rail.torn').count(),
      await st(() => app.issuesOf(app.selected).find(i => i.code === 'gaps')?.members.length ?? 0),
    );
    await p.getByRole('button', { name: 'Undo', exact: true }).click();
  });
  await step('reroutes from a road, and joins the old route where the new roads meet it', async () => {
    await st(() => {
      const r = [...app.ds.all('relation')].find(r => r.tags?.type === 'route' && r.tags.ref === '1');
      app.open(r.id, true);
      return r.id;
    });
    await idle();
    await p.waitForTimeout(900);
    const path = () => st(() => app.route.members.filter(m => m.type === 'way').map(m => m.ref)),
      before = await path(),
      edits = await st(() => app.ds.edits.size);
    // Close to the middle of the third road, from the menu of the road, while the route is only looked at.
    const at = await st(() => {
      const w = app.ds.way(app.route.members.filter(m => m.type === 'way')[1].ref).nodes,
        a = app.ds.coord(w[0]),
        b = app.ds.coord(w[1]);
      return [a[0] * 0.8 + b[0] * 0.2, a[1] * 0.8 + b[1] * 0.2];
    });
    await p.evaluate(q => mapView.map.jumpTo({ center: q, zoom: 16 }), at);
    await idle();
    await p.waitForTimeout(900);
    await rightClick(at);
    await shot('50-reroute-menu');
    await p.getByRole('menuitem', { name: 'Reroute from here' }).click();
    await p.waitForFunction(() => app.drive?.reroute && app.drive.choices.length > 0);
    await idle();
    await p.waitForTimeout(900);
    const kept = (await path()).length;
    assert.ok(kept < before.length);
    assert.deepEqual(await path(), before.slice(0, kept));
    assert.equal(await p.locator('.ways li.old').count(), before.length - kept);
    await shot('51-reroute');
    // Nothing can be saved or left half done.
    await p.getByRole('button', { name: /^Review/ }).click();
    assert.equal(await p.locator('dialog').count(), 0);
    await p.getByRole('button', { name: 'Done', exact: true }).click();
    assert.ok(await st(() => app.editing && !!app.rerouting.rest));
    const go = async (x, y) => {
      const k = await p.evaluate(
        ([x, y]) =>
          app.drive.choices
            .filter(c => !c.uturn)
            .map(c => {
              const a = c.edges[0].coords[0],
                b = c.edges[c.near - 1].coords.at(-1),
                l = Math.hypot(b[0] - a[0], b[1] - a[1]);
              return { k: c.key, v: ((b[0] - a[0]) * x + (b[1] - a[1]) * y) / l };
            })
            .sort((a, b) => b.v - a.v)[0].k,
        [x, y],
      );
      const n = await st(() => app.drive.laid.length);
      await p.keyboard.press(k);
      const ok = p.getByRole('button', { name: 'Split and continue' });
      await p.waitForFunction(n => app.drive.laid.length > n || app.dialog, n);
      if (await st(() => !!app.dialog)) {
        await ok.click();
        await p.waitForFunction(n => app.drive.laid.length > n, n);
      }
      await p.waitForTimeout(700);
    };
    await go(0, -1);
    assert.equal(await p.getByRole('button', { name: /^Join the old route/ }).count(), 0);
    await go(1, 0);
    await go(1, 0);
    for (let i = 0; i < 4 && !(await st(() => !!app.rerouting.join())); i++) await go(0, 1);
    await shot('52-meet');
    const meet = await st(() => ({ ...app.rerouting.join(), old: app.rerouting.oldRoads().length }));
    assert.ok(meet.dropped > 0 && meet.next !== null);
    // The first offer can be passed by. Back brings it again.
    await go(0, 1);
    assert.equal(await st(() => !!app.rerouting.join()), false);
    await p.keyboard.press('Backspace');
    await p.waitForFunction(() => app.rerouting.join());
    await p.waitForTimeout(500);
    await p.keyboard.press('Enter');
    await p.waitForTimeout(500);
    {
      const ok = p.getByRole('button', { name: 'Split and continue' });
      if (await ok.isVisible()) await ok.click();
    }
    await p.waitForFunction(() => !app.rerouting.rest);
    await p.waitForTimeout(600);
    await shot('53-joined');
    const after = await path();
    assert.ok(!(await gaps()));
    assert.equal(await sound(), gapsBefore);
    assert.equal(after.at(-1), before.at(-1));
    assert.equal(new Set(after).has(before[kept]), false);
    assert.equal(await st(() => app.tool), 'none');
    await p.keyboard.press('Control+z');
    await p.waitForFunction(() => app.rerouting.rest && !app.drive);
    assert.ok(await p.getByRole('button', { name: /^Join the old route/ }).isVisible());
    await shot('54-reroute-idle');
    await p.locator('.card').getByRole('button', { name: 'Cancel' }).click();
    await p.waitForFunction(() => !app.rerouting.rest);
    assert.deepEqual(await path(), before);
    assert.equal(await st(() => app.ds.edits.size), edits);
    // The same with clicks: an old road, from the list and from the map, is taken into the new part.
    await p.getByRole('tab', { name: /^Ways/ }).click();
    await p.locator('.ways .text').nth(1).click();
    await p.waitForTimeout(700);
    await p.getByRole('button', { name: 'Reroute from here' }).click();
    await p.waitForFunction(() => app.drive?.reroute && app.drive.choices.length > 0);
    await p.waitForTimeout(900);
    await p.locator('.ways li.old .text').first().click();
    await p.waitForFunction(n => app.route.members.filter(m => m.type === 'way').length === n, 3);
    await p.waitForTimeout(900);
    assert.ok(await st(() => !!app.rerouting.join()));
    const next = await st(() => {
      const c = app.rerouting.oldRoads()[1].nodes.map(n => app.ds.coord(n)),
        a = c[0],
        b = c[1];
      return [(a[0] * 2 + b[0]) / 3, (a[1] * 2 + b[1]) / 3];
    });
    await p.evaluate(q => mapView.map.jumpTo({ center: [q[0] + 0.0012, q[1]], zoom: 16 }), next);
    await p.waitForTimeout(500);
    await click(next);
    await p.waitForFunction(() => app.route.members.filter(m => m.type === 'way').length === 4);
    assert.deepEqual(await path(), before.slice(0, 4));
    await p.waitForTimeout(600);
    await p.keyboard.press('Enter');
    await p.waitForFunction(() => !app.rerouting.rest);
    assert.deepEqual(await path(), before);
    assert.equal(await st(() => app.ds.edits.size), edits);
    await p.evaluate(() => app.setEditing(false));
    const back = await st(() => [...app.ds.all('relation')].find(r => r.id < 0 && r.tags?.ref === '55').id);
    await p.evaluate(id => app.open(id, true, true), back);
    await idle();
    await p.waitForTimeout(700);
  });
  await step('edits tags', async () => {
    await p.getByRole('tab', { name: 'Info' }).click();
    {
      const type = p.getByLabel('Type', { exact: true }),
        was = await type.textContent();
      await type.click();
      assert.ok(await p.getByRole('listbox').isVisible());
      await type.press('ArrowDown');
      await type.press('Escape');
      assert.equal(await p.getByRole('listbox').count(), 0);
      assert.equal(await type.textContent(), was);
      assert.ok(await st(() => app.editing));
      await type.press('t');
      await type.press('r');
      await type.press('a');
      await type.press('m');
      await type.press('Enter');
      assert.equal(await type.textContent(), 'Tram');
      await type.click();
      await p.getByRole('option', { name: was, exact: true }).click();
      assert.equal(await type.textContent(), was);
    }
    await p.getByLabel('Number', { exact: true }).fill('100');
    await p.getByLabel('Operator', { exact: true }).fill('Test Buses');
    await p.getByLabel('Colour', { exact: true }).fill('green');
    assert.equal(await p.getByLabel('Choose the colour').inputValue(), '#008000');
    {
      const a = 'Alpha',
        b = 'Beta';
      await p.getByLabel('From', { exact: true }).fill(a);
      await p.getByLabel('To', { exact: true }).fill(b);
      await p.getByRole('button', { name: 'Generate' }).click();
      const n = await p.getByLabel('Name', { exact: true }).inputValue();
      assert.ok(n.includes('100') && n.includes(a) && n.endsWith(b), n);
    }
    await p.getByRole('button', { name: 'Add tag' }).click();
    {
      const key = p.locator('.tagedit [aria-label=Key]').last();
      await key.fill('inter');
      await key.press('ArrowDown');
      await key.press('Enter');
      assert.equal(await key.inputValue(), 'interval');
    }
    await p.locator('.tagedit [aria-label^="Value of"]').last().fill('15');
    await p.waitForTimeout(200);
    await shot('9-info');
    await p.keyboard.press('Enter');
    await p.waitForFunction(
      () =>
        app.route.tags.ref === '100' && app.route.tags.operator === 'Test Buses' && app.route.tags.interval === '15',
    );
  });
  await step('edits many routes at once', async () => {
    await p.getByLabel('Filter routes').fill('bus');
    const box = p.locator('.rows .item input').first(),
      seen = () => box.evaluate(e => getComputedStyle(e).opacity);
    await p.mouse.move(700, 500);
    assert.equal(await seen(), '0');
    await p.locator('.head input').check();
    assert.equal(await seen(), '1');
    await p.getByRole('button', { name: 'Edit selected' }).click();
    await p.getByLabel('New value').fill('Town Transit Ltd');
    await shot('10-bulk');
    await p.locator('dialog > footer button.main').click();
    await idle();
    assert.ok(await st(() => [...app.checked].every(i => app.ds.relation(i).tags.operator === 'Town Transit Ltd')));
    await p.getByRole('tab', { name: /^Safe fixes/ }).click();
    const boxes = p.locator('.modal-body .plain input');
    for (let i = 0; i < (await boxes.count()); i++) await boxes.nth(i).check();
    await p.getByRole('button', { name: 'Apply fixes' }).click();
    await idle();
    await p.getByRole('button', { name: 'Close', exact: true }).click();
    await p.getByLabel('Filter routes').fill('');
  });
  await step('applies a stretch to other routes', async () => {
    await p.getByRole('button', { name: 'Settings' }).click();
    await p.waitForTimeout(200);
    await shot('31-settings');
    await p.getByRole('tab', { name: 'Routes' }).click();
    await shot('32-names-auto');
    const tpl = n => p.getByLabel('Template').nth(n),
      all = () => p.getByLabel('Template').evaluateAll(e => e.map(x => x.value)),
      learned = await all();
    assert.ok(learned.includes('Bus {ref}: {from} => {to}'), learned.join());
    assert.ok(await p.getByText(/^Worked out from/).isVisible());
    for (const c of ['Tbilisi', 'Moscow', 'Munich']) {
      await p.getByRole('button', { name: c, exact: true }).click();
      await p.waitForTimeout(150);
      await shot('33-' + c);
      assert.notDeepEqual(await all(), learned);
    }
    await p.getByRole('button', { name: 'Routes in the list' }).click();
    assert.deepEqual(await all(), learned);
    const k = learned.indexOf('Bus {ref}: {from} => {to}');
    await tpl(k).fill('Line ');
    await p.getByRole('button', { name: 'Number', exact: true }).click();
    await tpl(k).press('End');
    await tpl(k).pressSequentially(' - ');
    await p.getByRole('button', { name: 'To', exact: true }).click();
    assert.equal(await tpl(k).inputValue(), 'Line {ref} - {to}');
    assert.ok(await p.getByText(/^These are your templates/).isVisible());
    await p.getByRole('button', { name: 'Tbilisi' }).click();
    await p.getByRole('button', { name: 'Put my templates back' }).click();
    assert.equal(await tpl(k).inputValue(), 'Line {ref} - {to}');
    await shot('33-own');
    await p.getByRole('button', { name: 'Save settings' }).click();
    assert.equal(await st(() => app.suggestName({ route: 'bus', ref: '5', from: 'A', to: 'B' })), 'Line 5 - B');
    await p.locator('.head input').first().check();
    await p.getByRole('button', { name: 'Edit selected' }).click();
    await p.getByLabel('Do this').click();
    await p.getByRole('option', { name: 'Generate the name from other fields' }).click();
    await p.waitForTimeout(100);
    await shot('34-bulk-names');
    assert.ok((await p.locator('.preview tr').count()) > 2);
    await p.getByRole('button', { name: 'Close', exact: true }).click();
    await p.locator('.head input').first().uncheck();
    await p.evaluate(() => app.saveSettings({ ...app.settings, names: null }));
    const id = await st(() => {
      const r = app.routes().find(r => r.tags.ref === '1');
      app.open(r.id);
      return r.id;
    });
    await idle();
    await edit();
    await p.getByRole('tab', { name: /^Ways/ }).click();
    await p.locator('.ways .text').first().click();
    await p
      .locator('.ways .text')
      .nth(1)
      .click({ modifiers: ['Shift'] });
    assert.equal(await st(() => app.chosen.size), 2);
    {
      const c = p.locator('.ways li'),
        y = (await c.first().boundingBox()).y;
      await shot('11a-ways-bulk');
      await c.nth(1).locator('input').uncheck();
      assert.equal(await st(() => app.chosen.size), 1);
      await c.first().locator('input').uncheck();
      assert.equal((await c.first().boundingBox()).y, y);
      await c.first().locator('input').click();
      await c
        .nth(1)
        .locator('input')
        .click({ modifiers: ['Shift'] });
      assert.equal(await st(() => app.chosen.size), 2);
    }
    await p.getByRole('button', { name: 'Apply to other routes' }).click();
    await p.getByText('Red is the old path, green the new one.').waitFor();
    await shot('11-segment');
    await p.getByRole('region', { name: 'Apply to other routes' }).getByRole('button', { name: 'Cancel' }).click();
    assert.ok(id);
  });
  await step('saves', async () => {
    await p.getByRole('button', { name: /^Review/ }).click();
    {
      const t = await p.getByLabel('What did you change').inputValue();
      assert.match(t, /^Add .*bus/i);
      console.log('  comment:', t);
    }
    await p.waitForTimeout(300);
    await shot('12-save');
    await st(() => {
      const r = [...app.ds.edits.values()].find(e => e?.type === 'relation' && e.id > 0 && e.tags.type === 'route'),
        w = r.members.find(m => m.type === 'way').ref;
      window.known = 'w' + w;
      app.askedUses.clear();
      app.askedUses.set(known, Date.now());
      app.askedUses.set('w1', Date.now());
    });
    await p.getByRole('button', { name: 'Save to the sample' }).click();
    await p.waitForFunction(() => app.ds.edits.size === 0);
    assert.deepEqual(await st(() => [...app.askedUses.keys()]), ['w1']);
    assert.ok(await st(() => app.listed.every(i => i > 0)));
  });
  await step('shows and edits the whole line and syncs its tags', async () => {
    const c = await b.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 }),
      q = await c.newPage();
    q.on('pageerror', e => errors.push(String(e)));
    await q.goto(url);
    await q.waitForFunction(() => window.app?.listed.length > 5 && !app.busy);
    await q.waitForTimeout(800);
    const pic = async n => {
        if (shots) await q.screenshot({ path: `${shots}/${n}.png` });
      },
      get = f => q.evaluate(f),
      whole = q.locator('.panel nav .whole > button'),
      variant = i => q.locator('.panel nav .item:not(.whole) > button').nth(i),
      done = q.getByRole('button', { name: 'Done', exact: true }),
      sync = q.getByRole('button', { name: 'Sync…' }),
      field = k => q.locator('#tag-' + k);
    await q.locator('.rows .item > button').filter({ hasText: 'Bus 2' }).first().click();
    await q.waitForTimeout(1200);
    // Looking stays looking.
    await whole.click();
    assert.ok(await q.locator('.tagview').getByText('Town Transit').isVisible());
    assert.equal(await done.count(), 0);
    assert.equal(await q.locator('.panel nav .on').count(), 1);
    assert.equal(await q.locator('.panel nav .badge').count(), 0);
    assert.equal(await q.locator('.panel header .badge').count(), 1);
    await pic('30-line');
    await variant(1).click();
    await q.waitForTimeout(900);
    assert.equal(await done.count(), 0);
    assert.ok(await q.getByRole('tab', { name: /^Stops/ }).isVisible());
    // Editing stays editing, on the line and on each variant.
    await whole.click();
    await q.keyboard.press('Control+e');
    await done.waitFor();
    assert.ok(await field('operator').isVisible());
    assert.equal(await field('from').count(), 0);
    assert.equal(await sync.count(), 0);
    const before = await get(() => JSON.stringify(app.route.members));
    await q.keyboard.press('Delete');
    assert.equal(await get(() => JSON.stringify(app.route.members)), before);
    await field('operator').fill('New Transit');
    await q.keyboard.press('Tab');
    await sync.waitFor();
    assert.equal(await get(() => app.line.tags.operator), 'New Transit');
    assert.equal(await get(() => app.line.tags.type), 'route_master');
    assert.equal(await get(() => app.route.tags.operator), 'Town Transit');
    await pic('31-line-edit');
    for (const i of [0, 1]) {
      await variant(i).click();
      await q.waitForTimeout(900);
      assert.ok(await done.isVisible());
      assert.ok(await get(() => app.editing));
      assert.ok(await sync.isVisible());
    }
    // One title for the whole line. Ctrl + S is Done and keeps what is typed.
    const heads = [];
    for (const i of [0, 1]) {
      await variant(i).click();
      await q.waitForTimeout(300);
      heads.push(await q.locator('.panel h2').first().innerText());
    }
    assert.deepEqual(heads, ['Bus 2', 'Bus 2']);
    await q.getByRole('tab', { name: 'Info' }).click();
    await field('via').fill('Somewhere');
    await q.keyboard.press('Control+s');
    await q.waitForFunction(() => !app.editMode && app.route.tags.via === 'Somewhere');
    await q.keyboard.press('Meta+s');
    assert.equal(await get(() => app.editMode), false);
    await q.keyboard.press('Control+e');
    await done.waitFor();
    await get(() => {
      app.ds.undo();
      app.emit();
    });
    await q.getByRole('tab', { name: /^Stops/ }).click();
    await q.keyboard.press('Meta+s');
    assert.equal(await done.count(), 0);
    await q.keyboard.press('Control+e');
    await done.waitFor();
    // The mark of unsaved changes stands right of everything else in a row.
    await q.evaluate(() => {
      const id = app.listed.find(i => app.ds.relation(i).tags.ref === '5');
      app.ds.change('x', tx => tx.tags('relation', id, t => ({ ...t, note: 'x' })));
      app.emit();
    });
    await q.waitForTimeout(200);
    const five = q.locator('.rows .item', { hasText: 'Chapel Street' }),
      box = async s => await five.locator(s).boundingBox();
    assert.ok((await box('.edited')).x >= (await box('.flag:not(.maybe)')).x + (await box('.flag:not(.maybe)')).width);
    await pic('37-marks');
    await q.evaluate(() => {
      app.ds.undo();
      app.emit();
    });
    await q.waitForTimeout(200);
    await pic('32-variant');
    await sync.click();
    await q.waitForTimeout(200);
    await pic('33-sync');
    assert.ok(
      await q
        .locator('.sync')
        .getByRole('radio', { name: /^New Transit/ })
        .isChecked(),
    );
    await q.getByRole('button', { name: 'Sync 1 tag' }).click();
    await q.waitForFunction(() => app.route.tags.operator === 'New Transit');
    await q.waitForTimeout(200);
    assert.equal(await sync.count(), 0);
    assert.ok(
      await get(() =>
        app.line.members.every(
          m => app.ds.relation(m.ref).tags.operator === 'New Transit' && app.ds.relation(m.ref).tags.from,
        ),
      ),
    );
    await q.getByRole('button', { name: 'Undo', exact: true }).click();
    await sync.waitFor();
    assert.ok(await done.isVisible());
    await q.getByRole('tab', { name: /^Ways/ }).click();
    await q.waitForTimeout(200);
    await pic('34-ways-edit');
    assert.equal(
      await q
        .locator('.ways')
        .getByText(/residential|secondary|primary|tertiary/)
        .count(),
      0,
    );
    await whole.click();
    await q.keyboard.press('Escape');
    assert.equal(await done.count(), 0);
    assert.ok(await get(() => app.onLine));
    await variant(0).click();
    await q.getByRole('tab', { name: /^Ways/ }).click();
    await q.waitForTimeout(300);
    await pic('35-ways-view');
    await q.getByRole('tab', { name: /^Stops/ }).click();
    await pic('36-stops');
    await c.close();
  });
  await step('shows possible issues everywhere or only in the panel, and renames and deletes stops', async () => {
    const c = await b.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 }),
      q = await c.newPage();
    q.on('pageerror', e => errors.push(String(e)));
    await q.goto(url);
    await q.waitForFunction(() => window.app?.listed.length > 5 && !app.busy);
    await q.waitForTimeout(800);
    const pic = async n => {
        if (shots) await q.screenshot({ path: `${shots}/${n}.png` });
      },
      get = f => q.evaluate(f);
    // A road of route 2 becomes one-way against it: that is only a possible issue.
    await get(() => {
      const r = app.listed.map(i => app.ds.relation(i)).find(r => r.tags.ref === '2'),
        w = r.members.find(m => m.type === 'way').ref;
      app.ds.change('x', tx => {
        tx.tags('way', w, t => ({ ...t, oneway: 'yes' }));
      });
      if (!app.issuesOf(r.id).some(i => i.code === 'oneway'))
        app.ds.change('x', tx => tx.tags('way', w, t => ({ ...t, oneway: '-1' })));
      app.emit();
      window.two = r.id;
      app.open(r.id, true);
    });
    await q.waitForTimeout(1300);
    assert.ok((await q.locator('.rows .flag.maybe').count()) > 0);
    assert.ok(
      await q
        .locator('.issues .maybe')
        .getByText(/against one-way/)
        .isVisible(),
    );
    const all = await q.locator('.rows .flag.maybe').count();
    await q.getByRole('button', { name: 'Hide possible issues' }).click();
    assert.equal(await q.locator('.panel .flag.maybe').count(), 0);
    assert.equal(await q.locator('.rows .flag.maybe').count(), all);
    await q.getByRole('button', { name: 'Settings', exact: true }).click();
    await q.getByRole('tab', { name: 'Validation' }).click();
    assert.ok(await q.getByLabel('Show possible issues').isChecked());
    await pic('43-validation');
    await q.getByLabel('Show possible issues').uncheck();
    await q.getByRole('button', { name: 'Save settings' }).click();
    await q.waitForTimeout(300);
    assert.equal(await q.locator('.flag.maybe').count(), 0);
    assert.equal(
      await q
        .locator('.issues')
        .getByText(/against one-way/)
        .count(),
      0,
    );
    assert.equal(await q.locator('.panel nav input').count(), 0);
    assert.equal(await q.locator('.panel > header p').count(), 0);
    await q.getByRole('button', { name: /^Show \d+ possible issue/ }).click();
    assert.ok(
      await q
        .locator('.issues .maybe')
        .getByText(/against one-way/)
        .isVisible(),
    );
    assert.equal(await q.locator('.rows .flag.maybe').count(), 0);
    await q.getByRole('tab', { name: /^Ways/ }).click();
    await q.waitForTimeout(200);
    assert.equal(await q.locator('.ways .rail.against').count(), 1);
    await pic('40-maybe');
    await q.getByRole('button', { name: 'Hide possible issues' }).click();
    assert.equal(await q.locator('.flag.maybe').count(), 0);
    assert.equal(await q.locator('.ways .rail.against').count(), 0);
    // Rename from the list of stops.
    await q.getByRole('tab', { name: /^Stops/ }).click();
    await q.keyboard.press('Control+e');
    await q.waitForTimeout(900);
    await q.locator('.stops .text').nth(2).click();
    await q.waitForTimeout(700);
    await q.getByRole('button', { name: 'Edit stop…' }).click();
    const form = q.locator('.stop-edit');
    await form.waitFor();
    await pic('41-stop');
    await form.locator('input').first().fill('Mill Lane');
    await form.getByRole('button', { name: 'Done' }).click();
    assert.equal(await form.count(), 0);
    assert.ok(await q.locator('.stops').getByText('Mill Lane').isVisible());
    // Delete one that another route uses as well: that is said first.
    await get(() => {
      const m = app.route.members[2],
        other = app.listed.find(i => app.ds.relation(i).tags.ref === '5');
      window.stop = m.ref;
      window.other = other;
      app.ds.change('x', tx => tx.members(other, l => [...l, { ...m }]));
      app.emit();
    });
    await q.locator('.stops .text').nth(2).click();
    await q.waitForTimeout(700);
    await q.getByRole('button', { name: 'Edit stop…' }).click();
    const n = await get(() => app.route.members.length);
    await form.getByRole('button', { name: 'Delete', exact: true }).click();
    await form.getByRole('alert').waitFor();
    assert.match(await form.getByRole('alert').innerText(), /Also used by \d+ routes?/);
    await pic('42-stop-delete');
    await form.getByRole('button', { name: 'Delete everywhere' }).click();
    await q.waitForFunction(n => app.route.members.length === n - 1, n);
    assert.ok(
      await get(
        () => !app.ds.node(window.stop) && !app.ds.relation(window.other).members.some(m => m.ref === window.stop),
      ),
    );
    assert.equal(await form.count(), 0);
    await q.getByRole('button', { name: 'Undo', exact: true }).click();
    assert.ok(
      await get(
        () =>
          app.ds.node(window.stop).tags.name === 'Mill Lane' &&
          app.ds.relation(window.other).members.some(m => m.ref === window.stop),
      ),
    );
    await c.close();
  });
  await step('shows tips with the name, the keys and the use of a button', async () => {
    const tip = p.locator('.tip:popover-open');
    await p.evaluate(() => {
      const r = app.listed.map(i => app.ds.relation(i)).find(r => r.tags.ref === '1');
      return app.open(r.id, true, true);
    });
    await idle();
    await p.waitForTimeout(500);
    await p.getByRole('button', { name: 'Build path from stops' }).hover();
    await tip.waitFor();
    assert.equal(await tip.locator('b').innerText(), 'Build path from stops');
    assert.match(await tip.locator('p').innerText(), /^Along the roads/);
    await shot('55-tip');
    await p.getByRole('button', { name: 'Done', exact: true }).hover();
    await tip.getByText('Ctrl + S').waitFor();
    await shot('56-tip-key');
    // Also on a button that is off, and on those of the map itself.
    await p.locator('.ways li, .stops li').first().waitFor();
    await p.evaluate(() => {
      app.ds.future = [];
      app.emit();
    });
    const redo = await p.getByRole('button', { name: 'Redo', exact: true }).boundingBox();
    await p.mouse.move(redo.x + 10, redo.y + 10);
    await tip.getByText('Redo').waitFor();
    await p.getByRole('button', { name: 'Zoom in' }).hover();
    await tip.getByText('Zoom in').waitFor();
    assert.equal(await p.getByRole('button', { name: 'Zoom in' }).getAttribute('title'), null);
    await p.mouse.move(600, 500);
    await p.waitForFunction(() => !document.querySelector('.tip:popover-open'));
    await p.evaluate(() => app.setEditing(false));
  });
  await step('keeps the open route on the right while another road is looked at', async () => {
    const id = await st(() => {
      const r = app.listed.map(i => app.ds.relation(i)).find(r => r.tags.ref === '4');
      app.open(r.id, true);
      return r.id;
    });
    await idle();
    const other = await st(() => {
      const own = new Set(app.route.members.map(m => m.ref));
      for (const i of app.listed)
        for (const m of app.ds.relation(i).members) {
          const w = m.type === 'way' && !own.has(m.ref) && app.ds.way(m.ref);
          if (w?.tags?.highway && w.tags.highway !== 'platform') {
            const a = app.ds.coord(w.nodes[0]),
              b = app.ds.coord(w.nodes[1]);
            return { id: w.id, q: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
          }
        }
    });
    await p.evaluate(q => app.flyTo(q), other.q);
    await p.waitForTimeout(900);
    await settled();
    await click(other.q);
    await p.waitForFunction(() => app.picked && !app.picked.checking);
    await p.waitForTimeout(400);
    assert.equal(await st(() => app.selected), id);
    assert.ok(await p.locator('.panel').isVisible());
    assert.ok(await p.locator('.over').isVisible());
    assert.ok(await st(() => mapView.map.queryRenderedFeatures({ layers: ['range'] }).length > 0));
    await shot('60-panel-stays');
    await p.setViewportSize({ width: 390, height: 800 });
    await p.waitForTimeout(300);
    await shot('61-panel-phone');
    assert.ok(
      await p.evaluate(() => {
        const b = document.querySelector('.over').getBoundingClientRect();
        return !!document.elementFromPoint(b.x + b.width / 2, b.y + 40)?.closest('.over');
      }),
    );
    await p.setViewportSize({ width: 1440, height: 900 });
    await p.waitForTimeout(300);
    await p.keyboard.press('Escape');
    assert.equal(await st(() => app.picked), null);
    assert.equal(await st(() => app.selected), id);
    await p.keyboard.press('n');
    assert.equal(await st(() => app.selected), id);
    await p.locator('.over').waitFor();
    await p.keyboard.press('/');
    await p.waitForFunction(() => document.activeElement?.matches('.search input'));
    assert.equal(await st(() => app.tool), 'none');
    await p.keyboard.type('zo');
    assert.equal(await st(() => app.query), 'zo');
    await p.evaluate(() => {
      app.set({ query: '' });
      document.activeElement.blur();
    });
  });
  await step('has a hotkey for every action', async () => {
    const tab = () => p.locator('.panel [role=tab][aria-selected=true]').innerText();
    await p.getByRole('tab', { name: /^Stops/ }).click();
    await p.keyboard.press(']');
    assert.match(await tab(), /^Ways/);
    await p.keyboard.press('[');
    await p.keyboard.press('[');
    assert.match(await tab(), /^Info/);
    await p.keyboard.press(']');
    await p.evaluate(() => mapView.map.jumpTo({ zoom: 17 }));
    await p.keyboard.press('z');
    await p.waitForFunction(() => mapView.map.getZoom() < 16.5);
    await settled();
    await p.keyboard.press('p');
    assert.equal(await st(() => app.tool), 'none'); // only while editing
    // By the place of the key: this is what a Russian layout sends for P.
    const ru = (key, code) =>
      p.evaluate(
        ([key, code]) => {
          document.body.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }));
        },
        [key, code],
      );
    await p.keyboard.press('Control+e');
    await idle();
    await ru('з', 'KeyP');
    assert.equal(await st(() => app.tool), 'newstop');
    await p.keyboard.press('p');
    assert.equal(await st(() => app.tool), 'none');
    await p.keyboard.press('k');
    await p.waitForFunction(() => app.tool === 'drive');
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => app.tool === 'none');
    await p.locator('.stops .text').nth(1).click();
    const at = await st(() => app.member);
    await p.keyboard.press('Alt+ArrowUp');
    await p.waitForFunction(at => app.member !== at, at);
    await p.keyboard.press('Control+z');
    await p.getByRole('button', { name: 'More', exact: true }).click();
    await p.locator('.panel .more kbd').first().waitFor();
    await shot('62-more-keys');
    await p.keyboard.press('z');
    await p.locator('.panel .more').waitFor({ state: 'detached' });
    const n = await st(() => app.listed.length);
    await p.keyboard.press('d');
    await p.waitForFunction(n => app.listed.length === n + 1, n);
    await idle();
    await p.keyboard.press('Control+Enter');
    await p.getByRole('heading', { name: 'Review changes' }).waitFor();
    await p.keyboard.press('d');
    await p.waitForTimeout(200);
    assert.equal(await st(() => app.listed.length), n + 1);
    await p.keyboard.press('Escape');
    await p.keyboard.press('Control+z');
    await p.getByRole('button', { name: 'Help' }).click();
    await p.locator('.manual').getByRole('button', { name: 'Finding routes' }).click();
    await p.locator('.manual').getByRole('heading', { name: 'Search and filters' }).waitFor();
    await p.waitForFunction(
      () =>
        document.querySelector('.manual img')?.naturalWidth > 0 ||
        document.querySelector('.manual img').loading === 'lazy',
    );
    await shot('63-manual');
    await p.locator('.manual').getByRole('button', { name: 'Contents' }).click();
    await p.locator('.manual').getByRole('button', { name: 'Hotkeys' }).click();
    await p.getByText('Build path from stops', { exact: true }).waitFor();
    await shot('63-hotkeys');
    await p.keyboard.press('Escape');
    await p.keyboard.press('Shift+Slash');
    await p.getByRole('heading', { name: 'Help' }).waitFor();
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => !app.dialog);
    // Every key that a button carries is in the list.
    const listed = await p.evaluate(() => {
        app.set({ dialog: { kind: 'help', keys: true } });
        return new Promise(f =>
          setTimeout(() => {
            const l = [...document.querySelectorAll('.hotkeys kbd')].map(k => k.textContent);
            app.set({ dialog: null });
            f(l);
          }, 100),
        );
      }),
      used = await p.evaluate(() => [...new Set([...document.querySelectorAll('[data-key]')].map(e => e.dataset.key))]);
    assert.deepEqual(
      used.filter(k => !listed.includes(k)),
      [],
    );
    await p.evaluate(() => app.open(null));
  });
  await step('suggests stops for changed ways, and a path for changed stops', async () => {
    const c = await b.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 }),
      q = await c.newPage(),
      get = (f, x) => q.evaluate(f, x),
      pic = async n => {
        if (shots) await q.screenshot({ path: `${shots}/${n}.png` });
      };
    q.on('pageerror', e => errors.push(String(e)));
    await q.goto(url);
    await q.waitForFunction(() => window.app?.listed.length > 5 && !app.busy);
    await get(() => {
      const r = app.listed.map(i => app.ds.relation(i)).find(r => r.tags.ref === '2');
      return app.open(r.id, true, true);
    });
    await q.waitForTimeout(900);
    const card = q.locator('.card'),
      names = () => get(() => app.route.members.filter(m => m.type === 'node').map(m => app.ds.node(m.ref).tags.name)),
      was = await names(),
      gaps = () => get(() => app.issuesOf(app.selected).filter(i => i.severity !== 'maybe').length);
    assert.equal(await card.count(), 0);
    // A stop on another street: the way round is only shown until it is accepted.
    await get(() => app.addStop('node', app.stopNodes().find(n => n.tags.name === 'High / Market').id));
    await card.getByRole('heading', { name: 'Suggested path' }).waitFor();
    assert.equal((await names()).indexOf('High / Market'), 7);
    const ways = await get(() => app.route.members.filter(m => m.type === 'way').length);
    await q.waitForTimeout(400);
    const red = () => get(() => mapView.map.queryRenderedFeatures({ layers: ['offer-gone'] }).length);
    await pic('58-offer-path');
    await card.getByRole('button', { name: 'Use this path' }).click();
    await q
      .getByRole('dialog')
      .getByRole('button', { name: /^Split/ })
      .click();
    await card.getByRole('heading', { name: 'Suggested stops' }).waitFor();
    assert.ok((await get(() => app.route.members.filter(m => m.type === 'way').length)) > ways);
    assert.equal(await gaps(), 0);
    // The new path passes three more stops, on the way there and back. One of them is not wanted.
    await q.waitForTimeout(700);
    await pic('59-offer-stops');
    assert.ok(await get(() => [...app.ds.edits.values()].some(e => e?.type === 'way')));
    assert.equal(await card.getByRole('checkbox').count(), 3);
    await card.getByRole('checkbox').last().uncheck();
    await card.getByRole('button', { name: 'Apply' }).click();
    // Other routes still have the old path. That is asked about once.
    await card.getByRole('heading', { name: 'Old path in other routes' }).waitFor();
    await card.getByRole('button', { name: 'Dismiss' }).click();
    await card.waitFor({ state: 'detached' });
    assert.equal((await names()).filter(n => n === 'High / Central').length, 1);
    await q.waitForTimeout(500);
    assert.equal(await card.count(), 0);
    // Without the ways that needed them, the splits are gone, and come back with undo.
    await get(() => app.remove(app.route.members.flatMap((m, i) => (m.type === 'way' ? [i] : []))));
    assert.ok(!(await get(() => [...app.ds.edits.values()].some(e => e?.type === 'way'))));
    await q.getByText('whole again').waitFor();
    await get(() => app.undo());
    assert.ok(await get(() => [...app.ds.edits.values()].some(e => e?.type === 'way')));
    // Everything can be undone, and nothing is suggested for what was there before.
    await get(() => {
      while (app.ds.past.length) app.undo();
    });
    await q.waitForTimeout(600);
    assert.equal(await card.count(), 0);
    assert.deepEqual(await names(), was);
    // Without its last road the route no longer reaches the last stop.
    await get(() => app.remove([app.route.members.length - 1]));
    await card.getByText('Take out, no longer on the path').waitFor();
    // The road that is left is red along its whole length, and only the lists scroll.
    await get(() => app.zoomTo(app.selected));
    await q.waitForTimeout(900);
    assert.ok((await red()) > 0);
    await pic('64-offer-red');
    await q.setViewportSize({ width: 1400, height: 290 });
    await q.waitForTimeout(500);
    await pic('65-offer-scroll');
    {
      const s = await get(() =>
        ['.card', '.card ul', '.card .body'].map(x => {
          const e = document.querySelector(x);
          return (
            e.scrollHeight > e.clientHeight + 1 &&
            getComputedStyle(e).overflowY !== 'visible' &&
            getComputedStyle(e).overflowY !== 'hidden'
          );
        }),
      );
      assert.deepEqual(s, [false, false, true]);
      const y = await card.boundingBox(),
        d = await card.getByRole('button', { name: 'Dismiss' }).boundingBox();
      assert.ok(d.y + d.height <= y.y + y.height);
    }
    await q.setViewportSize({ width: 1400, height: 900 });
    await q.waitForTimeout(300);
    {
      const row = q.locator('.stops li:not(.on)').nth(3),
        ground = () => row.evaluate(e => getComputedStyle(e).backgroundColor),
        plain = await ground();
      await row.hover();
      assert.notEqual(await ground(), plain);
    }
    await card.getByRole('button', { name: 'Dismiss' }).click();
    await q.waitForTimeout(500);
    assert.equal(await card.count(), 0);
    assert.deepEqual(await names(), was);
    await c.close();
  });
  await step('works on a phone-sized screen', async () => {
    await p.setViewportSize({ width: 390, height: 800 });
    await p.waitForTimeout(600);
    await shot('13-phone');
    assert.ok(await st(() => document.documentElement.scrollWidth <= innerWidth));
  });
  await step('switches the language by touch before any route is listed', async () => {
    const c = await b.newContext({ viewport: { width: 412, height: 839 }, hasTouch: true, isMobile: true }),
      q = await c.newPage();
    await q.goto(url);
    await q.waitForFunction(() => window.app);
    await q.evaluate(() => {
      app.listed = [];
      app.emit();
    });
    await q.getByRole('button', { name: 'Language of names' }).tap();
    const g = q.locator('.menu').getByRole('button', { name: 'English' });
    assert.ok(await g.isVisible());
    if (shots) await q.screenshot({ path: `${shots}/26-phone-language.png` });
    await g.tap();
    assert.equal(await q.evaluate(() => app.lang), 'en');
    await c.close();
  });
  await step('reaches the ticks and the menu by long press', async () => {
    const c = await b.newContext({ viewport: { width: 412, height: 839 }, hasTouch: true, isMobile: true }),
      q = await c.newPage();
    await q.goto(url);
    await q.waitForFunction(() => window.app?.listed.length > 5 && !app.busy);
    await q.waitForTimeout(800);
    const cdp = await c.newCDPSession(q),
      hold = async (x, y) => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await q.waitForTimeout(750);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await q.waitForTimeout(250);
      };
    const r = await q.locator('.rows .item').nth(2).boundingBox();
    await hold(r.x + 120, r.y + 10);
    assert.equal(await q.evaluate(() => app.checked.size), 1);
    assert.equal(await q.evaluate(() => app.selected), null);
    assert.ok(await q.locator('.rows .item input').first().isVisible());
    const m = await q.locator('.map').boundingBox();
    await hold(m.x + 40, m.y + 80);
    assert.ok(await q.locator('.context').isVisible());
    if (shots) await q.screenshot({ path: `${shots}/29-phone-menu.png` });
    await c.close();
  });
  // The real editor on a phone against a stand-in for the practice server. Nothing here reaches OSM.
  await step('signs in on a phone in the same tab, and keeps the changes', async () => {
    const c = await b.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true }),
      q = await c.newPage(),
      site = new URL(url).origin,
      asked = [],
      dialogs = [];
    let deny = false;
    q.on('dialog', d => {
      dialogs.push(d.type());
      d.accept();
    });
    await c.route(
      u => u.origin !== site,
      r => {
        const u = new URL(r.request().url()),
          cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
        if (u.pathname === '/oauth2/authorize') {
          asked.push(u);
          const back = `${u.searchParams.get('redirect_uri')}?${new URLSearchParams({ ...(deny ? { error: 'access_denied' } : { code: 'c1' }), state: u.searchParams.get('state') })}`;
          return r.fulfill({
            contentType: 'text/html',
            headers: { 'cross-origin-opener-policy': 'same-origin' },
            body: `<a id="go" href="${back.replaceAll('&', '&amp;')}">Authorize</a>`,
          });
        }
        if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: cors });
        if (u.pathname === '/oauth2/token') {
          asked.push(u);
          return r.fulfill({ json: { access_token: 't1' }, headers: cors });
        }
        if (u.pathname.endsWith('/user/details.json'))
          return r.fulfill({
            json: { user: { display_name: 'Tester', img: { href: 'https://pictures.invalid/a.png' } } },
            headers: cors,
          });
        return r.abort();
      },
    );
    await q.addInitScript(() => {
      if (!localStorage.getItem('tre:settings'))
        localStorage.setItem(
          'tre:settings',
          JSON.stringify({
            server: 'sandbox',
            overpass: ['https://overpass.invalid/'],
            names: null,
            clientId: { live: '', sandbox: 'id1' },
          }),
        );
    });
    await q.goto(`${site}/#12.5/41.7/44.8`);
    await q.waitForFunction(() => window.mapView?.app);
    await q.evaluate(async () => {
      await mapView.app.signedIn({ name: 'Before' });
      return mapView.app.newRoute();
    });
    await q.waitForFunction(() => mapView.app.ds.edits.size === 1);
    await q.evaluate(() => mapView.app.logout());
    assert.equal(await q.evaluate(() => mapView.app.editing), false);
    assert.ok(await q.getByRole('button', { name: '1 unsaved change' }).isVisible());
    assert.equal(await q.getByRole('button', { name: 'Create new route' }).count(), 0);
    await q.evaluate(() => mapView.app.newRoute());
    assert.equal(await q.evaluate(() => mapView.app.ds.edits.size), 1);
    const login = q.getByRole('button', { name: 'Log in' });
    {
      const x = await login.boundingBox();
      assert.ok(x.x >= 0 && x.x + x.width <= 390, `Log in at ${x.x}`);
    }
    if (shots) await q.screenshot({ path: `${shots}/50-phone-login.png` });
    deny = true;
    await login.tap();
    await q.locator('#go').tap();
    await q.getByText('Sign-in was cancelled').waitFor();
    assert.equal(await q.evaluate(() => mapView.app.ds.edits.size), 1);
    assert.equal(await q.evaluate(() => location.search), '');
    deny = false;
    await q.evaluate(() => mapView.app.set({ dialog: { kind: 'save' } }));
    await q.getByRole('button', { name: 'Sign in to save' }).tap();
    await q.locator('#go').tap();
    await q.waitForFunction(() => window.mapView?.app.user?.name === 'Tester');
    await q.getByRole('button', { name: 'Save to practice server' }).waitFor();
    assert.equal(await q.evaluate(() => mapView.app.ds.edits.size), 1);
    assert.equal(await q.evaluate(() => location.search), '');
    assert.ok((await q.evaluate(() => location.hash)).startsWith('#12.5/41.7'));
    assert.equal(c.pages().length, 1);
    assert.deepEqual(dialogs, []);
    assert.equal(asked.at(-1).searchParams.get('code'), 'c1');
    assert.ok(asked.at(-1).searchParams.get('code_verifier'));
    if (shots) await q.screenshot({ path: `${shots}/51-phone-save.png` });
    await q.reload();
    await q.waitForFunction(() => window.mapView?.app.user?.name === 'Tester');
    const me = q.getByRole('button', { name: 'Account of Tester' });
    await q.waitForFunction(() => document.querySelector('.avatar')?.textContent === 'T');
    await me.tap();
    assert.equal(
      await q.getByRole('link', { name: 'Open OSM profile' }).getAttribute('href'),
      'https://master.apis.dev.openstreetmap.org/user/Tester',
    );
    if (shots) await q.screenshot({ path: `${shots}/57-account.png` });
    await q.getByRole('button', { name: 'Log out' }).tap();
    await q.getByRole('button', { name: 'Log in' }).waitFor();
    await c.close();
  });
  await step('asks to zoom in where a view holds too much', async () => {
    const c = await b.newContext({ viewport: { width: 1200, height: 800 } }),
      q = await c.newPage(),
      site = new URL(url).origin;
    let full = true;
    await c.route(
      u => u.origin !== site,
      r =>
        /map\.json/.test(r.request().url())
          ? r.fulfill(
              full
                ? { status: 400, body: 'You requested too many nodes', headers: { 'access-control-allow-origin': '*' } }
                : { json: { elements: [] }, headers: { 'access-control-allow-origin': '*' } },
            )
          : r.abort(),
    );
    await q.addInitScript(() =>
      localStorage.setItem(
        'tre:settings',
        JSON.stringify({ server: 'sandbox', overpass: [], names: null, clientId: { live: '', sandbox: 'x' } }),
      ),
    );
    await q.goto(`${site}/#14.2/41.7/44.8`);
    const go = q.getByRole('button', { name: 'Show routes in this area' }),
      far = q.getByText('Zoom in to fetch routes');
    await go.click();
    await far.waitFor();
    assert.equal(await go.count(), 0);
    assert.ok(await q.getByText('too much data in this view').isVisible());
    await q.evaluate(() => mapView.map.panBy([60, 0], { duration: 0 }));
    await q.waitForTimeout(400);
    assert.ok(await far.isVisible());
    await q.evaluate(() => mapView.map.panBy([1500, 0], { duration: 0 }));
    await go.waitFor();
    await q.evaluate(() => mapView.map.panBy([-1500, 0], { duration: 0 }));
    await far.waitFor();
    full = false;
    await q.evaluate(() => mapView.map.zoomTo(14.8, { duration: 0 }));
    await go.click();
    await q.waitForFunction(() => mapView.app.fetching === 'have');
    await c.close();
  });
  await step('leads a route over a roundabout, and ends it on one or on a loop', async () => {
    const q = await b.newPage({ viewport: { width: 1440, height: 900 } });
    q.on('pageerror', e => errors.push(e.message));
    await q.goto(url);
    await q.waitForFunction(() => window.app?.listed.length > 5 && !app.busy);
    await q.evaluate(() => mapView.map.jumpTo({ center: [0.0186, 0.0012], zoom: 17 }));
    await q.waitForFunction(() => [...app.ds.all('way')].some(w => w.tags?.junction));
    await q.waitForTimeout(500);
    const names = l => q.evaluate(l => l.map(i => app.ds.way(i).tags.name ?? 'round'), l),
      mine = () => q.evaluate(() => app.route.members.filter(m => m.type === 'way').map(m => m.ref)),
      sound = () => q.evaluate(() => app.issuesOf(app.selected).every(i => i.code !== 'gaps'));
    /** Click a point of a way on the map, given by its position along it. */
    const click = async (name, k) => {
      const at = await q.evaluate(
        ([name, k]) => {
          const w = [...app.ds.all('way')].find(w => (w.tags?.name ?? w.tags?.junction) === name),
            n = w.nodes,
            i = Math.floor(k),
            a = app.ds.coord(n[i]),
            z = app.ds.coord(n[i + 1] ?? n[i]),
            x = mapView.map.project([a[0] + (z[0] - a[0]) * (k - i), a[1] + (z[1] - a[1]) * (k - i)]),
            d = document.querySelector('.map').getBoundingClientRect();
          return [d.x + x.x, d.y + x.y];
        },
        [name, k],
      );
      await q.mouse.click(...at);
      await q.waitForTimeout(900);
    };
    const first = await q.evaluate(() => {
      const w = [...app.ds.all('way')]
        .filter(w => w.tags?.name === 'Airport Road')
        .sort((a, b) => app.ds.coord(a.nodes[0])[0] - app.ds.coord(b.nodes[0])[0])[0];
      app.ds.change('New', tx => {
        window.made = tx.create({
          type: 'relation',
          tags: { type: 'route', route: 'bus', ref: '99', 'public_transport:version': '2' },
          members: [{ type: 'way', ref: w.id, role: '' }],
        });
      });
      app.open(window.made, false, true);
      return w.id;
    });
    await q.waitForTimeout(900);
    await click('roundabout', 2.5);
    const card = q.locator('.card');
    assert.match(
      await card.innerText(),
      /Quarry Lane\s+exit 1[^]*Airport Road\s+exit 2[^]*Hill Road\s+exit 3[^]*back the way it came[^]*Finishes on the roundabout/,
    );
    if (shots) await q.screenshot({ path: `${shots}/60-exits.png` });
    assert.deepEqual(await mine(), [first]);
    await q.keyboard.press('Escape');
    assert.equal(await card.count(), 0);
    assert.deepEqual(await mine(), [first]);
    await q.waitForTimeout(300); // The map draws the roads again.
    await click('roundabout', 2.5);
    await card.getByText('Airport Road').first().click();
    await q.getByRole('button', { name: 'Split and continue' }).click();
    await q.waitForTimeout(700);
    assert.deepEqual(await names(await mine()), ['Airport Road', 'round', 'Airport Road']);
    assert.ok(
      await q.evaluate(() => {
        const n = app.ds.way(app.route.members[1].ref).nodes;
        return n[0] !== n.at(-1);
      }),
    );
    if (shots) await q.screenshot({ path: `${shots}/60-part.png` });
    assert.ok(await sound());
    await q.keyboard.press('Control+z');
    await q.waitForTimeout(400);
    assert.deepEqual(await mine(), [first]);
    await click('roundabout', 2.5);
    await q.keyboard.press('5');
    await q.waitForTimeout(400);
    if (shots) await q.screenshot({ path: `${shots}/61-finish.png` });
    await click('roundabout', 3);
    await q.getByRole('button', { name: 'Split and continue' }).click();
    await q.waitForTimeout(700);
    assert.equal((await mine()).length, 2);
    assert.ok(await sound());
    assert.equal(
      await q.evaluate(() => {
        const w = app.ds.way(app.route.members.at(-1).ref);
        return w.nodes[0] === w.nodes.at(-1);
      }),
      false,
    );
    await q.keyboard.press('Control+z');
    await q.waitForTimeout(400);
    await q.evaluate(() => mapView.map.jumpTo({ center: [0.0212, 0.0012], zoom: 16.4 }));
    await q.waitForTimeout(700);
    await click('roundabout', 2.5);
    await q.keyboard.press('2');
    await q.getByRole('button', { name: 'Split and continue' }).click();
    await q.waitForTimeout(700);
    await q.evaluate(() => mapView.map.jumpTo({ center: [0.0212, 0.0012], zoom: 16.4 }));
    await q.waitForTimeout(700);
    await click('Village Green', 2.5);
    await click('Village Green', 2);
    assert.match(await card.innerText(), /Which way round/);
    if (shots) await q.screenshot({ path: `${shots}/62-loop.png` });
    await q.keyboard.press('1');
    await q.getByRole('button', { name: 'Split and continue' }).click();
    await q.waitForTimeout(700);
    assert.deepEqual(await names(await mine()), ['Airport Road', 'round', 'Airport Road', 'Village Green']);
    assert.ok(await sound());
    if (shots) await q.screenshot({ path: `${shots}/63-end.png` });
    // All of the roundabout is shown, with arrows only on the part that is driven.
    const next = (await mine())[2];
    for (let i = 0; i < 2; i++) {
      await q.keyboard.press('Control+z');
      await q.waitForTimeout(400);
    }
    assert.deepEqual(await mine(), [first]);
    await q.evaluate(next => {
      const ring = [...app.ds.all('way')].find(w => w.tags?.junction).id;
      app.ds.change('Whole', tx =>
        tx.members(window.made, ms => [...ms, ...[ring, next].map(ref => ({ type: 'way', ref, role: '' }))]),
      );
      app.emit();
      mapView.map.jumpTo({ center: [0.0186, 0.0012], zoom: 17 });
    }, next);
    await q.waitForTimeout(700);
    const line = () =>
      q.evaluate(async () =>
        (await mapView.map.getSource('flow').getData()).features.map(f => [
          !!f.properties.arrow,
          String(f.geometry.coordinates[0]) === String(f.geometry.coordinates.at(-1)),
        ]),
      );
    assert.deepEqual(await line(), [
      [false, true],
      [true, false],
    ]);
    if (shots) await q.screenshot({ path: `${shots}/64-whole.png` });
    // Split by hand, at two points.
    const places = await q.evaluate(() => {
      const w = [...app.ds.all('way')].find(w => w.tags?.junction),
        d = document.querySelector('.map').getBoundingClientRect();
      return w.nodes.slice(0, -1).map(n => {
        const x = mapView.map.project(app.ds.coord(n));
        return [d.x + x.x, d.y + x.y];
      });
    });
    await q.mouse.click(...places[2], { button: 'right' });
    await q.getByRole('menuitem', { name: 'Split', exact: true }).click();
    await q.waitForTimeout(900);
    await q.getByText('Click the two places where the loop should be split').waitFor();
    await q.mouse.click(...places[2]);
    await q.waitForTimeout(300);
    await q.getByText('Click the second place').waitFor();
    if (shots) await q.screenshot({ path: `${shots}/65-second.png` });
    await q.mouse.click(...places[7]);
    await q.getByRole('button', { name: 'Split and continue' }).waitFor();
    await q.waitForTimeout(700);
    if (shots) await q.screenshot({ path: `${shots}/66-split.png` });
    await q.getByRole('button', { name: 'Split and continue' }).click();
    await q.waitForTimeout(700);
    if (shots) await q.screenshot({ path: `${shots}/67-done.png` });
    assert.ok(await sound());
    assert.ok(await q.evaluate(() => [...app.ds.all('way')].filter(w => w.tags?.junction).length > 1));
    assert.deepEqual([...new Set(await names(await mine()))], ['Airport Road', 'round']);
    await q.close();
  });
  await step('ends a route on a roundabout while it is laid by keyboard', async () => {
    const q = await b.newPage({ viewport: { width: 1440, height: 900 } });
    q.on('pageerror', e => errors.push(e.message));
    await q.goto(url);
    await q.waitForFunction(() => window.app?.listed.length > 5 && !app.busy);
    await q.evaluate(() => mapView.map.jumpTo({ center: [0.0186, 0.0012], zoom: 17 }));
    await q.waitForFunction(() => [...app.ds.all('way')].some(w => w.tags?.junction));
    await q.waitForTimeout(500);
    const start = name =>
      q.evaluate(async name => {
        const w = [...app.ds.all('way')]
          .filter(w => w.tags?.name === name)
          .sort((a, b) => app.ds.coord(a.nodes[0])[0] - app.ds.coord(b.nodes[0])[0])[0];
        app.ds.change('New', tx => {
          window.made = tx.create({
            type: 'relation',
            tags: { type: 'route', route: 'bus', ref: '98', 'public_transport:version': '2' },
            members: [{ type: 'way', ref: w.id, role: '' }],
          });
        });
        await app.open(window.made, false, true);
        await app.continueRoute();
      }, name);
    const card = q.locator('.card'),
      rows = () => card.locator('.choices li').allInnerTexts(),
      node = n =>
        q.evaluate(n => {
          const x = mapView.map.project(app.ds.coord(n)),
            d = document.querySelector('.map').getBoundingClientRect();
          return [d.x + x.x, d.y + x.y];
        }, n),
      points = () => q.evaluate(() => app.splitPoints().map(p => p.node));
    const shown = () =>
      q.evaluate(async () =>
        (await mapView.map.getSource('drivekeys').getData()).features.map(f => {
          const x = mapView.map.project(f.geometry.coordinates);
          return [f.properties.key, x.x, x.y];
        }),
      );
    /** To the roundabout, where the road is open at both ends. */
    const reach = async () => {
      await q.waitForFunction(() => app.drive?.choices.length && !app.drive.busy);
      for (let i = 0; i < 3 && !(await q.evaluate(() => app.loops.ahead())); i++) {
        await q.keyboard.press('Space');
        await q.waitForTimeout(900);
      }
      await card.getByText('Finishes on the roundabout').waitFor();
      await q.waitForTimeout(900);
    };
    const ending = async (k, pic) => {
      const before = await q.evaluate(() => app.route.members.length),
        n = (await rows()).findIndex(t => t.includes('Finishes on the roundabout')),
        all = await rows();
      assert.equal(n, all.length - 1, all.join('|'));
      const every = await shown(),
        mid = every.find(x => x[0] === 'stay'),
        s = every.filter(x => x[0] !== '0');
      assert.ok(mid);
      for (const x of s)
        for (const y of s) if (x[0] < y[0]) assert.ok(Math.hypot(x[1] - y[1], x[2] - y[2]) > 28, JSON.stringify(s));
      assert.ok(s.length >= 3);
      if (shots) await q.screenshot({ path: `${shots}/${pic}-next.png` });
      const digit = (await card.locator('.choices li').last().innerText()).trim()[0];
      await q.keyboard.press(digit);
      await q.waitForTimeout(500);
      assert.match(await card.innerText(), /Where does the route finish/);
      await q.keyboard.press('Backspace');
      await q.waitForTimeout(400);
      assert.equal(await q.evaluate(() => app.tool), 'drive');
      assert.equal((await rows()).length, all.length);
      await q.evaluate(async () => {
        const f = (await mapView.map.getSource('drivekeys').getData()).features.find(f => f.properties.key === 'stay');
        mapView.map.jumpTo({ center: f.geometry.coordinates });
      });
      await q.waitForTimeout(700);
      {
        const [, x, y] = (await shown()).find(x => x[0] === 'stay'),
          d = await q.locator('.map').boundingBox();
        await q.mouse.click(d.x + x, d.y + y);
      }
      await q.waitForTimeout(700);
      const ps = await points();
      if (shots) await q.screenshot({ path: `${shots}/${pic}-point.png` });
      const to = await q.evaluate(
        k =>
          app.loops.current.arcs
            ? [...app.loops.current.arcs.keys()][k]
            : (w => w[(w.indexOf(app.loops.current.place.at) + k + 1) % w.length])(
                app.ds.way(app.loops.current.place.way).nodes.slice(0, -1),
              ),
        k,
      );
      await q.mouse.click(...(await node(to)));
      await q.getByRole('button', { name: 'Split and continue' }).click();
      await q.waitForTimeout(900);
      assert.equal(await q.evaluate(() => app.tool), 'none');
      assert.ok(await q.evaluate(() => app.issuesOf(app.selected).every(i => i.code !== 'gaps')));
      assert.ok((await q.evaluate(() => app.route.members.length)) > before);
      const w = await q.evaluate(() => app.ds.way(app.route.members.at(-1).ref).nodes);
      assert.ok(w[0] === to || w.at(-1) === to);
      assert.notEqual(w[0], w.at(-1));
      if (shots) await q.screenshot({ path: `${shots}/${pic}-end.png` });
      return ps.length;
    };
    await start('Airport Road');
    await reach();
    assert.equal(await ending(3, 64), 12);
    // Now it is drawn in several ways, and still one roundabout.
    await start('Airport Road');
    await reach();
    assert.ok(await q.evaluate(() => !app.loops.ahead().whole));
    assert.equal(await ending(4, 65), 11);
    await q.close();
  });
  await step('applies tags when a field is left', async () => {
    const q = await b.newPage({ viewport: { width: 1440, height: 900 } }); // What runs "at once" comes late here, as on a busy computer.
    await q.addInitScript(() => {
      const real = window.setTimeout;
      window.setTimeout = (f, ms, ...a) => real(f, ms || 120, ...a);
    });
    q.on('pageerror', e => errors.push(e.message));
    await q.goto(url);
    await q.waitForFunction(() => window.app?.listed.length > 5 && !app.busy);
    await q.evaluate(() =>
      app.open(
        app.listed.find(i => app.ds.relation(i).tags.ref === '7'),
        false,
        true,
      ),
    );
    await q.getByRole('tab', { name: 'Info' }).click();
    await q.waitForFunction(() => !app.busy);
    const tag = k => q.evaluate(k => app.route.tags[k], k),
      field = k => q.locator('#tag-' + k),
      has = (k, v) => q.waitForFunction(([k, v]) => app.route.tags[k] === v, [k, v]),
      on = () => q.evaluate(() => document.activeElement.id),
      steps = () => q.evaluate(() => app.ds.past.length),
      was = await tag('from'),
      n = await steps();
    assert.equal(await q.locator('.tagedit').getByRole('button', { name: 'Apply' }).count(), 0);
    await q.getByRole('button', { name: 'Add tag' }).click();
    await q.keyboard.type('interval');
    await field('from').click();
    await field('from').fill('Harbour gate');
    await q.waitForTimeout(200);
    assert.equal(await tag('from'), was);
    await q.keyboard.press('Tab');
    await has('from', 'Harbour gate');
    assert.equal(await on(), 'tag-to');
    assert.equal(await steps(), n + 1);
    // The tag that is not finished is still there, and gets its value now.
    const last = q.locator('.tagedit > div:not(.row,.main-tags)').last();
    assert.equal(await last.getByLabel('Key').inputValue(), 'interval');
    await last.getByLabel('Value of interval').fill('20');
    await q.keyboard.press('Enter');
    await has('interval', '20');
    assert.equal(await steps(), n + 2);
    await last.getByLabel('Key').fill('from');
    await q.keyboard.press('Tab');
    await q.getByText('“from” is there already').waitFor();
    assert.equal(await tag('interval'), '20');
    assert.equal(await tag('from'), 'Harbour gate');
    if (shots) await q.screenshot({ path: `${shots}/66-twice.png` });
    await q.keyboard.press('Control+s');
    assert.ok(await q.evaluate(() => app.editing));
    await last.getByLabel('Key').fill('headway');
    await q.keyboard.press('Tab');
    await has('headway', '20');
    assert.equal(await tag('interval'), undefined);
    await q.getByRole('button', { name: 'Undo' }).click();
    await has('interval', '20');
    await q.waitForFunction(() =>
      [...document.querySelectorAll('.tagedit [aria-label=Key]')]
        .map(e => e.value)
        .join()
        .includes('interval'),
    );
    await q.getByRole('button', { name: 'Undo' }).click();
    await q.getByRole('button', { name: 'Undo' }).click();
    await has('from', was);
    assert.equal(await field('from').inputValue(), was ?? '');
    // The warning about the missing ends goes, and the button moves, but not before the click on it.
    await field('from').fill('Alpha');
    await field('to').fill('Beta');
    {
      const g = await q.getByRole('button', { name: 'Generate' }).boundingBox();
      await q.mouse.move(g.x + 20, g.y + 5);
      await q.mouse.down();
      await q.waitForTimeout(250);
      await q.mouse.up();
    }
    await has('to', 'Beta');
    await q.waitForFunction(() => /Alpha.*Beta/.test(app.route.tags.name));
    const k = await steps();
    await field('via').fill('Middle');
    await q.getByRole('button', { name: 'Undo' }).click();
    await q.waitForTimeout(300);
    assert.equal(await tag('via'), undefined);
    assert.equal(await field('via').inputValue(), '');
    assert.equal(await steps(), k);
    await field('operator').fill('Left by Done');
    await q.keyboard.press('Control+s');
    await has('operator', 'Left by Done');
    assert.equal(await q.evaluate(() => app.editing), false);
    await q.keyboard.press('Control+e');
    await field('operator').fill('');
    const id = await q.evaluate(() => {
      const id = app.selected;
      app.open(app.listed.find(i => i !== id));
      return id;
    });
    await q.waitForFunction(id => !app.ds.relation(id).tags.operator, id);
    await q.close();
  });
  await step('hides editing until someone is logged in, and shows imagery', async () => {
    const c = await b.newContext({ viewport: { width: 1200, height: 800 } }),
      q = await c.newPage(),
      site = new URL(url).origin,
      tiles = [],
      cors = { 'access-control-allow-origin': '*' };
    const el = (type, id, x) => ({ type, id, version: 1, ...x }),
      pic = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOwcjEGAAFtALIipzvYAAAAAElFTkSuQmCC',
        'base64',
      );
    const town = [
      el('node', 1, { lat: 41.7, lon: 44.795 }),
      el('node', 2, { lat: 41.7, lon: 44.805 }),
      el('way', 3, { nodes: [1, 2], tags: { highway: 'primary', name: 'Main Street' } }),
      el('relation', 4, {
        members: [{ type: 'way', ref: 3, role: '' }],
        tags: { type: 'route', route: 'bus', ref: '5' },
      }),
      el('node', 5, { lat: 41.703, lon: 44.795 }),
      el('node', 6, { lat: 41.698, lon: 44.806 }),
      el('way', 7, { nodes: [5, 6], tags: { highway: 'primary' } }),
      el('relation', 8, {
        members: [{ type: 'way', ref: 7, role: '' }],
        tags: { type: 'route', route: 'bus', ref: '6' },
      }),
    ];
    await c.route(
      u => u.origin !== site,
      r => {
        const u = new URL(r.request().url());
        if (/World_Imagery/.test(u.pathname)) {
          tiles.push(u.pathname);
          return r.fulfill({ contentType: 'image/png', body: pic, headers: cors });
        }
        return u.pathname.endsWith('.json') && r.request().method() === 'GET' && !u.pathname.includes('user')
          ? r.fulfill({ json: { elements: town }, headers: cors })
          : r.abort();
      },
    );
    await q.addInitScript(() =>
      localStorage.setItem(
        'tre:settings',
        JSON.stringify({ server: 'sandbox', overpass: [], names: null, clientId: { live: '', sandbox: 'x' } }),
      ),
    );
    await q.goto(`${site}/#15/41.7/44.8`);
    await q.waitForFunction(() => window.mapView?.app.ds.relation(4));
    await q.evaluate(() => {
      window.app = mapView.app;
      app.listed = [4, 8];
      return app.open(4);
    });
    await q.locator('.panel').waitFor();
    const edits = [
      q.getByRole('button', { name: 'Edit', exact: true }),
      q.getByRole('button', { name: 'Create new route' }),
      q.getByRole('button', { name: /^Undo/ }),
      q.locator('.rows input'),
      q.getByRole('button', { name: /^Edit / }),
    ];
    for (const e of edits) assert.equal(await e.count(), 0);
    await q.keyboard.press('Control+e');
    assert.equal(await q.evaluate(() => app.editMode), false);
    await q.keyboard.press('o');
    assert.equal(await q.evaluate(() => app.dialog), null);
    // Nothing but opening the place in another editor, which needs no login here.
    await q.mouse.click(600, 250, { button: 'right' });
    await q.locator('.context').waitFor();
    assert.deepEqual(await q.getByRole('menuitem').allInnerTexts(), ['Open location']);
    await q.keyboard.press('Escape');
    assert.ok(await q.getByRole('button', { name: 'Log in' }).isVisible());
    const road = await q.evaluate(() => {
      const at = mapView.map.project([44.8003, 41.7]),
        d = document.querySelector('.map').getBoundingClientRect();
      return [d.x + at.x, d.y + at.y];
    });
    await q.mouse.click(...road, { button: 'right' });
    await q.locator('.context').waitFor();
    assert.deepEqual(await q.getByRole('menuitem').allInnerTexts(), [
      'Copy link',
      'Open on the practice server',
      'Open location',
    ]);
    await q.keyboard.press('Escape');
    assert.ok(await q.getByPlaceholder('Find place to preload routes').isDisabled());
    assert.ok(await q.getByRole('button', { name: 'Load', exact: true }).isDisabled());
    if (shots) await q.screenshot({ path: `${shots}/67-look-only.png` });
    await q.keyboard.press('i');
    await q.getByText('Imagery ©').waitFor();
    await q.waitForTimeout(600);
    assert.ok(tiles.length);
    assert.equal(await q.getByRole('button', { name: 'Background' }).getAttribute('aria-pressed'), 'true');
    if (shots) await q.screenshot({ path: `${shots}/68-imagery.png` });
    await q.evaluate(() => app.signedIn({ name: 'Tester' }));
    for (const e of edits.slice(0, 3)) await e.first().waitFor();
    await q.keyboard.press('Control+e');
    await q.waitForFunction(() => app.editing);
    await q.reload();
    await q.getByText('Imagery ©').waitFor();
    await q.keyboard.press('i');
    await q.getByText('Imagery ©').waitFor({ state: 'detached' });
    await q.getByRole('button', { name: 'About TREdi' }).click();
    assert.equal(await q.getByRole('link', { name: 'ekatyshev.com' }).getAttribute('href'), 'https://ekatyshev.com');
    assert.equal(
      await q.getByRole('link', { name: 'LinkedIn' }).getAttribute('href'),
      'https://www.linkedin.com/in/ekatyshev/',
    );
    if (shots) await q.screenshot({ path: `${shots}/69-about.png` });
    await c.close();
  });
  await step('lists the routes of chosen areas, with filters in one menu', async () => {
    const q = await b.newPage({ viewport: { width: 1440, height: 900 } });
    await q.goto(url);
    await q.waitForFunction(() => window.app?.routes().length > 3 && !app.busy);
    await q.evaluate(() => {
      const one = app.backend.findAreas.bind(app.backend);
      app.backend.findAreas = async (...a) => {
        const [x] = await one(...a);
        return a[0] === 'two'
          ? [x, { ...x, id: 2, name: 'Second area with a rather long name', detail: 'Another' }]
          : a[0] === 'none'
            ? []
            : [x];
      };
      const typed = app.backend.suggestAreas.bind(app.backend);
      app.backend.suggestAreas = async (...a) => (a[0] === 'Null' ? typed(...a) : []);
    });
    const field = q.getByPlaceholder('Find place to preload routes'),
      chips = q.locator('.chips li'),
      ask = async t => {
        await box.fill(t);
        await box.press('Enter');
      },
      box = q.getByRole('combobox', { name: 'Find place to preload routes' }),
      load = q.getByRole('button', { name: 'Load', exact: true }),
      inField = q.locator('.token'),
      found = q.locator('.options [role=option]');
    await ask('none');
    await q.getByText('No administrative area found').waitFor();
    await q.keyboard.press('Escape');
    await field.fill('Nu');
    await q.waitForTimeout(700);
    assert.equal(await found.count(), 0);
    // Places are offered while typing. A chosen one stays in the field, with its border on the map, until it is loaded.
    await field.fill('Null');
    await found.first().waitFor();
    if (shots) await q.screenshot({ path: `${shots}/69-area-search.png` });
    assert.ok(await load.isDisabled());
    await box.press('ArrowDown');
    await box.press('Enter');
    await inField.waitFor();
    assert.equal(await box.inputValue(), '');
    assert.equal(await q.evaluate(() => app.areas.length), 0);
    await box.press('Backspace');
    assert.equal(await inField.count(), 0);
    await ask('null');
    await inField.waitFor();
    await q.waitForTimeout(900);
    assert.ok((await q.evaluate(() => mapView.map.queryRenderedFeatures({ layers: ['wanted'] }).length)) > 0);
    if (shots) await q.screenshot({ path: `${shots}/69-area-chosen.png` });
    await load.click();
    await q.waitForFunction(() => app.areas[0]?.state === 'done' && !app.busy);
    assert.equal(await chips.count(), 1);
    assert.equal(await inField.count(), 0);
    assert.equal(await box.inputValue(), '');
    const size = Number(await chips.locator('.count').innerText());
    assert.equal(size, await q.locator('.rows .item').count());
    assert.ok(size > 2);
    await ask('two');
    await inField.waitFor();
    assert.match(await inField.innerText(), /^Second/);
    await load.click(); // the town itself is in the list already
    await q.waitForFunction(() => app.areas[1]?.state === 'done' && !app.busy);
    if (shots) await q.screenshot({ path: `${shots}/70-areas.png` });
    await q.keyboard.press('Escape');
    await q.getByRole('button', { name: 'Filters', exact: true }).click();
    const boxes = q.locator('.modes input');
    {
      const all = q.getByRole('checkbox', { name: 'All operators' }),
        vans = q.getByRole('checkbox', { name: /^Island Vans/ });
      await all.uncheck();
      assert.equal(await q.locator('.rows .item').count(), 0);
      await vans.check();
      assert.equal(await q.locator('.rows .item').count(), 1);
      assert.match(await q.locator('.rows').textContent(), /M8/);
      if (shots) await q.screenshot({ path: `${shots}/71-operators.png` });
      await q.getByRole('button', { name: 'Clear filters' }).click();
      assert.ok(await all.isChecked());
    }
    await boxes.nth(0).uncheck();
    await boxes.nth(1).uncheck();
    await q.waitForFunction(() => !document.querySelector('.rows .item'));
    if (shots) await q.screenshot({ path: `${shots}/71-filters.png` });
    assert.equal(await chips.count(), 2);
    await q.getByRole('button', { name: 'Clear filters' }).click();
    assert.equal(await q.locator('.rows .item').count(), size);
    assert.ok(await q.getByRole('button', { name: 'Clear filters' }).isDisabled());
    await q.keyboard.press('Escape');
    // What could not be loaded can be tried again, on its chip or for all at once in the message.
    {
      const again = q.locator('.chips .refresh'),
        fail = on =>
          q.evaluate(on => {
            const b = app.backend;
            window.real ??= b.routes;
            b.routes = on
              ? async () => {
                  throw new Error('Overpass is not available');
                }
              : window.real;
          }, on);
      await q.getByRole('button', { name: /^Remove Second/ }).click();
      await fail(true);
      await ask('two');
      await inField.waitFor();
      await load.click();
      await again.waitFor();
      if (shots) await q.screenshot({ path: `${shots}/72-failed.png` });
      await again.click();
      await q.waitForFunction(() => app.areas[1].state === 'failed' && !app.busy);
      assert.equal(await q.locator('.toasts .again').count(), 1);
      await fail(false);
      await q.getByRole('button', { name: 'Try again', exact: true }).click();
      await q.waitForFunction(() => app.areas[1].state === 'done' && !app.busy);
      assert.equal(await again.count(), 0);
      assert.equal(await q.locator('.toasts .again').count(), 0);
    }
    await q.getByRole('button', { name: 'Remove Null Island' }).click();
    assert.equal(await chips.count(), 1);
    await q.getByRole('button', { name: /^Remove Second/ }).click();
    assert.equal(await chips.count(), 0);
    await q.waitForFunction(() => app.routes().length > 3);
    await q.close();
  });
  await step('shows the routes by their numbers alone', async () => {
    const c = await b.newContext({ viewport: { width: 1200, height: 800 } }),
      q = await c.newPage();
    await q.goto(url);
    await q.waitForFunction(() => window.app?.routes().length > 3 && !app.busy);
    const n = await q.locator('.rows .item').count(),
      chips = q.locator('.chip');
    await q.getByRole('button', { name: 'Compact', exact: true }).click();
    assert.equal(await chips.count(), n);
    await chips.nth(1).click();
    await q.waitForFunction(() => app.selected !== null);
    assert.equal(await q.locator('.chip.on').count(), 1);
    await chips.nth(3).click({ modifiers: ['Shift'] });
    await chips.nth(4).click({ modifiers: ['Shift'] });
    assert.equal(await q.locator('.chip.ticked').count(), 2);
    await q.getByText('2 selected').waitFor();
    if (shots) await q.screenshot({ path: `${shots}/75-numbers.png` });
    await q.reload();
    await chips.first().waitFor();
    await q.getByRole('button', { name: 'List', exact: true }).click();
    assert.equal(await chips.count(), 0);
    await c.close();
  });
  // The real editor with a stand-in for the main server. Nothing here reaches OSM.
  await step('saves to the main map only after that was chosen and someone has logged in', async () => {
    const c = await b.newContext({
        viewport: { width: 1200, height: 800 },
        geolocation: { latitude: 41.72, longitude: 44.78, accuracy: 40 },
        permissions: ['geolocation'],
      }),
      q = await c.newPage(),
      site = new URL(url).origin,
      cors = {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': '*',
      },
      sent = [];
    const el = (type, id, x) => ({ type, id, version: 1, ...x }),
      town = [
        el('node', 1, { lat: 41.7, lon: 44.795 }),
        el('node', 2, { lat: 41.7, lon: 44.805 }),
        el('way', 3, { nodes: [1, 2], tags: { highway: 'primary', name: 'Main Street' } }),
        el('relation', 4, {
          members: [{ type: 'way', ref: 3, role: '' }],
          tags: { type: 'route', route: 'bus', ref: '5', name: 'Bus 5' },
        }),
      ];
    q.on('dialog', d => d.accept());
    await c.route(
      u => u.origin !== site,
      r => {
        const u = new URL(r.request().url()),
          m = r.request().method();
        if (m === 'OPTIONS') return r.fulfill({ status: 200, headers: cors });
        if (u.pathname.endsWith('/user/details.json'))
          return r.fulfill({ json: { user: { display_name: 'Tester' } }, headers: cors });
        if (m !== 'GET' && !u.pathname.includes('interpreter')) {
          sent.push({ url: u.href, body: r.request().postData() });
          return r.fulfill({
            headers: cors,
            body: u.pathname.endsWith('/create')
              ? '77'
              : u.pathname.endsWith('/upload')
                ? '<diffResult version="0.6"><relation old_id="4" new_id="4" new_version="2"/></diffResult>'
                : '',
          });
        }
        return u.pathname.endsWith('.json')
          ? r.fulfill({ json: { elements: town }, headers: cors })
          : u.pathname.includes('interpreter')
            ? r.fulfill({ json: { elements: [] }, headers: cors })
            : r.abort();
      },
    );
    await q.addInitScript(() => {
      if (!localStorage.getItem('tre:settings'))
        localStorage.setItem(
          'tre:settings',
          JSON.stringify({
            server: 'live',
            overpass: ['https://overpass.invalid/interpreter'],
            names: null,
            clientId: { live: 'id1', sandbox: '' },
          }),
        );
    });
    await q.goto(`${site}/?relation=4#15/41.7/44.8`);
    await q.waitForFunction(() => window.mapView?.app.selected === 4 && !mapView.app.busy);
    await q.evaluate(() => {
      window.app = mapView.app;
    });
    await q.getByRole('button', { name: 'Edit in another editor' }).click();
    assert.deepEqual(await q.locator('.more.editors a').allInnerTexts(), ['Edit in JOSM', 'Edit in iD']);
    if (shots) await q.screenshot({ path: `${shots}/76-editors.png` });
    await q.keyboard.press('Escape');
    await q.keyboard.press('Control+e');
    await q.evaluate(() => app.changeTags(4, { ...app.route.tags, operator: 'City Bus' }));
    const review = q.getByRole('button', { name: 'Review 1 change' }),
      save = q.getByRole('button', { name: 'Save to OpenStreetMap' });
    await review.click();
    await q.getByRole('button', { name: 'Download .osc' }).waitFor();
    assert.equal(await save.count(), 0);
    await q.keyboard.press('Escape');
    const server = async name => {
      await q.getByRole('button', { name: 'Settings' }).click();
      await q.locator('#server').click();
      assert.equal(await q.locator('.options [role=option]').count(), 3);
      await q.locator('.options [role=option]', { hasText: name }).click();
    };
    await server('OSM with saving');
    await q.getByText('Your changes go to the real map').waitFor();
    assert.equal(await q.locator('#cid').count(), 0);
    if (shots) await q.screenshot({ path: `${shots}/77-server.png` });
    await q.getByRole('button', { name: 'Save settings' }).click();
    // Without a login the changes wait, and nothing can be edited.
    await q.getByRole('button', { name: '1 unsaved change' }).waitFor();
    await q.getByRole('button', { name: 'Log in' }).waitFor();
    assert.equal(await q.evaluate(() => app.editMode), false);
    await q.getByRole('button', { name: 'Open in…' }).click();
    await q.getByRole('link', { name: 'Open in iD' }).waitFor();
    await q.keyboard.press('Escape');
    await q.evaluate(() => localStorage.setItem('https://www.openstreetmap.orgoauth2_access_token', 't1'));
    await q.reload();
    await q.waitForFunction(() => window.mapView?.app.user?.name === 'Tester');
    await q.evaluate(() => {
      window.app = mapView.app;
    });
    assert.equal(sent.length, 0);
    await review.click();
    if (shots) await q.screenshot({ path: `${shots}/78-save-live.png` });
    await save.click();
    await q.getByText('Saved as changeset 77').waitFor();
    assert.deepEqual(
      sent.map(x => x.url),
      ['create', '77/upload', '77/close'].map(x => `https://api.openstreetmap.org/api/0.6/changeset/${x}`),
    );
    assert.match(sent[0].body, /TREdi/);
    assert.match(sent[1].body, /<modify>.*id="4".*City Bus/s);
    await server('OSM read-only');
    await q.getByRole('button', { name: 'Save settings' }).click();
    assert.equal(await q.evaluate(() => app.canSave), false);
    assert.ok(await q.getByRole('button', { name: 'Create new route' }).isVisible());
    // Where the person is, on request.
    const here = q.getByRole('button', { name: 'Find my position' });
    await here.click();
    await q.waitForFunction(() => Math.abs(mapView.map.getCenter().lat - 41.72) < 1e-4 && !mapView.map.isMoving());
    await q.waitForTimeout(400);
    assert.ok((await q.evaluate(() => mapView.map.queryRenderedFeatures({ layers: ['me'] }).length)) > 0);
    if (shots) await q.screenshot({ path: `${shots}/79-position.png` });
    await c.clearPermissions();
    await here.click();
    await q.getByText('Your position could not be found').waitFor();
    await c.close();
  });
  // A browser with a stand-in for the OSM servers, for what the sample town does not have, such as keeping changes.
  const standIn = async c => {
    const site = new URL(url).origin,
      headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      el = (type, id, x) => ({ type, id, version: 1, ...x });
    const town = [
      el('node', 1, { lat: 41.7, lon: 44.795 }),
      el('node', 2, { lat: 41.7, lon: 44.805 }),
      el('way', 3, { nodes: [1, 2], tags: { highway: 'primary', name: 'Main Street' } }),
      el('relation', 4, {
        members: [{ type: 'way', ref: 3, role: '' }],
        tags: { type: 'route', route: 'bus', ref: '5', name: 'Bus 5' },
      }),
    ];
    await c.route(
      u => u.origin !== site,
      r => {
        const u = new URL(r.request().url());
        return u.pathname.endsWith('.json')
          ? r.fulfill({ json: { elements: town }, headers })
          : u.pathname.includes('interpreter')
            ? r.fulfill({ json: { elements: [] }, headers })
            : r.request().method() === 'OPTIONS'
              ? r.fulfill({ status: 200, headers })
              : r.abort();
      },
    );
    const page = async (ready = () => window.mapView?.app.selected === 4 && !mapView.app.busy) => {
      const q = await c.newPage();
      q.on('dialog', d => d.accept());
      q.on('pageerror', e => errors.push(String(e)));
      await q.goto(`${site}/?relation=4#15/41.7/44.8`);
      await q.waitForFunction(ready);
      await q.evaluate(() => {
        window.app = mapView.app;
      });
      return q;
    };
    return { c, page };
  };
  await step('edits in one tab at a time, and keeps the changes for the next one', async () => {
    const { c, page } = await standIn(await b.newContext({ viewport: { width: 1200, height: 800 } })),
      name = q => q.evaluate(() => [app.ds.relation(4).tags.operator, app.saving.changes, app.mayEdit].join());
    const call = (q, operator) => q.evaluate(o => app.changeTags(4, { operator: o }), operator);
    const one = await page();
    await one.waitForFunction(() => app.mayEdit);
    await one.evaluate(() => {
      // A draft of an earlier version is moved over.
      const was = {
        edits: [['r4', { ...app.ds.relation(4), tags: { type: 'route', route: 'bus', operator: 'Old' } }]],
        origins: [],
      };
      localStorage.setItem('tre:draft:live', JSON.stringify(was));
    });
    await one.reload();
    await one.waitForFunction(() => window.mapView?.app.saving.changes === 1 && mapView.app.mayEdit);
    await one.evaluate(() => {
      window.app = mapView.app;
    });
    assert.equal(await name(one), 'Old,1,true');
    assert.equal(await one.evaluate(() => localStorage.getItem('tre:draft:live')), null);
    // Nothing is being edited in the first tab, so the second one goes on by itself.
    await call(one, 'A');
    const two = await page();
    await two.waitForFunction(() => app.mayEdit);
    assert.equal(await name(two), 'A,1,true');
    await one.waitForFunction(() => !app.mayEdit);
    // While something is, it has to be asked for.
    await two.evaluate(() => app.open(4, false, true));
    await call(two, 'B');
    await one.bringToFront();
    await one.evaluate(() => window.dispatchEvent(new Event('focus')));
    await one.getByText('Editing in another tab').waitFor();
    await call(one, 'lost');
    assert.equal(await name(one), 'A,1,false');
    if (shots) await one.screenshot({ path: `${shots}/83-tabs.png` });
    // Pressed while this tab is just asking by itself, it counts all the same.
    await one.getByRole('button', { name: 'Continue here' }).evaluate(e => {
      void app.tabs.sync();
      e.click();
    });
    await one.waitForFunction(() => app.mayEdit);
    assert.equal(await name(one), 'B,1,true');
    await two.waitForFunction(() => !app.mayEdit && !app.editMode);
    // When the other tab is closed, the one that waits goes on.
    await call(one, 'C');
    await one.close({ runBeforeUnload: false });
    await two.waitForFunction(() => app.mayEdit);
    assert.equal(await name(two), 'C,1,true');
    await c.close();
  });
  await step('warns as long as changes cannot be kept', async () => {
    const { c, page } = await standIn(await b.newContext({ viewport: { width: 1200, height: 800 } })),
      q = await page(),
      note = q.getByText('Your latest changes are not kept in this browser');
    await q.waitForFunction(() => app.mayEdit);
    await q.evaluate(() => {
      const put = IDBObjectStore.prototype.put,
        set = Storage.prototype.setItem;
      window.roomy = () =>
        Object.assign(IDBObjectStore.prototype, { put }) && Object.assign(Storage.prototype, { setItem: set });
      IDBObjectStore.prototype.put = Storage.prototype.setItem = () => {
        throw new DOMException('full', 'QuotaExceededError');
      };
      return app.changeTags(4, { operator: 'A' });
    });
    await note.waitFor();
    if (shots) await q.screenshot({ path: `${shots}/84-unkept.png` });
    await q.evaluate(() => {
      roomy();
      return app.changeTags(4, { operator: 'B' });
    });
    await note.waitFor({ state: 'detached' });
    await q.reload();
    await q.waitForFunction(() => window.mapView?.app.ds.relation(4)?.tags.operator === 'B');
    await c.close();
  });
  await step('keeps a line without routes until it is deleted, and copies and opens links', async () => {
    const c = await b.newContext({
        viewport: { width: 1440, height: 900 },
        permissions: ['clipboard-read', 'clipboard-write'],
      }),
      q = await c.newPage();
    await q.goto(url);
    await q.waitForFunction(() => window.app?.routes().length > 3 && !app.busy);
    const rows = q.locator('.rows .item'),
      line = q.locator('.rows .line').first(),
      name = await line.locator('.t').innerText(),
      n = await rows.count();
    await line.hover();
    await line.getByRole('button', { name: /^Copy link/ }).click();
    await q.getByText('Link copied').waitFor();
    const link = await q.evaluate(() => navigator.clipboard.readText());
    assert.match(link, /\?demo&relation=\d+$/);
    await line.locator('button').first().click();
    await q.locator('.panel nav .item').nth(1).hover();
    if (shots) await q.screenshot({ path: `${shots}/72-copy-link.png` });
    const variants = await q.locator('.panel nav .item:not(.whole)').count();
    const id = await q.evaluate(() => app.line.id),
      left = () => q.evaluate(id => app.ds.relation(id).members.length, id);
    for (let i = 0; i < variants; i++) {
      await q.evaluate(id => app.open(app.ds.relation(id).members[0].ref, false, true), id);
      await q.getByRole('button', { name: 'More' }).click();
      await q.getByRole('button', { name: 'Delete this route' }).click();
      await q.waitForFunction(
        ([id, k]) =>
          !app.busy && app.ds.relation(id).members.length === k && app.onLine && app.line?.id === id && app.editMode,
        [id, variants - 1 - i],
      );
    }
    assert.equal(await left(), 0);
    await q.getByText('Line without routes').first().waitFor();
    assert.equal(await rows.count(), n);
    assert.equal(await q.locator('.rows .line.on .t').innerText(), name);
    if (shots) await q.screenshot({ path: `${shots}/73-empty-line.png` });
    await q.getByRole('button', { name: 'Create route variant' }).click();
    await q.waitForFunction(() => app.editing && app.selected < 0 && app.line?.members.length === 1);
    await q.getByRole('button', { name: 'Undo' }).click();
    await q.waitForFunction(id => app.ds.relation(id).members.length === 0 && !(app.selected < 0), id);
    await q.evaluate(id => app.open(id, false, true), id);
    await q.waitForFunction(() => app.onLine && app.editMode);
    await q.getByRole('button', { name: 'Delete the line' }).click();
    await q.waitForFunction(() => !app.busy && app.selected === null);
    assert.equal(await rows.count(), n - 1);
    await q.goto(link.replace('?', '?x&'));
    await q.waitForFunction(() => window.app?.onLine && !app.busy);
    assert.equal(await q.evaluate(() => String(app.line.id)), link.match(/\d+$/)[0]);
    assert.ok(!/relation/.test(q.url()));
    assert.equal(await q.evaluate(() => app.editMode), false);
    await q.goto(link.replace(/\d+$/, '999'));
    await q.getByText('There is no relation 999').waitFor();
    // A road and a stop of a route have links as well, for viewing too.
    await q.goto(url);
    await q.waitForFunction(() => window.app?.routes().length > 3 && !app.busy);
    await q.evaluate(() => app.open(app.listed.find(i => app.ds.relation(i).tags.ref === '2')));
    const copied = async row => {
      await row.hover();
      await row.getByRole('button', { name: /^Copy link/ }).click();
      return q.evaluate(() => navigator.clipboard.readText());
    };
    const stop = await copied(q.locator('.stops li').nth(1));
    assert.match(stop, /relation=\d+&(node|way|platform)=\d+$/);
    await q.getByRole('tab', { name: /^Ways/ }).click();
    const way = await copied(q.locator('.ways li').nth(1));
    assert.match(way, /relation=\d+&way=\d+$/);
    assert.equal(await q.evaluate(() => app.editMode), false);
    for (const l of [stop, way]) {
      await q.goto(l.replace('?', '?x&'));
      await q.waitForFunction(() => window.app?.selected > 0 && !app.busy && app.member !== null);
      assert.equal(
        await q.evaluate(() => {
          const m = app.ds.relation(app.selected).members[app.member];
          return m.ref;
        }),
        Number(l.match(/\d+$/)[0]),
      );
    }
    await q.goto(way.replace(/\d+$/, '999'));
    await q.waitForFunction(() => window.app?.toasts.length > 0);
    if (shots) await q.screenshot({ path: `${shots}/74-link-gone.png` });
    await c.close();
  });
  const town = async () => {
    const q = await b.newPage({ viewport: { width: 1440, height: 900 } });
    q.on('pageerror', e => errors.push(e.message));
    await q.goto(url);
    await q.waitForFunction(() => window.app?.listed.length > 5 && !app.busy && window.mapView?.ready);
    return q;
  };
  /** Ticks some of the ways of a route, by their place among its ways. */
  const tickWays = async (q, id, at) => {
    await q.evaluate(
      async ([id, at]) => {
        await app.open(id, true, true);
        const w = app.route.members.flatMap((m, i) => (m.type === 'way' ? [i] : []));
        app.set({ chosen: new Set(at.map(i => w[i])) });
      },
      [id, at],
    );
    await q.getByRole('tab', { name: /^Ways/ }).click();
  };
  await step('moves a stop on the map, and one of a road only along it', async () => {
    const q = await town();
    const at = id =>
      q.evaluate(id => {
        const n = app.ds.node(id),
          x = mapView.map.project([n.lon, n.lat]),
          r = document.querySelector('.map').getBoundingClientRect();
        return [x.x + r.x, x.y + r.y];
      }, id);
    const drag = async (id, by, press) => {
      await q.evaluate(id => {
        const n = app.ds.node(id);
        mapView.map.jumpTo({ center: [n.lon, n.lat], zoom: 17.5 });
        app.editStop('node', id);
      }, id);
      await q.waitForTimeout(600);
      if (press) await q.getByRole('button', { name: press }).click();
      await q.waitForTimeout(300);
      const [x, y] = await at(id);
      await q.mouse.move(x, y);
      await q.mouse.down();
      await q.mouse.move(x + by[0] / 2, y + by[1] / 2, { steps: 3 });
      await q.mouse.move(x + by[0], y + by[1], { steps: 3 });
      await q.mouse.up();
      await q.waitForTimeout(500);
      const s = await q.evaluate(() => app.stopEdit.id),
        z = await at(s);
      return { id: s, dx: z[0] - x, dy: z[1] - y };
    };
    const { free, road } = await q.evaluate(async () => {
      const free = app
          .stopNodes()
          .find(n => !app.ds.parents('way', n.id)?.length && n.tags.public_transport === 'platform'),
        w = [...app.ds.all('way')].find(w => w.tags?.highway && w.nodes.length > 4);
      await app.edit([], 'x', tx =>
        tx.tags('node', w.nodes[2], () => ({ highway: 'bus_stop', public_transport: 'platform', bus: 'yes' })),
      );
      return { free: free.id, road: w.nodes[2] };
    });
    const a = await drag(free, [80, -60]);
    assert.ok(a.id === free && Math.abs(a.dx - 80) < 3 && Math.abs(a.dy + 60) < 3, JSON.stringify(a));
    const w = await drag(road, [100, -50], 'Move along the way');
    // It follows the road, so it does not end where the pointer does.
    assert.ok(Math.hypot(w.dx, w.dy) > 20 && Math.hypot(w.dx - 100, w.dy + 50) > 5, JSON.stringify(w));
    await q.evaluate(() => app.undo());
    const d = await drag(road, [60, -50], 'Detach from the way');
    assert.ok(Math.abs(d.dx - 60) < 3 && Math.abs(d.dy + 50) < 3, JSON.stringify(d));
    assert.equal(await q.evaluate(id => app.ds.parents('way', id).length, road), 0);
    if (shots) await q.screenshot({ path: `${shots}/85-moved.png` });
    await q.close();
  });
  await step('keeps a platform and its stop position together', async () => {
    const q = await town();
    await q.getByRole('button', { name: 'Settings' }).click();
    await q.getByRole('tab', { name: 'Routes' }).click();
    await q.getByLabel('Add the stop position to the route').check();
    await q.getByLabel('Create a stop position on the road').check();
    await q.getByRole('button', { name: 'Save settings' }).click();
    const n = await q.evaluate(async () => {
      const id = app.listed.find(i => app.ds.relation(i).tags.ref === '2');
      await app.open(id, true, true);
      // Take a stop out, and add it again as by a click on the map.
      const stop = app.route.members.filter(m => m.type === 'node')[2],
        n = app.route.members.length;
      await app.edit([id], 'x', tx => tx.members(id, l => l.filter(m => m.ref !== stop.ref)));
      await app.addStop('node', stop.ref);
      return n;
    });
    await q.waitForFunction(n => app.route.members.length === n + 1, n);
    const pair = q.locator('.stops > li', { hasText: 'Stop position' });
    assert.equal(await pair.count(), 1);
    assert.equal(await pair.locator('.num').first().textContent(), '3');
    await pair.locator('.text').first().click();
    await q.keyboard.press('Alt+ArrowUp');
    await q.waitForTimeout(300);
    assert.equal(await pair.locator('.num').first().textContent(), '2');
    if (shots) await q.screenshot({ path: `${shots}/86-pair.png` });
    await q.keyboard.press('Delete');
    await q.waitForFunction(n => app.route.members.length === n - 1, n);
    await q.close();
  });
  await step('replaces a part of a route in all routes that have it', async () => {
    const q = await town();
    await tickWays(q, 100, [1, 2]);
    await q.getByRole('button', { name: 'Find in all routes and replace' }).click();
    await q.getByRole('button', { name: 'Draw new path' }).click();
    for (const k of ['1', '3', '2', '3', 'Enter']) {
      await q.waitForFunction(() => !app.busy && (app.drive?.choices.length > 0 || app.rerouting.join()));
      await q.keyboard.press(k);
      await q.waitForTimeout(700);
      const yes = q.getByRole('button', { name: 'Split and continue' });
      if (await yes.count()) await yes.click();
      await q.waitForTimeout(300);
    }
    const go = q.getByRole('button', { name: /^Replace in \d+ routes?$/ });
    await go.waitFor();
    assert.ok(await q.getByRole('heading', { name: 'Opposite direction' }).isVisible());
    if (shots) await q.screenshot({ path: `${shots}/87-replace.png` });
    const ways = () =>
      q.evaluate(() =>
        JSON.stringify(
          app.listed.map(i =>
            app.ds
              .relation(i)
              .members.filter(m => m.type === 'way')
              .map(m => m.ref),
          ),
        ),
      );
    const n = +(await go.textContent()).match(/\d+/)[0];
    assert.ok(n > 1);
    await go.click();
    await q.getByText(/^Replaced in \d/).waitFor();
    // All of it is one step.
    await q.evaluate(() => app.undo());
    assert.equal(await q.evaluate(() => app.ds.edits.size), 0);
    // The same gap in two routes, filled in one of them.
    await q.evaluate(async () => {
      for (const id of [106, 100]) await app.edit([id], 'x', tx => tx.members(id, l => l.filter(m => m.ref !== 1017)));
      await app.open(106, true, true);
    });
    await q.getByRole('button', { name: 'Also in 1 other route' }).click();
    await q.getByRole('button', { name: 'Draw new path' }).waitFor();
    await q.getByLabel('Find and replace').getByRole('button', { name: 'Cancel', exact: true }).click();
    const before = await ways();
    await q.evaluate(() => app.fillGap(app.issuesOf(106).find(i => i.code === 'gaps').members[1]));
    await q.waitForTimeout(600);
    if (await q.evaluate(() => !!app.suggestions.offer)) await q.getByRole('button', { name: 'Dismiss' }).click();
    await q.getByRole('button', { name: 'Show routes' }).click();
    await go.click();
    await q.getByText('Replaced in 1 other route').waitFor();
    assert.notEqual(await ways(), before);
    assert.ok(await q.evaluate(() => app.ds.relation(100).members.some(m => m.ref === 1017)));
    await q.close();
  });
  await step('shows what is in a route twice, and takes back what was done since Edit', async () => {
    const q = await b.newPage({ viewport: { width: 1440, height: 900 } });
    q.on('pageerror', e => errors.push(e.message));
    await q.goto(url);
    await q.waitForFunction(() => window.app?.listed.length > 5 && !app.busy);
    const state = () => q.evaluate(() => [app.ds.edits.size, app.editMode]),
      drawn = () => q.evaluate(async () => (await mapView.map.getSource('picked').getData()).features.length),
      onMap = at =>
        q.evaluate(at => {
          const x = mapView.map.project(at),
            d = document.querySelector('.map').getBoundingClientRect();
          return [d.x + x.x, d.y + x.y];
        }, at);
    // The route goes there and back.
    await q.evaluate(async () => {
      await app.open(100, true, true);
      await app.change([100], 'x', tx =>
        tx.members(100, ms => {
          const s = ms.filter(m => m.type === 'node'),
            w = ms.filter(m => m.type === 'way');
          return [...s, ...w, ...w.slice().reverse()];
        }),
      );
      app.setEditing(false);
    });
    await q.waitForTimeout(900);
    await q.getByRole('tab', { name: /^Ways/ }).click();
    const rows = q.locator('.panel .ways li:not(.gap)'),
      badge = q.getByRole('button', { name: /^1 of 2/ }).first();
    assert.equal(await drawn(), 0);
    await rows.nth(1).hover();
    await q.waitForTimeout(200);
    assert.ok((await drawn()) > 0);
    await q.mouse.move(700, 30);
    await q.waitForTimeout(200);
    assert.equal(await drawn(), 0);
    await badge.click();
    // It goes on to where the route comes back along the same way.
    assert.deepEqual(
      await q.evaluate(() => {
        const ms = app.route.members;
        return [ms[app.member].ref, app.member];
      }),
      await q.evaluate(() => {
        const ms = app.route.members,
          at = ms.findIndex(m => m.type === 'way');
        return [ms[at].ref, ms.findLastIndex(m => m.ref === ms[at].ref)];
      }),
    );
    if (shots) await q.screenshot({ path: `${shots}/80-twice.png` });
    // Ways in a muddle are put in order by the stops.
    await q.evaluate(async () => {
      app.setEditing(true);
      await app.undo();
      await app.change([100], 'x', tx =>
        tx.members(100, ms => {
          const s = ms.filter(m => m.type === 'node'),
            w = ms.filter(m => m.type === 'way');
          return [...s, ...w.filter((_, i) => i % 2), ...w.filter((_, i) => !(i % 2))];
        }),
      );
    });
    await q.waitForTimeout(600);
    const gaps = () => q.evaluate(() => app.issuesOf(100).some(i => i.code === 'gaps'));
    assert.ok(await gaps());
    await q.evaluate(() => app.sortPlan() && app.planSort());
    await q.getByRole('dialog').getByRole('button', { name: 'Use this order' }).click();
    await q.waitForTimeout(400);
    assert.equal(await gaps(), false);
    // What was done before stays, and only what came after Edit is dropped.
    await q.getByRole('button', { name: 'Done', exact: true }).click();
    await q.waitForTimeout(300);
    const before = await state();
    await q.getByRole('button', { name: 'Edit', exact: true }).click();
    const cancel = q.locator('.panel').getByRole('button', { name: 'Cancel', exact: true });
    await cancel.click();
    await q.waitForTimeout(200);
    assert.equal(await q.getByRole('dialog').count(), 0);
    assert.deepEqual(await state(), before);
    await q.getByRole('button', { name: 'Edit', exact: true }).click();
    // A road is split where it has no point.
    const mid = await q.evaluate(() => {
      const w = app.ds.way(app.route.members.filter(m => m.type === 'way')[1].ref),
        [x, y] = w.nodes.map(n => app.ds.coord(n));
      app.startSplit(w.id);
      return [x[0] + (y[0] - x[0]) * 0.4, x[1] + (y[1] - x[1]) * 0.4];
    });
    await q.waitForTimeout(1200);
    const here = await onMap(mid);
    await q.mouse.move(here[0], here[1] + 4);
    await q.waitForTimeout(300);
    if (shots) await q.screenshot({ path: `${shots}/81-split-anywhere.png` });
    await q.mouse.click(here[0], here[1] + 4);
    await q.getByRole('button', { name: 'Split and continue' }).click();
    await q.waitForTimeout(500);
    assert.ok((await state())[0] > before[0]);
    await cancel.click();
    if (shots) await q.screenshot({ path: `${shots}/82-cancel.png` });
    await q.getByRole('button', { name: 'Keep editing' }).click();
    assert.equal((await state())[1], true);
    await cancel.click();
    await q.getByRole('button', { name: 'Discard changes' }).click();
    await q.waitForTimeout(400);
    assert.deepEqual(await state(), before);
    await q.close();
  });
  await step('offers the backgrounds of this place, and goes back where one ends', async () => {
    const c = await b.newContext({ viewport: { width: 1200, height: 800 } }),
      q = await c.newPage(),
      site = new URL(url).origin,
      cors = { 'access-control-allow-origin': '*' },
      asked = [];
    const pic = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOwcjEGAAFtALIipzvYAAAAAElFTkSuQmCC',
        'base64',
      ),
      layer = (id, name, x = {}, w = 44.7) => ({
        geometry:
          w === null
            ? null
            : {
                type: 'Polygon',
                coordinates: [
                  [
                    [w, 41.6],
                    [w + 0.2, 41.6],
                    [w + 0.2, 41.8],
                    [w, 41.8],
                    [w, 41.6],
                  ],
                ],
              },
        properties: {
          id,
          name,
          type: 'tms',
          category: 'photo',
          url: `https://${id}.test/{zoom}/{x}/{y}.png`,
          attribution: { text: `<b>${name}</b>` },
          ...x,
        },
      });
    const index = {
      features: [
        layer('shut', 'Shut photos', { end_date: '2026' }),
        layer('good', 'Local photos', { end_date: '2022', best: true }),
        layer('far', 'Far photos', {}, 10),
        layer('old', 'Old photos', { category: 'historicphoto' }),
        layer('wide', 'World map', { category: 'osmbasedmap' }, null),
      ],
    };
    await c.route(
      u => u.origin !== site,
      r => {
        const u = new URL(r.request().url());
        asked.push(u.host);
        return u.host === 'osmlab.github.io'
          ? r.fulfill({ json: index, headers: cors })
          : u.host === 'shut.test'
            ? r.abort()
            : /test$|arcgis|tile\./.test(u.host)
              ? r.fulfill({ contentType: 'image/png', body: pic, headers: cors })
              : r.abort();
      },
    );
    await q.goto(`${site}/#15/41.7/44.8`);
    await q.waitForFunction(() => window.mapView?.app.view().zoom > 14);
    await q.evaluate(() => {
      window.app = mapView.app;
    });
    await q.waitForTimeout(500);
    assert.ok(!asked.includes('osmlab.github.io'));
    const button = q.getByRole('button', { name: 'Background', exact: true }),
      rows = q.locator('.layers > button > span');
    await button.click();
    await q.getByText('Local photos').waitFor();
    assert.deepEqual(await rows.allInnerTexts(), [
      'OpenStreetMap',
      'Esri World Imagery',
      'Local photos',
      'Shut photos',
      'More',
    ]);
    await q.getByRole('button', { name: 'More' }).click();
    assert.equal(await rows.count(), 7);
    if (shots) await q.screenshot({ path: `${shots}/74-layers.png` });
    await q.getByRole('button', { name: /^Shut photos/ }).click();
    await q.getByText('Shut photos cannot be shown').waitFor();
    assert.equal(await q.evaluate(() => app.layer), null);
    await q.getByRole('button', { name: /^Local photos/ }).click();
    await q.waitForFunction(() => app.layer?.id === 'good');
    await q.locator('.maplibregl-ctrl-attrib', { hasText: '<b>Local photos</b>' }).waitFor();
    await q.keyboard.press('Escape');
    assert.equal(await q.locator('.layers').count(), 0);
    await q.keyboard.press('i');
    await q.waitForFunction(() => !app.layer);
    await q.keyboard.press('i');
    await q.waitForFunction(() => app.layer?.id === 'good');
    await q.reload();
    await q.waitForFunction(() => window.mapView?.app.layer?.id === 'good');
    await q.locator('.maplibregl-ctrl-attrib', { hasText: 'Local photos' }).waitFor();
    await q.evaluate(() => mapView.map.jumpTo({ center: [45.5, 41.7] }));
    await q.getByText('Local photos does not cover this place').waitFor();
    assert.equal(await q.evaluate(() => mapView.app.layer), null);
    await c.close();
  });
  assert.deepEqual(errors, []);
} catch (e) {
  await shot('fail');
  // What the page looked like, for a run whose pictures cannot be seen.
  console.error(
    'state:',
    await p
      .evaluate(at => {
        const m = window.mapView?.map,
          a = window.app,
          d = document.querySelector('.map').getBoundingClientRect(),
          x = at && m.project(at);
        return JSON.stringify({
          tool: a.tool,
          dialog: a.dialog?.kind,
          busy: a.busy,
          member: a.member,
          members: a.route?.members.length,
          picked: !!a.picked,
          editing: a.editing,
          stopEdit: a.stopEdit,
          toasts: a.toasts.map(t => t.text),
          zoom: m.getZoom(),
          map: [d.width, d.height],
          last: x && [
            x.x,
            x.y,
            document.elementFromPoint(d.x + x.x, d.y + x.y)?.outerHTML.slice(0, 90),
            [
              ...new Set(
                m
                  .queryRenderedFeatures([
                    [x.x - 6, x.y - 6],
                    [x.x + 6, x.y + 6],
                  ])
                  .map(f => f.layer.id + ' ' + JSON.stringify(f.properties).slice(0, 60)),
              ),
            ],
          ],
        });
      }, clicked)
      .catch(e => e.message),
  );
  console.error(e.message, (e.stack ?? '').match(/e2e\.mjs:\d+:\d+/g), errors);
  process.exitCode = 1;
}
await b.close();
