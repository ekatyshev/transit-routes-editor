#!/usr/bin/env python3
"""Copy Tbilisi's streets, stops and public transport routes from OpenStreetMap to the mapping sandbox.

Based on osm_to_sandbox by Ilya Zverev (ISC license), whose sign-in it uses:

    pip install osm-to-sandbox
    python tbilisi_to_sandbox.py

Differences: it takes the whole city in one go, keeps routes that leave the city a little, waits when the sandbox's
hourly limit is reached, and continues where it stopped when started again. It empties the area first, after asking.
It writes to the sandbox only. NEVER change SANDBOX.
"""
import argparse
import collections
import gzip
import json
import os
import re
import shutil
import subprocess
import sys
import time
from xml.sax.saxutils import quoteattr

import requests
from lxml import etree

SANDBOX = 'https://master.apis.dev.openstreetmap.org/api/0.6/'
OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter']
HEADERS = {'User-Agent': 'tbilisi_to_sandbox/1.0'}
BBOX = (44.5962016, 41.6177901, 45.0172908, 41.8438777)  # west, south, east, north of relation 1996871
AREA = 'area(id:3601996871)->.a;'
PART = 5000
STATE = os.path.join(os.path.expanduser('~'), '.tbilisi_to_sandbox')
LONG = {'n': 'node', 'w': 'way', 'r': 'relation'}

MODES = 'bus|trolleybus|minibus|share_taxi|subway|light_rail|tram|train|funicular|aerialway'
DRIVE = re.compile(r'^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|busway|road|construction)(_link)?$')
RAIL = {'rail', 'subway', 'light_rail', 'tram', 'funicular'}
ROUTES = f'{AREA}rel(area.a)[type=route][route~"^({MODES})$"]->.r;'
QUERIES = [
    ('routes', ROUTES + 'rel(br.r)[type~"^(route_master|network)$"]->.m;(.r;.m;rel(r.r););out;'),
    ('stops', AREA + '(rel(area.a)[public_transport];rel(area.a)[type=restriction];nwr(area.a)[public_transport];'
                     'node(area.a)[highway=bus_stop];node(area.a)[railway~"^(station|halt|tram_stop|subway_entrance)$"];);out;'),
    ('streets', AREA + 'way(area.a)[highway];out qt;'),
    ('points of streets', AREA + 'way(area.a)[highway]->.w;node(w.w);out qt;'),
    ('railways', AREA + '(way(area.a)[railway~"^(rail|subway|light_rail|tram|funicular)$"];way(area.a)[aerialway];'
                        'way(area.a)[public_transport];)->.w;(.w;node(w.w););out qt;'),
    ('roads and stops of routes', ROUTES + 'rel(r.r)->.p;(way(r.r);way(r.p);node(r.r);node(r.p);)->.x;(.x;node(w.x););out qt;'),
    ('stop areas and turn restrictions', AREA + '(rel(area.a)[public_transport];rel(area.a)[type=restriction];)->.r;'
                                                '(way(r.r);node(r.r);)->.x;(.x;node(w.x););out qt;'),
]


def say(text):
    print(time.strftime('%H:%M  ') + text, flush=True)


def num(n):
    return f'{n:,}'


# ---------------------------------------------------------------- reading

