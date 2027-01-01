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
3. Press **Load**.

If the place is not offered, type its whole name, in any language, and press **Load**. If several places have that name, choose one.

All routes of the place are loaded. Each place you load has a chip with the number of its routes. Click the name to see the place on the map, or the cross to remove it with its routes. If a place could not be loaded, its chip has an exclamation mark; click the name to try again.

While there are any places, the list holds only their routes. Press **Show routes in this area** to add those in the map view. A route you have open, and routes you have changed, always stay in the list.

In the sample town every name finds the town itself. On the practice server the field is switched off, so move the map to the place instead.

## Search and filters

![The filters](images/filters.png)

Type into **Search route by number or name** to narrow the list. The cross clears it.

The button beside it opens the filters:

- Places you have loaded. Untick one to hide its routes without forgetting them.
- Types of transport that occur among the routes, each with the number of its routes.
- **Only with problems.** Possible issues count as well, unless they are turned off in the [settings](settings.md).

**Clear filters** shows everything again. The button has a yellow dot while a filter is on.

## The list

Each row is one line or one route. Its badge has the type of transport, the number and the colour of the route. A [line](lines.md) with several variants is one row. Point at a row to see the route on the map, and to get the buttons **Copy link** and **Edit**.

Numbers at the end of a row tell about [problems](problems.md): red for certain ones, yellow for possible ones. A small dot at the very end means that the route has been changed and not saved yet.

## Routes on a road or at a stop

![The routes on a road that was clicked](images/road-clicked.png)

Click a road or stop on the map. TREdi asks OpenStreetMap for every route that uses it and lists them on the left. Choose one to open it, or press **Create new route** to start one there.

Zoomed out, only roads with routes can be clicked. Zoomed in to a few streets, every road and stop can.

You can also press `N` first and then click. `Esc` goes back to the list.

## A right click on the map

![The menu of a road](images/context-menu.png)

A right click, or a long press on a touch screen, opens a menu. It offers only what is possible at that place:

- **New route from here**, on a road or stop. See [creating routes](creating-routes.md).
- **Edit stop**, on a stop, to [rename or delete it](editing.md#rename-or-delete-a-stop).
- **Split**, on a road. See [splitting roads](splitting-and-roundabouts.md).
- **Reroute from here**, on a road of the open route. See [rerouting](rerouting.md).
- **Add new stop**, at an empty place.
- **Copy link**, on a road or stop. See [sharing a link](looking-at-a-route.md#share-a-link).
