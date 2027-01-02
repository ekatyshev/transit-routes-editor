# TREdi user manual

TREdi is a web editor for public transport routes in OpenStreetMap. It shows the routes that exist, finds problems in them, and helps to fix them and to add new ones.

## Contents

1. [First steps](first-steps.md): the window, the sample town, choosing a server, logging in
2. [Finding routes](finding-routes.md): the map view, areas, search and filters
3. [Looking at a route](looking-at-a-route.md): the panel, the map, backgrounds, languages and links
4. [Problems in routes](problems.md): what the red and yellow signs mean, and how to fix them
5. [Editing stops, roads and tags](editing.md): adding, removing and reordering, gaps, undo
6. [Creating routes](creating-routes.md): new routes, drawing by keyboard, the opposite direction, PTv2
7. [Rerouting](rerouting.md): giving a route a new path, and the suggestions that follow a change
8. [Splitting roads and roundabouts](splitting-and-roundabouts.md)
9. [Lines and variants](lines.md): several routes that belong together
10. [Changing many routes at once](many-routes.md)
11. [Reviewing and saving](saving.md)
12. [Settings](settings.md): server, side of traffic, names of routes, possible issues
13. [List of actions](actions.md): everything you can do, where it is, when it is available, and its hotkey
14. [Hotkeys](hotkeys.md)

## Words used here

| Word | Meaning |
| --- | --- |
| Route | One path of a bus, tram or other vehicle, usually in one direction. In OpenStreetMap it is a relation with `type=route`. |
| Line | Routes that belong together, such as both directions of bus 5. In OpenStreetMap it is a relation with `type=route_master`. |
| Variant | One of the routes of a line. |
| Way | A road or track, or a part of one, as OpenStreetMap stores it. |
| Member | A stop or way that belongs to a route. |
| Tag | A property of a route, stop or way: a key and a value, such as `operator=Town Transit`. |
| Platform, stop position | The place where passengers wait, and the point on the road where the vehicle stops. TREdi counts a platform and its stop position as one stop. |
| PTv2, PTv1 | The newer and the older way to map routes. In PTv2 each direction is a route of its own; in PTv1 one relation often holds both. |
