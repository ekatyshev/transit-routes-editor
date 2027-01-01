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

When several routes use the same new path, change one and copy it to the others:

1. Open the route, press **Edit**, and tick the ways in the **Ways** tab. They have to follow each other without a gap.
2. Press **Apply to other routes**.
3. Tick the routes that should get these ways. Only loaded routes that meet the stretch in the same direction are offered. Those that cannot take it are listed with the reason.

What these routes have between the two ends is replaced. Their stops do not change.
