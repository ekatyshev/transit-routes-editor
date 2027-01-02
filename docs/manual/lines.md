# Lines and variants

A line holds the routes that belong together, such as both directions of a bus. In OpenStreetMap it is a `route_master`. In the list a line is one row; its variants are in the panel on the right. When you open a line, you see its first variant with a red problem, or else the first one with a yellow one. Without problems it is the first variant.

![A whole line, with its variants above](images/line.png)

Choose **Whole line** to see the tags of the line itself, or a variant to see that route. Moving between them keeps you in viewing or editing.

## Add a variant

Open the line or one of its variants, press **Edit**, and then **Create route variant**, the last button under the yellow bar. The new route gets the type, number, colour, operator and network of the line, and opens for editing. Add its stops and roads as for [any new route](creating-routes.md). If you stop editing before it has a stop or a road, it is not created. Press **Undo** in the message to get it back with the tags you filled in.

The button is also there for a route without a line. It then makes the line too, and puts both routes into it. If the variant is not created, neither is the line.

## Delete a variant

Open the variant, press **Edit**, and choose **Delete this route** in the **More** menu. The panel goes on to **Whole line**, where you can choose another variant.

## Edit a line

Choose **Whole line** and press **Edit**. The fields work as for [a route](editing.md#info-tab). Stops and roads belong to the variants, so choose a variant to change them.

## The same tags on the whole line

Type, number, colour, operator and network are normally the same on a line and all its variants. When they differ, the panel says so.

1. While editing, press **Sync…** beside that message. If nothing differs, **Sync tags with variants** on the line offers the tags that are only set in some places.
2. Tick the tags you want to sync, and choose the value for each. A tag is ticked already if more than two thirds of the variants have the same value, and the line has no other.
3. Confirm with the button at the bottom. Each ticked tag gets the chosen value on the line and on all its variants.

![Choosing the values for the whole line](images/sync.png)

A tag that is set only on the line, or only on all the variants, is not reported. OpenStreetMap advises against repeating tags.

## Make a new line

- For one route, use **Create one** beside the message that it is not in a route_master.
- For several routes, tick them in the list and press **Edit selected**. In the **Line** tab press **Create route_master**. The tab is there only if none of them is in a line yet.

[Creating the opposite direction](creating-routes.md#the-opposite-direction) and [converting to PTv2](creating-routes.md#convert-to-ptv2) put both routes into one line by themselves.

## A line without routes

When you delete the last route of a line, the line stays, as it may get a new route. It is marked **Line without routes**. Open it, press **Edit**, and choose **Create route variant** or **Delete the line**.

Such a line has no place on the map. TREdi shows those that were emptied in this browser.