def overpass(name, query):
    for attempt in range(40):
        url = OVERPASS[attempt % len(OVERPASS)]
        problem = ''
        try:
            r = requests.post(url, data={'data': f'[out:json][timeout:170];{query}'}, headers=HEADERS, timeout=200)
            if r.status_code == 200:
                j = r.json()
                if j.get('remark') is None:
                    return j['elements']
                problem = j['remark'][:100]
            else:
                problem = f'answered {r.status_code}'
        except (requests.RequestException, ValueError) as e:
            problem = type(e).__name__
        say(f'  {url.split("/")[2]}: {problem}, trying again')
        time.sleep(min(60, 5 * (attempt // 2 + 1)))
    sys.exit('Overpass is not available. Please start the script again later.')


def download():
    nodes, ways, rels, groups = {}, {}, {}, {}
    for i, (name, query) in enumerate(QUERIES):
        say(f'Downloading {name} ({i + 1} of {len(QUERIES)})')
        els = overpass(name, query)
        if not els:
            sys.exit(f'Overpass returned no {name}. Please try again later.')
        groups[name] = {(e['type'], e['id']) for e in els}
        for e in els:
            d = {'node': nodes, 'way': ways, 'relation': rels}[e['type']]
            if e['id'] not in d or 'tags' in e:
                d[e['id']] = e
    return nodes, ways, rels, groups


def tags(e):
    return e.get('tags') or {}


def make_stages(nodes, ways, rels, groups):
    """Sort everything into stages. Each stage depends only on itself and on earlier ones."""
    have = {'node': nodes, 'way': ways, 'relation': rels}
    ways = {i: w for i, w in ways.items() if len(w['nodes']) > 1 and all(n in nodes for n in w['nodes'])}
    have['way'] = ways
    city = {i for t, i in groups['streets'] | groups['railways'] if t == 'way' and i in ways}

    def is_a(r, *kinds):
        return tags(r).get('type') in kinds

    def present(r):
        return [m['ref'] in have[m['type']] and not (m['type'] == 'relation' and m['ref'] in drop) for m in r['members']]

    drop = set()
    for i, r in rels.items():
        if is_a(r, 'route'):
            # Intercity routes would need roads all over Georgia.
            ws = [m['ref'] for m in r['members'] if m['type'] == 'way']
            if ws and sum(w in city for w in ws) < len(ws) / 2:
                drop.add(i)
    far = len(drop)
    for i, r in rels.items():
        if i not in drop:
            ok = present(r)
            if not any(ok) or (is_a(r, 'restriction', 'multipolygon') and not all(ok)):
                drop.add(i)

    def closure(start):
        todo, r, w, n = list(start), set(), set(), set()
        while todo:
            i = todo.pop()
            if i in r or i in drop or i not in rels:
                continue
            r.add(i)
            for m, ok in zip(rels[i]['members'], present(rels[i])):
                if ok:
                    {'relation': todo.append, 'way': w.add, 'node': n.add}[m['type']](m['ref'])
        return r, w, n

    routes = closure(i for i, r in rels.items() if is_a(r, 'route'))
    masters = {i for i, r in rels.items() if is_a(r, 'route_master') and i not in drop}
    areas = closure(i for i, r in rels.items() if is_a(r, 'public_transport', 'site'))
    turns = closure(i for i, r in rels.items() if is_a(r, 'restriction'))
    in_city = {i for g in ('stops', 'points of streets', 'railways') for t, i in groups[g] if t == 'node'}
    stops = {i for i in in_city if 'public_transport' in tags(nodes[i]) or tags(nodes[i]).get('highway') == 'bus_stop'
             or tags(nodes[i]).get('railway') in ('station', 'halt', 'tram_stop', 'subway_entrance')}
    platforms = {i for t, i in groups['stops'] if t == 'way' and i in ways}
    main = {i for i in city if DRIVE.match(tags(ways[i]).get('highway', '')) or tags(ways[i]).get('railway') in RAIL or 'aerialway' in tags(ways[i])}
    sets = [
        ('Routes, their streets and stops', routes[0] | masters | areas[0], routes[1] | areas[1] | platforms, routes[2] | areas[2] | stops),
        ('Other streets, railways and turn restrictions', turns[0], main | turns[1], turns[2]),
        ('Service roads, footways and paths', set(), city, set()),
    ]
    ids, stages = {}, []

    def new(kind, i):
        ids[kind, i] = -len(ids) - 1
        return ids[kind, i]

    for name, r, w, n in sets:
        items = []
        n = n | {x for i in w for x in ways[i]['nodes']}
        # Neighbours together, so that changesets stay compact.
        for i in sorted((i for i in n if ('node', i) not in ids), key=lambda i: (round(nodes[i]['lat'] * 25), round(nodes[i]['lon'] * 25), i)):
            items.append(['n', new('node', i), nodes[i]['lat'], nodes[i]['lon'], tags(nodes[i])])
        for i in sorted(i for i in w if ('way', i) not in ids):
            items.append(['w', new('way', i), [ids['node', x] for x in ways[i]['nodes']], tags(ways[i])])
        order, seen = [], set()

        def visit(i):
            if i not in seen and ('relation', i) not in ids:
                seen.add(i)
                for m in rels[i]['members']:
                    if m['type'] == 'relation' and m['ref'] in r:
                        visit(m['ref'])
                order.append(i)
        for i in sorted(r):
            visit(i)
        for i in order:
            new('relation', i)
        for i in order:
            items.append(['r', ids['relation', i], [[m['type'][0], ids[m['type'], m['ref']], m['role']] for m in rels[i]['members'] if (m['type'], m['ref']) in ids], tags(rels[i])])
        stages.append((name, items))
    say(f'{num(sum(is_a(rels[i], "route") for i in routes[0]))} routes prepared; {far} that run mostly outside the city are left out')
    return stages


# ---------------------------------------------------------------- what is in the sandbox now

def list_area(get, bbox=BBOX):
    """What lies entirely in the area. Returns what to delete first, and bare points that can go last."""
    els = {}

    def load(b, depth=0):
        r = get('map.json?bbox=' + ','.join(f'{v:.7f}' for v in b))
        if r.status_code == 400 and depth < 8:
            x, y = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
            for q in ((b[0], b[1], x, y), (x, b[1], b[2], y), (b[0], y, x, b[3]), (x, y, b[2], b[3])):
                load(q, depth + 1)
            return
        for e in json.loads(expect(r, 'Listing the area'))['elements']:
            els[e['type'][0], e['id']] = e
    load(bbox)
    gone = {k for k, e in els.items() if k[0] == 'n' and bbox[0] <= e['lon'] <= bbox[2] and bbox[1] <= e['lat'] <= bbox[3]}
    gone |= {k for k, e in els.items() if k[0] == 'w' and all(('n', n) in gone for n in e['nodes'])}
    rels = {k: [(m['type'][0], m['ref']) for m in e.get('members', [])] for k, e in els.items() if k[0] == 'r'}
    gone |= set(rels)
    while True:
        keep = {k for k in rels if k in gone and not all(m in gone for m in rels[k])}
        if not keep:
            break
        gone -= keep
    # Relations that contain others go before them.
    order, seen = [], set()

    def visit(k):
        if k in seen:
            return
        seen.add(k)
        for m in rels[k]:
            if m in rels:
                visit(m)
        if k in gone:
            order.append(k)
    for k in rels:
        visit(k)
    points = [k for k in gone if k[0] == 'n']
    first = order[::-1] + [k for k in gone if k[0] == 'w'] + [k for k in points if tags(els[k])]
    users = collections.Counter(els[k].get('user', '?') for k in gone)
    return first, [k for k in points if not tags(els[k])], users


# ---------------------------------------------------------------- uploading

class Stopped(Exception):
    pass


def expect(r, what):
    if r.status_code != 200:
        raise Stopped(f'{what}: the sandbox answered {r.status_code} {r.text[:300]}')
    r.encoding = 'utf-8'
    return r.text


def item_xml(it, real, cs):
    kind = LONG[it[0]]
    if it[0] == 'n':
        body, extra = '', f' lat="{it[2]:.7f}" lon="{it[3]:.7f}"'
    elif it[0] == 'w':
        body, extra = ''.join(f'<nd ref="{real.get(n, n)}"/>' for n in it[2]), ''
    else:
        body, extra = ''.join(f'<member type="{LONG[t]}" ref="{real.get(i, i)}" role={quoteattr(role)}/>' for t, i, role in it[2]), ''
    body += ''.join(f'<tag k={quoteattr(k)} v={quoteattr(v)}/>' for k, v in it[-1].items())
    return f'<{kind} id="{it[1]}" changeset="{cs}"{extra}>{body}</{kind}>'


def ids_from_change(text, items):
    """Ids of an upload whose answer was lost. Ids are given out in the order of the items."""
    root = etree.fromstring(text.encode())
    out = []
    for kind in ('node', 'way', 'relation'):
        out += sorted((int(e.get('id')), e.get('lat'), e.get('lon')) for e in root.iter(kind))
    ok = len(out) == len(items) and all(
        it[0] != 'n' or (abs(float(o[1]) - it[2]) < 2e-7 and abs(float(o[2]) - it[3]) < 2e-7) for o, it in zip(out, items))
    if not ok:
        raise Stopped('An interrupted upload could not be matched. Start again with --restart')
    return [o[0] for o in out]


class State:
    """Progress on disk, so that the script can be stopped and started again."""
    def __init__(self, folder):
        self.folder = folder
        self.plan, self.done, self.pending = (os.path.join(folder, f) for f in ('plan.json.gz', 'done.jsonl', 'pending.json'))

    def write(self, path, data):
        with open(path + '.tmp', 'wb') as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(path + '.tmp', path)

    def save_plan(self, parts):
        os.makedirs(self.folder, exist_ok=True)
        self.write(self.plan, gzip.compress(json.dumps(parts).encode(), 1))

    def load_plan(self):
        if os.path.exists(self.plan):
            with gzip.open(self.plan) as f:
                return json.load(f)

    def load_done(self):
        if not os.path.exists(self.done):
            return []
        with open(self.done, encoding='utf-8') as f:
            text = f.read()
        whole = text[:text.rfind('\n') + 1]
        if whole != text:  # cut short by a crash; that part is still pending and gets checked
            self.write(self.done, whole.encode())
        return [json.loads(line) for line in whole.splitlines()]

    def add_done(self, ids):
        with open(self.done, 'a', encoding='utf-8') as f:
            f.write(json.dumps(ids) + '\n')
            f.flush()
            os.fsync(f.fileno())
        self.set_pending(None)

    def set_pending(self, p):
        if p is None:
            if os.path.exists(self.pending):
                os.remove(self.pending)
        else:
            self.write(self.pending, json.dumps(p).encode())

    def get_pending(self):
        if os.path.exists(self.pending):
            with open(self.pending) as f:
                return json.load(f)


class Uploader:
    def __init__(self, auth, state, parts):
        self.auth, self.state, self.parts = auth, state, parts
        self.real = {}
        self.total = sum(len(p['items']) for p in parts)

    def send(self, method, path, body=None):
        """None when there was no answer."""
        try:
            return self.auth.request(method, path, data=body, headers={'Content-Type': 'application/xml', **HEADERS}, timeout=300)
        except requests.RequestException as e:
            say(f'  No connection to the sandbox ({type(e).__name__})')
            return None

    def patient(self, method, path, body=None):
        """Only for requests that can be repeated safely."""
        n = 0
        while True:
            r = self.send(method, path, body)
            if r is not None and r.status_code < 500 and r.status_code != 429:
                return r
            pause = min(300, 15 * 2 ** n)
            say(f'  Trying again in {pause} seconds' + ('' if r is None else f' (the sandbox answered {r.status_code})'))
            time.sleep(pause)
            n += 1

    def settle(self, p):
        """Find out whether an unanswered upload arrived. Returns its ids, or None."""
        self.patient('PUT', f'changeset/{p["changeset"]}/close')  # from here on a late upload is refused
        cs = etree.fromstring(expect(self.patient('GET', f'changeset/{p["changeset"]}'), 'Checking an interrupted upload').encode()).find('changeset')
        if cs.get('open') == 'true':
            raise Stopped('A changeset could not be closed. Start the script again in a few minutes')
        if int(cs.get('changes_count')) == 0:
            return None
        part = self.parts[p['part']]
        if part['remove']:
            return []
        return ids_from_change(expect(self.patient('GET', f'changeset/{p["changeset"]}/download'), 'Checking an interrupted upload'), part['items'])

    def learn(self, i, ids):
        for it, new in zip(self.parts[i]['items'], ids):
            self.real[it[1]] = new

    def finish(self, i, ids):
        self.state.add_done(ids)
        self.learn(i, ids)
        done = sum(len(p['items']) for p in self.parts[:i + 1])
        say(f'{done * 100 // self.total:3d}%  {num(done)} of {num(self.total)}  {self.parts[i]["name"]}')

    def existing(self, refs, cs):
        out = []
        for t in 'rwn':
            ids = [i for k, i in refs if k == t]
            for a in range(0, len(ids), 500):
                chunk = ids[a:a + 500]
                r = self.patient('GET', f'{LONG[t]}s.json?{LONG[t]}s=' + ','.join(map(str, chunk)))
                now = {e['id']: e['version'] for e in json.loads(expect(r, 'Reading what is to be deleted'))['elements'] if e.get('visible') is not False}
                out += [f'<{LONG[t]} id="{i}" version="{now[i]}" changeset="{cs}"/>' for i in chunk if i in now]
        return out

    def run(self):
        done = self.state.load_done()
        for i, ids in enumerate(done):
            self.learn(i, ids)
        i, p = len(done), self.state.get_pending()
        if p and p['part'] >= i:
            say('Checking the part that was interrupted')
            ids = self.settle(p)
            if ids is not None:
                self.finish(i, ids)
                i += 1
        self.state.set_pending(None)
        while i < len(self.parts):
            part = self.parts[i]
            what = 'Clearing Tbilisi before copying' if part['remove'] else 'Copy of Tbilisi transport data for testing'
            cs = expect(self.patient('PUT', 'changeset/create', (
                f'<osm><changeset><tag k="comment" v="{what} ({i + 1}/{len(self.parts)})"/><tag k="created_by" v="tbilisi_to_sandbox"/>'
                '<tag k="source" v="openstreetmap.org"/></changeset></osm>').encode()), 'Opening a changeset').strip()
            pending = {'part': i, 'changeset': int(cs)}
            if part['remove']:
                els = self.existing(part['items'], cs)
                if not els:
                    self.send('PUT', f'changeset/{cs}/close')
                    self.finish(i, [])
                    i += 1
                    continue
                change = f'<delete if-unused="true">{"".join(els)}</delete>'
            else:
                change = f'<create>{"".join(item_xml(it, self.real, cs) for it in part["items"])}</create>'
            body = f'<osmChange version="0.6" generator="tbilisi_to_sandbox">{change}</osmChange>'.encode()
            self.state.set_pending(pending)
            started = time.time()
            while time.time() - started < 50 * 60:  # a changeset closes by itself after an hour
                r = self.send('POST', f'changeset/{cs}/upload', body)
                if r is not None and r.status_code == 429:
                    say('  The sandbox\'s hourly limit is reached. Trying again in 5 minutes, just leave this running')
                    time.sleep(300)
                    continue
                if r is not None and r.status_code == 200:
                    try:
                        rows = {int(e.get('old_id')): e.get('new_id') for e in etree.fromstring(r.content)}
                        ids = [] if part['remove'] else [int(rows[it[1]]) for it in part['items']]
                    except (etree.XMLSyntaxError, KeyError, TypeError):
                        ids = None
                    if ids is not None:
                        self.finish(i, ids)
                        i += 1
                        self.send('PUT', f'changeset/{cs}/close')
                        break
                elif r is not None and r.status_code < 500:
                    self.send('PUT', f'changeset/{cs}/close')
                    self.state.set_pending(None)
                    expect(r, 'Uploading')
                say('  No clear answer, checking whether that part arrived')
                time.sleep(20)
                ids = self.settle(pending)
                if ids is None:
                    self.state.set_pending(None)
                else:
                    self.finish(i, ids)
                    i += 1
                break


def split(name, items, remove):
    return [{'name': name, 'remove': remove, 'items': items[i:i + PART]} for i in range(0, len(items), PART)]


def sign_in():
    from oauthcli import OpenStreetMapDevAuth
    from osm_to_sandbox.osm_to_sandbox import AuthPromptAction as App

    def ask(**kw):
        return OpenStreetMapDevAuth(App.CLIENT_ID, App.CLIENT_SECRET, scopes=['read_prefs', 'write_api']).auth_server(**kw)
    auth = ask()
    r = auth.get('user/details.json', timeout=60)
    if r.status_code in (401, 403):
        auth = ask(force=True)
        r = auth.get('user/details.json', timeout=60)
    say('Signed in to the sandbox as ' + json.loads(expect(r, 'Signing in'))['user']['display_name'])
    return auth


def main():
    args = argparse.ArgumentParser(description='Copies Tbilisi transport data from OpenStreetMap to the mapping sandbox.')
    args.add_argument('--restart', action='store_true', help='forget earlier progress, download again and start from the beginning')
    args = args.parse_args()
    if sys.platform == 'darwin' and shutil.which('caffeinate'):
        subprocess.Popen(['caffeinate', '-i', '-w', str(os.getpid())])  # no sleep while this runs
    auth, state = sign_in(), State(STATE)
    if args.restart and os.path.isdir(STATE):
        for f in (state.plan, state.done, state.pending):
            if os.path.exists(f):
                os.remove(f)
    parts = state.load_plan()
    if parts:
        say('Continuing where it stopped. Use --restart to begin again.')
    else:
        stages = make_stages(*download())
        say('Listing what is in the sandbox now')
        first, last, users = list_area(lambda path: requests.get(SANDBOX + path, headers=HEADERS, timeout=120))
        if first or last:
            print(f'\nThe sandbox has {num(len(first) + len(last))} objects in Tbilisi, last edited by '
                  + ', '.join(f'{u} ({num(n)})' for u, n in users.most_common()) + '.\nThey will be deleted, including other people\'s.')
        print(f'Then {num(sum(len(s[1]) for s in stages))} objects will be uploaded. The real map is not touched.\n')
        if input('Type yes to start: ').strip().lower() != 'yes':
            sys.exit('Nothing was changed.')
        parts = split('Emptying the area', first, True)
        for name, items in stages:
            parts += split(name, items, False)
        # Bare points disturb nobody, so the hourly limit goes to the routes first.
        parts += split('Removing leftover points', last, True)
        state.save_plan(parts)
    Uploader(auth, state, parts).run()
    say('Done. All of it is in the sandbox.')


if __name__ == '__main__':
    try:
        main()
    except Stopped as e:
        sys.exit(str(e))
    except KeyboardInterrupt:
        sys.exit('\nStopped. Start the script again to continue.')
