# Editing stops, roads and tags

Open a route and press **Edit**. Press **Done** to stop editing. Your changes are kept for [review](saving.md), and nothing is sent to OpenStreetMap by it.

**Cancel** stops editing too, and drops everything you have changed since you pressed **Edit**, also in other routes. You are asked first if there is anything to lose. Changes from before stay, and **Undo** brings back what was dropped.

![A route being edited, with a stop chosen](images/editing-stops.png)

## Add and remove on the map

Zoom in until you see single streets. Then:

| Action | Result |
| --- | --- |
| Click a stop or road | Adds it to the route, or selects it if it is there already. If it is there more than once, each click selects the next one |
| `Shift` + click | Removes it from the route, also when zoomed out |
| `Alt` + click on a road | Adds it a second time, for routes that pass it twice |

A new stop or road goes to the place in the order where it fits. On a touch screen, tap a stop or road of the route and remove it in the panel.

## Stops tab

- Drag a stop by the dots before it to change the order, or click it and use the arrows.
- Click a stop to change its role, or to **Remove** it from the route.

When the route has both the platform and the stop position of a stop, they stand together under one number and name, as **Platform** and **Stop position**. They move and are removed together. Click one of the two to change its role, or to remove only that one. The stop position can also be moved alone, for routes that list all stop positions apart from the platforms.

TREdi can add or create the stop position by itself when you add a platform. Turn it on in the [settings](settings.md#stop-positions).

## Add a new stop

Right-click an empty place and choose **Add new stop**. Or press the **New platform** button in the panel and click the place on the map; press **Done** above the map when you have added enough.

The stop is on the map at once, and you can type its name. Leave the name empty if you do not know it. While you are editing a route, the new stop goes into it.

## Rename or delete a stop

Right-click the stop and choose **Edit stop**, or click it in the **Stops** tab and press **Edit stop…**. The stop does not have to be in the open route.

**Delete** removes the stop from the map, not only from the route. TREdi first asks OpenStreetMap what else uses it. If anything does, you see what it is and choose between **Keep it** and **Delete everywhere**. When the stop is a point of a road, only its stop tags are removed and the road stays whole.

## Move a stop

Right-click the stop and choose **Edit stop**, or click it in the **Stops** tab and press **Edit stop…**. Then drag the stop on the map.

A stop that is a point of a road is different, because moving the point would bend the road:

- **Move along the way**: drag the stop along the marked road. The shape of the road does not change. A stop position always moves like this.
- **Detach from the way** makes the stop a point of its own, which you can put anywhere. The road stays whole, and every route keeps the stop.

All routes that use the stop follow it. Undo puts it back.

## Ways tab

![The ways of a route, with a gap](images/ways-tab.png)

Click a way to see it on the map. While editing, a chosen way has buttons to change its role, to **Remove** it, to [split it](splitting-and-roundabouts.md), and to [reroute from it](rerouting.md).

Tick several ways to remove them together. With `Shift`, everything between two ways is ticked. On a touch screen, hold a way to tick it. Ticked ways that follow each other can also be [applied to other routes, or replaced in all routes that have them](many-routes.md#the-same-roads-for-several-routes).

When a way is in the route more than once, the buttons act only on the row you have chosen. The other rows have a lighter colour.

## Fill a gap

A gap is shown in the **Ways** tab and as a dashed red line on the map. Click it to see the place.

- **Fill along roads** finds the missing roads between the two sides.
- **Split there** is offered where the route turns off partway along a road. It keeps only the part that is driven.

If no connection is found, add a road by hand and try again.

## Fix the order of ways

When all roads of a route are there but their order is mixed up, the stops can tell the right one.

1. Press **Fix order…** beside the gaps in the problems.
2. TREdi looks for the way through all stops, using only the roads that the route has. The window shows the new order, and what is left without a connection.
3. Roads that are not on that way are listed apart. They stay at the end of the route, unless you tick them to take them out.
4. Press **Use this order**.

The stops have to be in the right order first.

## Build path from stops

The **Build path from stops** button finds a path along the roads through all stops in order. It replaces the ways the route has now. Check the result, as the shortest way is not always the one the bus takes.

## Info tab

The fields at the top are the tags nearly every route needs: type, number, name, from, to, via, operator, network and colour. All other tags are below. **Add tag** adds a line for a new one, and the cross removes one.

There is no button to apply: a field counts when you leave it or press `Enter`. If the same key is there twice, it is marked, and has to be put right before you can press **Done**.

**Generate** makes the name from the other fields. It needs **From** and **To**. How names are worded can be changed in the [settings](settings.md#names-of-routes).

## Undo and redo

The arrows at the top, or `Ctrl + Z` and `Ctrl + Shift + Z`, go back and forth through all your changes. Point at an arrow to see what it would undo or redo.
