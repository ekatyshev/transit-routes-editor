# Settings

Open them with the gear at the top right. Changes count once you press **Save settings**. **Hotkeys** at the bottom shows all hotkeys.

## General

- **Server**: the real map or the practice server, see [first steps](first-steps.md#choose-where-the-data-comes-from).
- **OAuth client ID for this server**: shown for the practice server. It is needed only if you run your own copy of TREdi.
- **Overpass servers, tried in order**: the servers that are asked for routes. **Use the default servers** puts the usual ones back.

The sample town works without a server, so these are not there.

## Routes

![Settings for the names of routes](images/settings-names.png)

**Traffic drives on the** right or left. This decides on which side of the road stops are looked for and the route is drawn.

### Names of routes

Templates tell how names are made when you press **Generate**, and when names are generated for many routes. An example is `Bus {ref}: {from} => {to}`.

- At first the templates are worked out from the routes in the list, and follow the area you load. Once you change them they are yours and stay.
- Each template is for one type of transport or for any, and can be limited to routes with a certain tag, such as `colour=blue`. The first one that fits is used.
- The buttons after **Insert** put a field into the template. Any other tag can be a field too: write its key in braces. `{line}` is the name of the line.
- An empty field disappears together with the text before it.
- **Fill in from** takes the templates from the routes in the list again, or the wording used in Tbilisi, Moscow or Munich. **Put my templates back** returns to your own.

Below each template you see a name made with it.

## Validation

**Show possible issues** decides whether yellow issues are shown and counted in the list and in the filter **Only with problems**. In the panel of a route they can still be shown or hidden separately. See [problems in routes](problems.md).
