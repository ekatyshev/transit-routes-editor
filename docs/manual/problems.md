# Problems in routes

TREdi checks every route it has loaded. Problems never stop you from working, and routes that do not follow PTv2 can be edited as well.

- Red means that something in the route is certainly wrong, such as a gap in the path.
- Yellow marks a possible issue. It may be fine as it is, or it cannot be changed in the route itself.
- An exclamation mark on red means that OpenStreetMap would refuse the route, for example because a value is longer than 255 characters. Only this has to be fixed before you can save.

In the panel, **Hide possible issues** hides the yellow ones for now. To turn them off everywhere, see [settings](settings.md#validation).

![Problems of a route, with buttons to fix them](images/problems.png)

Click a problem to see the place on the map. Many problems have a button to fix them, which appears once you press **Edit**. Each fix can be undone.

When other routes have the same gap at the same place, the link **Also in** stands beside it, with their number. Press it to [draw the missing path once for all of them](many-routes.md#find-a-part-of-a-route-in-all-routes-and-replace-it).

## Certain problems

| Message | What to do |
| --- | --- |
| Gaps in the path | **Fill** looks for the missing roads, see [gaps](editing.md#fill-a-gap). If the ways are only in the wrong order, **Fix order…** puts them in order [by the stops](editing.md#fix-the-order-of-ways) and shows the result first. Where the stops cannot tell the order, the button is **Fix order**: it joins the ways end to end, turns reversed ones round and drops repeated ones. Point at it to see what it does here. |
| Stops out of order | **Order along the path** sorts them in travel order. |
| Stop listed twice | The route passes the stop once, but it is in the list two times. **Remove the extra one**, or **Remove the extra ones** for several stops, takes out the one that does not fit the path. There is no button when it is not clear which one that is. |
| Members no longer in OSM | **Remove them** takes out what others have deleted. |
| Unknown route type | Choose the type in the **Info** tab. |
| Line without routes | Add a route or delete the line, see [lines](lines.md#a-line-without-routes). |

## Possible issues

| Message | What to do |
| --- | --- |
| Both directions in one relation (PTv1) | Edit it as it is, or [convert it to PTv2](creating-routes.md#convert-to-ptv2). |
| Ways travelled against one-way | Check the path. Buses are sometimes allowed to, and then the road lacks a tag. The place is orange in the **Ways** tab. |
| Stops away from the path | Check whether the stop or the path is wrong. |
| Ways do not start at the first stop | On a round trip, **Start at the first stop** lets the list of ways begin there. The path stays the same. |
| Stops listed after the ways | **Move stops to the top**, the usual order in PTv2. |
| Members with an unusual role | **Set standard roles** |
| No ways yet, or no stops yet | [Add them](editing.md). |
| No route number (ref) | Fill in **Number** in the **Info** tab, if the route has one. |
| From or to is missing | **Use end stops** takes the names of the first and the last stop. |
| No name | **Use this name** takes the suggested one. |
| Not marked as PTv2 | **Mark as PTv2** adds the tag `public_transport:version=2`. |
| Uses color instead of colour | **Rename to colour** |
| Not in a route_master | **Create one** puts the route into a new [line](lines.md). |

Fixes that are safe without looking at each route can be applied to [many routes at once](many-routes.md#safe-fixes).
