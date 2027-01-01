# Looking at a route

Choose a route in the list. The map goes to it, and its panel opens on the right. Nothing can be changed by accident until you press **Edit**.

![The panel of a route](images/route-panel.png)

## The panel

From top to bottom:

- The name of the line or route, and a cross to close it.
- **Whole line** and the variants, if the route belongs to a [line](lines.md).
- **Edit**. The arrow beside it opens the route in another editor, iD or JOSM. For JOSM, it has to be running with Remote Control switched on. These editors open the version saved in OpenStreetMap, without your changes.
- The [problems](problems.md) of the route.
- Three tabs:
  - **Stops**, numbered in travel order, as on the map. Click one to see it on the map.
  - **Ways**, the roads or tracks in travel order, with a line that shows how they connect. A break in the line is a gap. A ring marks a roundabout.
  - **Info**, the tags of the route.

If a part of the route could not be read, the panel says how many members are missing. Press **Download** to try again.

## The map

- The open route is drawn in its own colour, with arrows along it that show its direction. Other routes are grey.
- The line runs beside the road, on the side where traffic drives. So a route that passes a road in both directions has a line on each side.
- Stops of the route have numbers once you are close enough. Point at a stop to see its name.
- A dashed red line marks a gap.

Click another road or stop to see which routes use it. The open route stays on the right until you choose another one.

## Background

The button with the layers at the bottom right of the map offers other backgrounds: OpenStreetMap, Esri World Imagery, and maps and aerial photos that exist for the place in view. Less common ones are under **More**.

`I` switches between the map and the background you used last. When you move to a place that a background does not cover, TREdi goes back to one that does.

The sample town has no other backgrounds.

## Language of names

The button **Language of names** at the top right shows names of routes, lines and stops in another language, where they have been translated in OpenStreetMap. **Local language** goes back to the names as they are written on the ground.

While another language is chosen, the **Info** tab and the field for the name of a stop also have fields for the names in that language.

## Share a link

Point at a route in the list or panel and press **Copy link**. The address opens the same route or line for viewing.

Roads and stops have the same button in the **Ways** and **Stops** tabs, and **Copy link** in the menu of a right click on the map. Such a link shows the road or stop in its route. If it has left the route since, the route opens, the place is shown on the map, and a message says so.

A link also holds the server, so a link to the practice server opens there. What has not been saved yet has no link.
