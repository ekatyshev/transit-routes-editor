# Creating routes

There are several ways to start:

- Press **Create new route** above the list.
- Right-click a road or stop and choose **New route from here**. You go straight on to drawing by keyboard.
- Click a road or stop, and press **Create new route** in the list of its routes.
- For another variant of a route or line, press [**Create route variant**](lines.md#add-a-variant) while editing it.
- Start from a route that exists: [the opposite direction](#the-opposite-direction) or [a copy](#a-copy).

The new route opens for editing at once, in the **Info** tab, where you fill in its type and number. If you stop editing before it has a stop or a road, it is not created. Press **Undo** in the message to get it back with the tags you filled in.

## From stops

1. Zoom in and click the stops in travel order.
2. Press **Build path from stops**.
3. Check the path on the map.

## By keyboard

![Drawing a route by keyboard](images/drawing.png)

Start with **New route from here**. For a route that has roads already, press the **Continue by keyboard** button to go on from its end.

At each intersection the directions have numbers, on the map and in the panel over it. Press a number to go that way. The roads are added to the route at once.

| Key | What it does |
| --- | --- |
| `1` to `9` | Take that direction, to the next intersection |
| `Shift` + number | The same, on to where many of the existing routes turn |
| `Space` | Straight on, to the next intersection |
| `Shift` + `Space` | Straight on, to where many routes turn |
| `0` | Turn back |
| `Backspace` | Take the last step back |
| `Enter` or `Esc` | Finish. Everything you have drawn stays in the route |

You can also click the circles on the map. Small circles are yards and service roads.

When the route turns off partway along a road, you are asked to [split the road](splitting-and-roundabouts.md). At a roundabout its exits are among the directions.

## The opposite direction

1. Open a route, press **Edit**, open the **More** menu, and choose **Create the opposite direction**.
2. For each stop TREdi looks for the one across the street, by name and distance. Check the choices. You can take another stop nearby, the same platform, or **Skip**.
3. Press the button that creates the route. It gets its stops, and its path is built from them.

![Choosing the stops of the opposite direction](images/opposite.png)

## Split into two directions

Some relations hold both directions, there and back. To make two routes of one:

1. Open the route, press **Edit**, open the **More** menu, and choose **Split into two directions**.
2. TREdi shows both directions with their stops. If the route is listed in the order it runs, choose a stop under **The route turns back at**. The farthest one is chosen at first.
3. Check the stops. The arrow next to a stop moves it to the other direction. Stops that fit neither direction are listed below, and you can add them to one of the two.
4. Press **Split**.

![Both directions before the split](images/directions.png)

The route you opened becomes the first direction and keeps its history. The other one is new, and both belong to one line. **Undo** takes back the whole split.

## A copy

**Duplicate as a new variant** in the same menu makes a copy of the route and opens it. The original does not change.

## Convert to PTv2

This puts a route in the PTv2 form without asking about its stops. To check them first, use [**Split into two directions**](#split-into-two-directions).

The **Convert to PTv2** button shows while you edit a route that does not follow PTv2 yet.

- A relation that holds both directions becomes two routes in one line. The original becomes one direction and keeps its history, and the other is new.
- A route in one direction, or a round trip, stays one route and is only put in order.

Stops come first, in travel order, then the ways. Whatever fits neither direction is left out and named in a message, so that you can add it by hand.

## Delete a route

Choose **Delete this route** in the **More** menu while editing. Like every change, it can be undone until you save. The panel then shows the line it belonged to. If it was the last route, [the line stays](lines.md#a-line-without-routes) until you delete it too.
