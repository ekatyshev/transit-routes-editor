// Takes the pictures of docs/manual on the sample town: npm run build && npm run preview & npm run manual:images
// ONLY=name takes just that one. Look at each picture afterwards: it shows the editor as it is, also when that is wrong.
import { chromium } from 'playwright-core';

const url = process.env.URL ?? 'http://127.0.0.1:4173/?demo',
  ONLY = process.env.ONLY,
  DIR = new URL('../docs/manual/images/', import.meta.url).pathname;
const b = await chromium.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

/** Each picture starts from a fresh town. `f` may return a selector, or a list of them, to cut the picture to. */
async function picture(name, f) {
  if (ONLY && ONLY !== name) return;
  const c = await b.newContext({ viewport: { width: 1280, height: 760 }, deviceScaleFactor: 1.5 }),
    q = await c.newPage();
  try {
    await q.goto(url);
    await q.waitForFunction(() => window.app?.listed.length > 5 && !app.busy);
    await q.waitForTimeout(800);
    const h = {
      q,
      button: (name, exact = true) => q.getByRole('button', { name, exact }),
      calm: async () => {
        await q.waitForTimeout(500);
        await q.waitForFunction(
          () =>
            !app.busy &&
            !app.waiting &&
            !app.reading &&
            app.settling === null &&
            app.filling === null &&
            !mapView.map.isMoving() &&
            mapView.map.loaded(),
        );
        await q.waitForTimeout(400);
      },
      open: async (ref, edit = false) => {
        await q.evaluate(
          ([ref, edit]) =>
            app.open(
              app.listed.find(i => app.ds.relation(i).tags.ref === ref),
              true,
              edit,
            ),
          [ref, edit],
        );
        await h.calm();
      },
      jump: async (center, zoom) => {
        await q.evaluate(([center, zoom]) => mapView.map.jumpTo({ center, zoom }), [center, zoom]);
        await h.calm();
      },
      /** A point of the map on the page. */
      spot: at =>
        q.evaluate(at => {
          const x = mapView.map.project(at),
            d = document.querySelector('.map').getBoundingClientRect();
          return [d.x + x.x, d.y + x.y];
        }, at),
      /** A place on the first road of that name, `k` points along it. */
      road: (name, k) =>
        q.evaluate(
          ([name, k]) => {
            const w = [...app.ds.all('way')].find(w => (w.tags?.name ?? w.tags?.junction) === name),
              i = Math.floor(k),
              a = app.ds.coord(w.nodes[i]),
              z = app.ds.coord(w.nodes[i + 1]);
            return [a[0] + (z[0] - a[0]) * (k - i), a[1] + (z[1] - a[1]) * (k - i)];
          },
          [name, k],
        ),
      /** Move the map out from under the card at its right. */
      aside: async (x, y = 0, zoom) => {
        if (zoom) await q.evaluate(z => mapView.map.jumpTo({ zoom: z }), zoom);
        await q.evaluate(d => mapView.map.panBy(d, { duration: 0 }), [x, y]);
        await h.calm();
      },
      tab: name => q.getByRole('tab', { name }).click(),
    };
    const cut = await f(h);
    await h.calm();
    await q.evaluate(() => {
      app.toasts = [];
      app.emit();
    });
    await q.waitForTimeout(200);
    let clip;
    if (cut) {
      const r = await q.evaluate(
          l =>
            l
              .flatMap(s => [...document.querySelectorAll(s)])
              .map(e => e.getBoundingClientRect())
              .map(r => [r.left, r.top, r.right, r.bottom]),
          [cut].flat(),
        ),
        m = 8;
      if (!r.length) throw new Error(`nothing fits ${cut}`);
      const x = Math.max(0, Math.min(...r.map(a => a[0])) - m),
        y = Math.max(0, Math.min(...r.map(a => a[1])) - m);
      clip = {
        x,
        y,
        width: Math.min(1280, Math.max(...r.map(a => a[2])) + m) - x,
        height: Math.min(760, Math.max(...r.map(a => a[3])) + m) - y,
      };
    }
    await q.screenshot({ path: `${DIR}${name}.png`, clip });
    console.log('ok', name);
  } catch (e) {
    console.error('failed', name, e.message);
    process.exitCode = 1;
  }
  await c.close();
}

/** Press a key, and agree to a split if that is asked. */
const press = async (h, key) => {
  await h.q.keyboard.press(key);
  await h.q.waitForTimeout(900);
  const ok = h.button('Split and continue');
  if (await ok.isVisible()) await ok.click();
  await h.calm();
};

