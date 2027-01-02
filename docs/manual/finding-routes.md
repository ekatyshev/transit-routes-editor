# Finding routes

## Routes in the map view

Move the map to the place you want. What happens next depends on how close you are:

- Close enough: the routes are fetched by themselves a moment after the map stops.
- Further out: press **Show routes in this area**.
- Too far out, or where there is too much data for one answer: the map says **Zoom in to fetch routes**.

While something is being fetched, its name and a cross to cancel it are shown on the map.

## Routes of a city, district or region

1. Type a name into the field **Find place to preload routes**. Places that fit are offered from the third letter on.
2. Choose one of them.
3. Add more places in the same way if you need them.
4. Press **Load**.

If a place is not offered, type its whole name, in any language, and press `Enter`. If several places have that name, choose one.

Until you press **Load**, the places stay in the field and the map shows their boundaries with a dashed line. The cross takes a place out again, and so does `Backspace` while nothing is typed.

All routes of the places are loaded. Each place you load has a chip with the number of its routes. Click the name to see the place on the map, or the cross to remove it with its routes. If a place could not be loaded, its chip has a yellow **Try again** button with a round arrow. The message has one too, which loads all places that failed.

While there are any places, the list holds only their routes. Press **Show routes in this area** to add those in the map view. A route you have open, and routes you have changed, always stay in the list.

In the sample town every name finds the town itself. On the practice server the field is switched off, so move the map to the place instead.

## Search and filters

![The filters](images/filters.png)

Type into **Search route by number or name** to narrow the list. The cross clears it.

The button beside it opens the filters:

- Places you have loaded. Untick one to hide its routes without forgetting them.
- Types of transport that occur among the routes, each with the number of its routes.
- Operators of the routes, with the number of lines of each. Untick **All operators** and tick one to see only its routes. **No operator** finds routes where the tag is missing.
- **Only with problems.** Possible issues count as well, unless they are turned off in the [settings](settings.md).

**Clear filters** shows everything again. The button has a yellow dot while a filter is on.

## The list

Each row is one line or one route. Its badge has the type of transport, the number and the colour of the route. A [line](lines.md) with several variants is one row. Point at a row to see the route on the map, and to get the buttons **Copy link**, **Open on osm.org** and **Edit**.

Numbers at the end of a row tell about [problems](problems.md): red for certain ones, yellow for possible ones. A small dot at the very end means that the route has been changed and not saved yet.

The two grey buttons above the list on the right choose how it looks. **Compact** leaves only the badges, so that many more routes fit. Point at a badge to see the name of the route, and click to open it. A red or yellow dot marks problems, a dark one changes that are not saved. To select routes, hold `Shift` and click, or hold a badge on a touch screen. **List** brings the names back.

## Your own position

**Find my position**, above the zoom buttons, moves the map to where you are. The circle shows how exact the position is. Your browser asks for permission the first time. The position is not saved, and the map does not follow you. The sample town does not have this button.

## Routes on a road or at a stop

![The routes on a road that was clicked](images/road-clicked.png)

Click a road or stop on the map. TREdi asks OpenStreetMap for every route that uses it and lists them on the left. Choose one to open it, or press **Create new route** to start one there.

Zoomed out, only roads with routes can be clicked. Zoomed in to a few streets, every road and stop can.

You can also press `N` first and then click. `Esc` goes back to the list.

## A right click on the map

![The menu of a road](images/context-menu.png)

A right click, or a long press on a touch screen, opens a menu. It offers only what is possible at that place:

- **Edit stop**, on a stop, to [rename or delete it](editing.md#rename-or-delete-a-stop).
- **Split**, on a road. See [splitting roads](splitting-and-roundabouts.md).
- **Copy link**, on a road or stop. See [sharing a link](looking-at-a-route.md#share-a-link).
- **Open on osm.org**, on a road or stop: its page on OpenStreetMap.
- **Reroute from here**, on a road of the open route. See [rerouting](rerouting.md).
- **New route from here**, on a road or stop. See [creating routes](creating-routes.md).
- **Add new stop**, at an empty place.
- **Open location**, anywhere: opens the place in iD or JOSM. A road or stop that you clicked is selected there. You do not have to be logged in to TREdi. JOSM has to be running with Remote Control switched on. Neither editor shows changes that you have not saved yet.
