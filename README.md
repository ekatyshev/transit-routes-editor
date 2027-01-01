# TREdi

TREdi (Transit Route Editor) is a web editor for public transport route relations in OpenStreetMap: browse what exists in the map view or in an
administrative unit, repair it, change many routes at once, and create new ones. It is a static site with no server of its own.

Open it: **https://ekatyshev.github.io/tredi/**, or try the [sample town](https://ekatyshev.github.io/tredi/?demo), where nothing leaves the browser.

How to use it is in the [user manual](docs/manual/README.md).

It is an early version. Routes that do not follow PTv2 open too: problems are shown and do not stop you from working. Changes to the real map can be
downloaded and uploaded with JOSM; saving from the editor works too, on the practice server and, with "OSM with saving" chosen, on the real map.

## Try it safely

The practice server is a separate copy of OpenStreetMap for testing. Nothing saved there reaches the real map.

1. Create an account on the [practice server](https://master.apis.dev.openstreetmap.org/user/new). Your usual OSM account does not work there.
2. In the editor open Settings, choose "Practice server" and save. Then sign in.
3. Go to Tbilisi, where routes have been copied for testing, and open one.
4. Press Edit, change something, then Done, then review and save.

## How to help

- **Look at a route you know.** Is a problem missing from its list, or is something marked that is fine? [Report it](https://github.com/ekatyshev/tredi/issues/new?template=problem.yml) with the address from your browser, which holds the place on the map.
- **Try what is less tested:** trams, trains, round trips, and routes with both directions in one relation.
- **Tell how routes are named in your country**, so that its wording can join the [name templates](#names-of-routes).
- **Change the code.** Run `npm run format` and `npm test` before a pull request. For anything large, open an issue first.

## How it is made

The code is written with AI (Claude), directed by [Evgeny](https://github.com/ekatyshev). Automated tests run before every publication: the logic, with
splitting roads and keeping other relations whole among it, and the whole app in a browser on the sample town. The editor never changes OSM by itself; a person reviews and saves every change.

## Run it

```sh
npm install
npm run dev        # http://127.0.0.1:5173, use 127.0.0.1 and not localhost, or sign-in will not work
```

Add `?demo` to the address to use an invented sample town; nothing leaves the browser then.

```sh
npm test                               # logic
npm run lint                           # layout of the code and common mistakes; npm run format puts right what it can
npm run build && npm run preview &     # then, in the same place:
npm run e2e                            # the whole app in Chrome, on the sample town
ONLY="laid by keyboard" npm run e2e     # one step of it, by a part of its name
```

## Clicking on the map

From zoom 13 routes are fetched by themselves a moment after the map stops (15 on the practice server, which returns everything in the view). Where a view holds too much for one answer, the editor asks to zoom in until it is seen from closer up or left. Further out, up to zoom 10 (12), "Show routes in this area" fetches them, and further out nothing is fetched for the view. 

The search field at the top offers cities, districts and regions while typing (from [Photon](https://photon.komoot.io), from three letters on), and a chosen one stays in the field, with its border dashed on the map. "Load" loads the routes of all that are in the field. `Enter` without a choice looks the name up with Nominatim, which knows more languages. Both work from OpenStreetMap data of the real map, so the field is switched off on the practice server. Several areas can be loaded; each has a chip with the number of its routes. While there are any, the list holds only their routes, until "Show routes in this area" adds those of the view. The filter menu hides an area without forgetting its routes, and the cross on its chip removes it. The open route and edited routes always stay.

A click on a road first asks OSM for every route that uses it. They are listed on the left, also when there is only one, and a route opens when it is chosen there.

Zoomed in to a few streets, stops and roads can be clicked without choosing a tool. A click shows the routes that use it on the
left. A route that is open on the right stays there until you choose another or close it, and is only shown until you press Edit. While editing, a click adds a stop or road, or only selects it
when it is already there. `Shift` + click removes it, at any zoom. `Alt` + click adds a road a second time, for routes that pass it twice.

A right click, or a long press on a touch screen, opens a menu: a new route from that road or stop, splitting the road, a link to it, or
a new stop at an empty place.

The top row of a line's variants opens its `route_master`. Its tags can be read and edited there, and moving between the line and its variants keeps view or edit mode.

When tags that describe the whole line (type, ref, colour, operator, network and their forms such as `operator:wikidata`) differ between the `route_master` and its variants, the panel says so, and "Sync…" lets you choose the value for each. A tag that is only on the `route_master`, or only on all the variants, is not pointed out, because the wiki advises against repeating tags. "Sync tags with variants" on the line lists those too.

A moment after a route is selected all its members are downloaded. `Ctrl + E` (on a Mac also `Cmd + E`) starts editing it, and `Ctrl + S` (`Cmd + S`) is the same as Done: it ends editing and keeps the changes for review. Nothing is sent to OSM by it. Tags typed but not applied yet are applied first.

A new stop is put on the map at once and asks for its name afterwards. Point at a stop to see its name.

Chevrons along the line of the open route show its direction.

The button with the layers offers other backgrounds: Esri World Imagery, and those of the [Editor Layer Index](https://github.com/osmlab/editor-layer-index) that cover the middle of the map, current photos and maps first. `I` switches between the map and the last other background. The index (about 7 MB) is read when the menu is first opened. Layers that need a key, an insecure connection or another projection are left out, and the server of a layer is tried before it is shown, because some do not let other websites use their pictures. Outside its area a layer gives way to the last worldwide background. If one was on while something was changed, the changeset names it.

## Links

"Copy link" on a route or line gives an address that opens it for viewing: `?relation=123`, with `server=practice` for the practice server. `&way=`, `&node=` or `&platform=` (a stop relation) with a number points at a road or stop, with or without a relation. `?server=practice` alone opens the editor on that server.

## Lines without routes

When the last route of a line is deleted, its `route_master` stays, marked "Line without routes", and can get a new route or be deleted. It has no place on the map, so the browser remembers the lines emptied in it and shows them in the list until then.

Tags have no button to apply them: a field counts when it is left or Enter is pressed. A key that is there twice is marked, and counts once it is put right.

Where changes can be saved, editing takes a login. Without one the editor only shows what is there; changes made before stay in the browser and can be worked on after the next login. With "OSM read-only" there is no login, so there everyone can edit and download the change file.

## Hotkeys

`?` lists all hotkeys, and so does "Help" in the header, which also has the [user manual](docs/manual/README.md). A tooltip shows the key of its button. Letters go by their place on the keyboard, so they work with any layout.
Deleting a route, discarding all changes and converting to PTv2 have none on purpose.

A button gets a key with `data-key`, see `src/ui/keys.ts`; add it to the list there too.

## From PTv1 to PTv2

"Convert to PTv2" shows while editing a route that does not follow PTv2 yet. A relation that holds both directions becomes two
routes under a route_master: the original keeps its history as one direction, the other is new. Stops go to the side of the
road they stand on and come first, in travel order; ways follow without `forward` and `backward`. A relation that already is one
direction, or a round trip, stays one relation and is only put in order. Whatever fits neither direction is left out and
named in a message. Based on the [Public transport](https://wiki.openstreetmap.org/wiki/Public_transport) and
[route=bus](https://wiki.openstreetmap.org/wiki/Tag:route%3Dbus) pages of the OSM wiki.

"Split into two directions" in the More menu does it for any route with a path, PTv2 or not, and shows both directions first (`src/model/directions.ts`).
A route listed in the order it runs, there and back, is parted at a stop the user chooses, the farthest one at first. No road is split for that: when the
stop is partway along a road, both directions use the road. Any other route is worked out from its roads, as the conversion does.

## Roundabouts and other loops

A closed way has no ends that would tell where a route comes on to it and leaves it. When one is clicked at the end of the route, the editor asks:

- **Roundabout** (`junction=roundabout` or `circular`): all exits at once, in the order they are passed, the road the route came by last if it may be driven back. The exit road goes into the route together with the part of the roundabout that is driven. All the way round, the roundabout stays in one piece. The last choice is for a route that finishes on the roundabout, at a point that is then clicked.
- **Build path from stops and Fill:** a roundabout or other loop on the way is split too, and only the driven part is added. One at the very start or end of a path stays whole.
- **Any other loop:** the point where the route comes on to it, unless the route already ends there, and the point where it leaves or finishes. Where both directions are allowed, one of them is chosen. The first point again means once all the way round.

At the start of a route it works the same way backwards. While a route is laid by keyboard, the exits are among the directions, each with its key on the exit road, and "Finishes on the roundabout" comes last. This also works for a roundabout drawn in several ways: the one with the chosen point is split there.

A loop that already is the last road of a route has "Exit or end…" in the Ways tab.

For a route that uses only a part, the loop is split at both points, and wherever another route comes on to it or leaves it, so that each route keeps exactly the parts it runs over. Areas, boundaries and streets keep all parts.

## Splitting roads

A stop can be renamed or deleted, whether or not it is in the open route: right click it and choose "Edit stop", or select it in the Stops tab. Before a stop is deleted the editor asks OSM what uses it and names it. A stop that is a point of a road loses only its stop tags, so the road stays whole. Platforms drawn as a shape can be renamed but not deleted here.

Issues are red when something in the relation is certainly wrong, such as a gap in the path, and yellow when it may be fine or cannot be changed in the relation, such as travel against one-way. Settings, Validation decides whether the yellow ones are shown and counted; they are unless this is turned off. In the panel of a route they can be shown or hidden separately.

Where a route turns off partway along a road, the Ways tab offers "Split there", which keeps only the part that is driven.
"Split…" on any way lets you choose the point yourself. Routes, areas and boundaries keep all parts in order;
turn restrictions, destination signs and similar relations keep the part at their junction, also when the junction itself is not a member.
If a rule sits in the middle of the road and nothing tells which part it is for, you are told before splitting.
While the question is open the map can be moved, and a click on a road in it shows the place.

A split that no route needs any more is undone by itself, as long as it has not been saved: when no route uses only one of the parts, the original road comes
back, with its history and in every relation. A split made by hand stays until a route has used one of its parts. Roads that were separate in OSM are never joined.
See `undoSplits` in `src/model/split.ts`.

## Drawing a route from the keyboard

Right-click a stop or a road and choose "New route from here". Or press `N` and click it: you see the routes that use it
and can start a new one there. The route opens in edit mode at once, with its number and type in the Info tab. If you leave it
before doing anything, it is dropped.
"Continue by keyboard" goes on from the end of an open route.

| Key | What it does |
| --- | --- |
| `1` to `9` | Take the direction with that number on the map, to the closest intersection |
| `Shift` + number | The same, on to where many existing routes turn |
| `Space`, `Shift` + `Space` | Straight on, to the closest intersection or the busy turn |
| `0` | Turn back |
| `Backspace` | Take the last step back; Undo and Redo do the same |
| `Enter`, `Esc` | Stop drawing. What was added stays in the route |

Every circle on the map can be clicked too. Small ones are yards and service roads, which do not count as intersections
unless existing routes use them. "Many" means at least a quarter of the routes on that road. Every key press adds its
roads to the route at once. A road is split only where the route turns on to or off it partway, and that is asked at the turn itself.
The last road is added whole; the part beyond the place you have reached is drawn faintly.

## Rerouting

Right-click a road of the open route and choose "Reroute from here", or use the same button at the road in the list of ways. What comes after
that road is set aside: it stays visible, faint, on the map and in the list, but counts as not in the route. New roads are added by click or by
keyboard, old ones included. A clicked road that is met partway is followed towards the side that was clicked, and cut where the route enters it.
Each time the new roads meet the old route, "Join the old route" (`Enter`) goes on along it from there and leaves out only what lies between.
"End route here" drops all of the old rest, and "Cancel" brings it back. Changes cannot be saved while a route is being rerouted.
Stops are not touched, but suggestions follow (see below). See `src/model/reroute.ts`.

## Suggestions while editing

After a change of the ways of a route, the editor suggests the stops along the new path on the side where passengers board, and to take out those that only the old path passed. After a change of its stops, it suggests a path past a stop that is off the way, or a shorter one when the stop that caused a detour is gone or the route now ends sooner. Suggestions are drawn on the map, green for what comes and red for what goes. Nothing changes until one is accepted, only the changed part is touched, and roads are split only after the usual question. Relations that hold both directions get no suggestions for now. See `src/model/suggest.ts`.

## Names of routes

A name can be made from the other fields: "Generate" on the Info tab for one route, "Edit selected" for many, and as the
suggestion for a new one. The templates for it, such as `Bus {ref}: {from} => {via} => {to}`, are under Settings, Routes: one or more
per route type and, if needed, only for routes with a certain tag (`colour=blue`). At first they are worked out from the names of the
routes in the list and follow the area you load. Once you change them they are yours and stay. They can also be filled in with the
wording used in OSM in Tbilisi, Moscow or Munich. Any tag can be a field; `{line}` is the name of the route_master. An empty field
disappears together with the text before it. See `src/model/names.ts`.

## Sign-in and saving

Settings offers three servers: "Test" (the practice server), "OSM read-only" and "OSM with saving". Read-only is the default: the real data can be
viewed and edited, and the change file downloaded, but nothing is sent. "OSM with saving" appears only where the site has a client ID for openstreetmap.org
(`VITE_OSM_CLIENT_ID`), and needs a login before editing. `canSave` in `src/osm/backend.ts` is the one place that decides.

Without sign-in you can do everything except save; the change file can be downloaded and uploaded with JOSM.
To save directly, register an OAuth 2 application on openstreetmap.org (My Settings, OAuth 2 applications):

- Redirect address: the site address plus `land.html`, for example `http://127.0.0.1:5173/land.html`
- Permissions: read user preferences, modify the map
- Confidential application: unticked

On a computer the sign-in opens in a window of its own. On a phone it takes place in the editor's tab, and the map and unsaved changes come back afterwards.

Set `VITE_OSM_CLIENT_ID` in `.env` for all visitors. It is not a secret. Without it each visitor can enter one in Settings; with it that field is hidden, and an ID entered before no longer counts.
The practice server (master.apis.dev.openstreetmap.org) needs its own account, application and `VITE_OSM_SANDBOX_CLIENT_ID`.

## Fill the practice server

`sandbox.html` uploads a prepared extract to the practice server with your sign-in there. It only adds objects, waits when the
hourly limit is reached, and continues after a pause or a closed tab in the same browser. It never contacts the real OSM.
The file is JSON, optionally gzipped; `CopyFile` in `src/sandbox/copy.ts` describes it.

## Publish on GitHub Pages

In the repository settings, under Pages, set the source to "GitHub Actions". Every push to `main` then publishes the site.
A private repository needs a paid GitHub plan for this, and the variable `PUBLISH_PAGES` set to `true`. Put the client IDs in `.env`. Tests must pass before the site is published.

## How it works

- **Finding** uses Overpass. It can lag, so **editing** always starts from the current version in the OSM API, and
  versions are compared again just before saving. Changes by others are merged; you are asked only when both sides changed the same thing. A road split here follows its new shape.
- **When OSM does not answer an upload**, the next save first looks whether it has arrived, so nothing is added twice.
- **Checks advise, they do not block.** Only what the OSM API refuses (empty tags, values over 255 characters) stops a save.
- **Splitting a road** downloads every relation that uses it first and keeps their member order and turn restrictions intact.
- **Unsaved changes** are kept in the browser and restored on the next visit.

| Folder | Contents |
| --- | --- |
| `src/osm` | Data store with undo, OSM and Overpass access, conflict merging, change files |
| `src/model` | Member classification, route tracing, checks and fixes, routing, splitting, creating routes |
| `src/app.ts` | The state of the editor and what the panels ask of it |
| `src/editor` | Its larger parts, one to a file: roundabouts, rerouting, suggestions, saving |
| `src/ui` | Map and panels |
| `src/ui/tokens.css` | Every colour by its name, listed in [docs/colours.md](docs/colours.md) |
| `src/sandbox` | Copying data to the practice server |
| `src/demo` | The sample town |
| `docs/manual` | The user manual. Its hotkeys and pictures are made by `npm run manual:hotkeys` and `npm run manual:images` |
| `docs/uui.md` | Index of the UUI design system, whose look the editor follows |

## Not there yet

GTFS comparison, temporary replacement relations, moving stops, and turn restrictions that go via a road.