await picture('window', async h => {
  await h.open('2');
});
await picture('filters', async h => {
  await h.button('Filters').click();
  return ['.filter', '.modes'];
});
await picture('road-clicked', async h => {
  const at = await h.road('High Street', 1.5);
  await h.jump(at, 15.5);
  await h.q.mouse.click(...(await h.spot(at)));
  await h.q.waitForFunction(() => app.picked && !app.picked.checking);
});
await picture('context-menu', async h => {
  await h.open('1');
  const at = await h.road('High Street', 1.5);
  await h.jump(at, 16.5);
  await h.q.mouse.click(...(await h.spot(at)), { button: 'right' });
  await h.q.locator('.context').waitFor();
  const r = await h.q.locator('.context').boundingBox();
  await h.q.evaluate(r => {
    const e = document.createElement('div');
    e.className = 'cut';
    e.style.cssText = `position:fixed;pointer-events:none;left:${r.x - 180}px;top:${r.y - 110}px;width:${r.width + 330}px;height:${r.height + 190}px`;
    document.body.append(e);
  }, r);
  return '.cut';
});
await picture('route-panel', async h => {
  await h.open('2');
  return '.panel';
});
await picture('replace', async h => {
  await h.q.evaluate(async () => {
    await app.open(100, true, true);
    const w = app.route.members.flatMap((m, i) => (m.type === 'way' ? [i] : []));
    app.set({ chosen: new Set([w[1], w[2]]) });
  });
  await h.tab(/^Ways/);
  await h.button('Find in all routes and replace').click();
  await h.button('Draw new path').click();
  for (const k of ['1', '3', '2', '3', 'Enter']) {
    await h.calm();
    await press(h, k);
  }
  await h.button(/^Replace in/, false).waitFor();
});
await picture('problems', async h => {
  await h.open('4', true);
  return ['.panel > header', '.panel .issues'];
});
await picture('editing-stops', async h => {
  await h.open('5', true);
  await h.q.locator('.stops .text').nth(2).click();
});
await picture('ways-tab', async h => {
  await h.open('3', true);
  await h.tab(/^Ways/);
  return '.panel';
});
const draw = async (h, name, k) => {
  const at = await h.road(name, k);
  await h.jump(at, 16);
  await h.q.mouse.click(...(await h.spot(at)), { button: 'right' });
  await h.q.getByRole('menuitem', { name: 'New route from here' }).click();
  await h.q.waitForFunction(() => app.drive?.choices.length > 0 && !app.busy);
  await h.calm();
};
await picture('drawing', async h => {
  await draw(h, 'High Street', 1.5);
  await press(h, '1');
  await press(h, 'Space');
  await h.aside(150, 0, 15.3);
});
await picture('directions', async h => {
  await h.open('1', true);
  await h.q.evaluate(() => {
    const id = app.selected,
      other = app.ds.parents('relation', id)[0].members.find(m => m.ref !== id).ref,
      of = (i, t) => app.ds.relation(i).members.filter(m => m.type === t);
    return app.edit([id], 'x', tx =>
      tx.members(id, () => [...of(id, 'node'), ...of(other, 'node'), ...of(id, 'way'), ...of(other, 'way')]),
    );
  });
  await h.button('More').click();
  await h.q.getByRole('button', { name: 'Split into two directions' }).click();
  await h.q.locator('.halves').waitFor();
  return 'dialog';
});
await picture('opposite', async h => {
  await h.open('10', true);
  await h.button('More').click();
  await h.q.getByRole('button', { name: 'Create the opposite direction' }).click();
  await h.button(/^Create with/, false).waitFor();
  return 'dialog';
});
await picture('rerouting', async h => {
  await h.open('1');
  await h.q.evaluate(() => app.setEditing(true));
  await h.tab(/^Ways/);
  await h.q.locator('.ways .text').nth(1).click();
  await h.button('Reroute from here').click();
  await h.q.waitForFunction(() => app.drive?.reroute && app.drive.choices.length > 0);
  await h.calm();
  const go = async (x, y) =>
    press(
      h,
      await h.q.evaluate(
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
      ),
    );
  await go(0, -1);
  await go(1, 0);
  await go(1, 0);
  for (let i = 0; i < 4 && !(await h.q.evaluate(() => !!app.rerouting.join())); i++) await go(0, 1);
  await h.aside(70, 0, 14.9);
});
const detour = async h => {
  await h.open('2', true);
  await h.q.evaluate(() => app.addStop('node', app.stopNodes().find(n => n.tags.name === 'High / Market').id));
  await h.button('Use this path').click();
  await h.button('Split and continue').waitFor();
  await h.calm();
};
await picture('split', detour);
await picture('suggestions', async h => {
  await detour(h);
  await h.button('Split and continue').click();
  await h.q.getByRole('heading', { name: 'Suggested stops' }).waitFor();
  await h.calm();
  await h.aside(60, 0, 15.5);
});
await picture('roundabout', async h => {
  await h.jump([0.0186, 0.0012], 17);
  await h.q.evaluate(() => {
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
    return app.open(made, false, true);
  });
  await h.calm();
  await h.q.mouse.click(...(await h.spot(await h.road('roundabout', 2.5))));
  await h.q.getByText('Finishes on the roundabout').waitFor();
});
const line = async h => {
  await h.open('2', true);
  await h.q.evaluate(async () => {
    await app.changeTags(app.selected, { operator: 'Island Buses', colour: '#2b6cb0' });
    await app.showLine();
  });
  await h.calm();
};
await picture('line', async h => {
  await h.open('2');
  await h.q.evaluate(() => app.showLine());
  return '.panel';
});
await picture('sync', async h => {
  await line(h);
  await h.button('Sync…').click();
  return 'dialog';
});
await picture('many-routes', async h => {
  await h.q.locator('.head input').check();
  await h.button('Edit selected').click();
  await h.q.getByLabel('New value').fill('Town Transit Ltd');
  return 'dialog';
});
await picture('review', async h => {
  await h.open('5', true);
  await h.q.evaluate(() => app.changeTags(app.selected, { operator: 'Town Transit Ltd', interval: '15' }));
  await h.q.evaluate(() => app.remove([2]));
  await h.q.evaluate(() => app.suggestions.dismiss());
  await h.button(/^Review/, false).click();
  return 'dialog';
});
await picture('settings-names', async h => {
  await h.button('Settings').click();
  await h.tab('Routes');
  return 'dialog';
});
await b.close();
