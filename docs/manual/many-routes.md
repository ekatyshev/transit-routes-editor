# Changing many routes at once

Point at a row in the list and tick it. On a touch screen, hold the row. The box above the list ticks everything that the filters show. Then press **Edit selected**.

![Changing a tag in many routes](images/many-routes.png)

## Tags

Choose what to do:

| Option | What it does |
| --- | --- |
| **Set a value** | Gives a tag the same value in all routes, or only where the tag is missing |
| **Find and replace in a value** | Changes a part of a value. Regular expressions can be used |
| **Rename a key** | Keeps the value and changes the key |
| **Remove a tag** | Takes the tag out |
| **Generate the name from other fields** | Writes names by the [templates in the settings](settings.md#names-of-routes), for all routes or only those without a name |

The preview shows every route that would change, with the old and the new value. Nothing happens until you press the button at the bottom.

## Safe fixes

The **Safe fixes** tab lists fixes that can be made without looking at each route, such as putting stops before the ways. Tick the ones you want and press **Apply fixes**.

## Line

The **Line** tab puts the ticked routes into [one new line](lines.md#make-a-new-line).

## The same roads for several routes

There are two ways to change the path of many routes at once. Both start in the **Ways** tab: open a route, press **Edit**, and tick ways that follow each other.

### Find a part of a route in all routes and replace it

Use this when several routes run along the same roads and the path there has to change in all of them.

1. Tick the ways that should be replaced, and press **Find in all routes and replace**. TREdi lists the routes that have the same ways in a row. Loaded routes come first, then OpenStreetMap is asked for more.
2. Press **Draw new path** and draw it once, as in [rerouting](rerouting.md). Press **Join the old route** where the new path ends.
3. The old path is now red on the map and the new one green. Untick the routes that should stay as they are, and press **Replace in**.

![The old and the new path, and the routes that would get it](images/replace.png)

Routes in the opposite direction are listed apart and are not ticked. They are there only when the new roads may be driven that way.

After you have changed a part of a route in another way, such as by rerouting or filling a gap, TREdi looks by itself whether loaded routes have the old path there. **Show routes** lists them with both paths, and **Dismiss** leaves them as they are.

### Copy ways to other routes

Use this when one route is right already. Tick its ways and press **Apply to other routes**. Every route that meets these ways at both ends can get them, whatever it has in between.

### What changes

Only the ways between the two ends are replaced. Stops do not change. Routes that cannot take the new path are listed with the reason. Undo takes the change back in all routes at once.
