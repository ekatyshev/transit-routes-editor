# List of actions

Everything that can be done in TREdi, in one place. To find something here, search this page in the browser.

The column When tells what has to be true before you see or can use an action. Two conditions come up often:

- You can edit: in the sample town, with **OSM read-only** as the server, or when you are logged in.
- While editing: you have pressed **Edit** in the panel, and not **Done** yet.

Drawing a new road cannot be done in TREdi.

## Finding routes

More about it: [Finding routes](finding-routes.md).

| Action | What it does | Where | When | Hotkey |
| --- | --- | --- | --- | --- |
| Move and zoom the map | Shows another place. Close enough, its routes are fetched by themselves | Map, and the + and − on it | Always | |
| **Show routes in this area** | Fetches the routes in the map view | On the map | Not too far zoomed out, and the routes of this view are not loaded yet | `S` |
| **Cancel** fetching | Stops what is being fetched | On the map, beside what is being fetched | While something is being fetched | |
| **Find place to preload routes** | Finds a city, district or region and adds it to the field | Above the list | Not on the practice server | |
| Take a place out of the field | Removes a place that is not loaded yet | Cross on the place. `Backspace` takes the last one | A place was chosen and **Load** not pressed yet | |
| **Load** | Loads all routes of the chosen places | Beside the field for places | A place was chosen | |
| Show a loaded place | Moves the map to it | Its name above the list | The place is loaded | |
| **Try again** with places | Loads places again that could not be loaded | Round arrow on the place, or the message on the map | Loading failed | |
| Remove a loaded place | Takes the place and its routes out of the list | Cross on the place above the list | The place is in the list | |
| **Search route by number or name** | Narrows the list. The cross clears it | Above the list | Always | `/` |
| **Filters** | Shows only some places, types of transport or operators, or only routes with problems | Beside the search | Always. Places, types and operators are there once routes are loaded | `T` |
| **Clear filters** | Shows everything again | **Filters** | A filter is on | |
| **List** or **Compact** | Shows routes as rows, or only their badges | Two grey buttons above the list on the right | Always | |
| Open a route or line | Shows it on the map and in the panel | A row or badge in the list, or a variant in the panel | Always | |
| See the routes on a road or at a stop | Lists every route that uses it | Click it on the map | No route is being edited, unless you press the hotkey first. Zoomed out, only roads with routes | `N`, then click |
| **Back to all routes** | Goes back to the list | Cross above the routes of a road or stop | The routes of a road or stop are listed | `Esc` |
| **Find my position** | Moves the map to where you are | Map, above the zoom buttons | Not in the sample town | |

## Looking at a route

More about it: [Looking at a route](looking-at-a-route.md).

| Action | What it does | Where | When | Hotkey |
| --- | --- | --- | --- | --- |
| **Close route** | Closes the panel | Cross at the top of the panel | A route or line is open | `Esc` |
| **Zoom to the route** | Shows the whole route on the map | **More** menu while editing. The hotkey works without it | A route is open | `Z` |
| **Whole line** | Shows the tags of the line | Above the variants in the panel | The route belongs to a line | |
| **Try again** with variants | Reads variants again that could not be read | Under the variants in the panel | Reading them failed | |
| **Stops**, **Ways** and **Info** | Switches between the tabs | Panel of the route | A route is open, not the whole line | `[` and `]` |
| Show a stop, way, gap or problem on the map | Selects it and moves the map to it | Click it in the panel. A stop or way of the route can also be clicked on the map | A route is open | |
| Clear the selection | Nothing is selected any more | Click an empty place on the map | A stop or way is selected | `Esc` |
| **Hide possible issues** | Hides or shows the yellow issues | Under the problems in the panel | The route has possible issues | |
| **Download** missing members | Reads the parts of the route that are missing | Panel of the route | A part could not be read | |
| **Copy link** | Copies an address that opens this route, line, road or stop | Point at a row in the list or panel, or right-click the map | It is in OpenStreetMap already. Not in the sample town | |
| **Open on osm.org** | Opens the page of the route, line, road or stop on OpenStreetMap, or on the practice server | Beside **Copy link**, and under it in the menu of a right click | It is in OpenStreetMap already. Not in the sample town | |
| **Open location** | Opens the place in iD or JOSM, with the road or stop selected | Right-click the map | Not in the sample town. JOSM only with the real map | |
| Go to the next place of a stop or way | Shows where else the route passes it | The grey badge beside its name, such as “1 of 2”, or click it on the map again | It is in the route more than once | |
| Open in iD or JOSM | Opens the saved version in another editor | Arrow beside **Edit**, **Open in…**, or the **More** menu while editing | It is in OpenStreetMap already. Not in the sample town. JOSM only with the real map | |
| **Background** | Shows aerial photos or another map under the routes | Layers button at the bottom right of the map | Not in the sample town | |
| Switch between the map and imagery | Goes to the background used last, and back | Only the hotkey | Not in the sample town | `I` |
| **Language of names** | Shows names in another language | At the top right | Always | `L` |

## Starting and stopping to edit

More about it: [Editing stops, roads and tags](editing.md).

| Action | What it does | Where | When | Hotkey |
| --- | --- | --- | --- | --- |
| **Edit** | Lets you change the open route or line | Panel, or point at a row in the list | You can edit | `Ctrl + E` |
| **Done** | Stops editing. The changes are kept | Top of the panel | While editing, no rerouting is under way, and no key is there twice | `Ctrl + S` |
| **Cancel** editing | Stops editing and drops what was changed since **Edit**. You are asked first. **Undo** brings it back | Top of the panel, beside **Done** | While editing, and no rerouting is under way | |
| **Undo** | Takes the last change back | At the top | You can edit, and there is something to undo | `Ctrl + Z` |
| **Redo** | Brings back what was undone | At the top | You can edit, and there is something to redo | `Ctrl + Shift + Z` |

## Stops

More about it: [Editing stops, roads and tags](editing.md).

| Action | What it does | Where | When | Hotkey |
| --- | --- | --- | --- | --- |
| Add a stop to the route | Puts it where it fits in the order | Click it on the map | While editing a route, zoomed in to single streets | |
| Remove a stop or road on the map | Takes it out of the route. It stays on the map | `Shift` + click it on the map | While editing a route, at any zoom. Not on a touch screen | |
| **Remove** a stop | Takes it out of the route. It stays on the map | The chosen stop in the **Stops** tab | While editing, with a stop chosen | `Delete` |
| Change the order of stops | Moves a stop to another place in the route | **Stops** tab: drag it by the dots, or use **Move up** and **Move down** | While editing. The arrows need a chosen stop | `Alt + ↑` and `Alt + ↓` |
| **Role** of a stop or way | Changes its role in the route | The chosen stop or way in its tab | While editing, with a stop or way chosen | |
| Choose the platform or the stop position | Shows the role of that one, and removes or moves it alone. Only the stop position can be moved alone | **Stops** tab, under the name of the stop | While editing. The route has both | |
| **New platform** | Adds new stops where you click, also to the route | Buttons of the panel. **Done** above the map ends it | While editing a route | `P` |
| **Add new stop** | Puts a new stop on the map, and into the route being edited | Right-click the map | You can edit, and there is no road or stop at that place | |
| **Edit stop** | Renames the stop itself | Right-click the stop, or the chosen stop in the **Stops** tab | You can edit. In the tab only while editing | |
| Move a stop | Puts it at another place on the map | **Edit stop**, then drag the stop on the map | You can edit. The stop is a point of its own, or moves along its road | |
| **Move along the way** | Lets you drag the stop along its road, which keeps its shape | **Edit stop** | You can edit. The stop is a point of a road, and not a stop position, which moves like this at once | |
| **Detach from the way** | Makes the stop a point of its own that can be put anywhere | **Edit stop** | You can edit. The stop is a point of a road, and not a stop position | |
| **Delete** a stop | Removes the stop from the map. If others use it, you are asked first | **Edit stop** | You can edit | |

## Roads

More about it: [Editing stops, roads and tags](editing.md) and [Splitting roads and roundabouts](splitting-and-roundabouts.md).

| Action | What it does | Where | When | Hotkey |
| --- | --- | --- | --- | --- |
| Add a road to the route | Puts it where it fits. With `Alt`, a second time | Click it on the map | While editing a route, zoomed in to single streets | |
| Select several ways | Ticks ways, to do something with all of them | Boxes in the **Ways** tab. `Shift` ticks everything between two. On a touch screen, hold a way | While editing a route | |
| **Remove** ways | Takes the chosen way or the ticked ways out of the route | **Ways** tab | While editing, with a way chosen or ticked | `Delete` |
| **Apply to other routes** | Gives other routes the ticked ways. Shows both paths and the routes first | **Ways** tab | While editing, with ways ticked that follow each other without a gap. Not while rerouting | |
| **Find in all routes and replace** | Lists the routes that have the ticked ways | **Ways** tab | While editing, with ways ticked that follow each other. Not while rerouting | |
| **Also in** other routes | Lists the routes that have the same gap | Beside the gap in the problems | While editing. Loaded routes have the same gap | |
| **Draw new path** | Starts drawing the path that all these routes get | The panel over the map | Routes were searched for, and the first way of the route is not among the ticked ones | |
| **Replace in** or **Apply to** routes | Changes the path in all ticked routes | The panel over the map | The new path is drawn, and a route is ticked | |
| **Show routes** with the old path | Lists the routes that still have the old path, with both paths | The panel over the map | You changed a part of a route that other loaded routes have as it was | |
| **Fill along roads** | Finds the missing roads of a gap | The gap in the **Ways** tab, or **Fill** at the problem | While editing. The route has a gap | |
| **Split there** | Keeps only the part of a road that is driven | The gap in the **Ways** tab | While editing. The route turns off partway along the road | |
| **Fix order…** | Puts the ways in order along the stops. Shows the new order first | Beside the gaps in the problems | While editing. The route has gaps, and the order of its stops closes some of them. Not while rerouting | |
| **Build path from stops** | Replaces the ways by a path through all stops | Buttons of the panel | While editing a route with two stops or more. Not while rerouting | `B` |
| **Split** a road | Cuts a road in two where you click. A closed road, such as a roundabout, takes two places | Right-click the road, or the chosen way in the **Ways** tab | You can edit. In the tab only while editing. Not for areas | `X`, with a way chosen |
| **Split and continue** | Agrees to a split. **Cancel** leaves the road whole | The question over the map | Something you did needs a split | `Enter` or `Esc` |
| **Exit or end…** | Changes where the route leaves a closed road, or ends on it | The chosen way in the **Ways** tab | While editing. The way is closed and the last one of the route | |
| Choose the exit or the way round | Adds only the part of a roundabout or loop that is driven | The panel over the map, or the map | You added a closed road, or pressed **Exit or end…** | `1 – 9`. `Backspace` goes back, `Esc` cancels |
| **Finishes on the roundabout** | Lets the route end on the roundabout, or start there | The panel over the map, or the map | A roundabout is the next road at the end or start of the route | The number shown beside it |

## Tags and problems

More about it: [Info tab](editing.md#info-tab) and [Problems in routes](problems.md).

| Action | What it does | Where | When | Hotkey |
| --- | --- | --- | --- | --- |
| Change a tag | Sets the type, number, name, colour or any other tag | **Info** tab, or the panel of the whole line | While editing | `Enter`, or leave the field |
| **Add tag** | Adds a line for another tag | Under the tags | While editing | |
| Remove a tag | Takes the tag out | Cross beside the tag | While editing, for tags under **Other tags** | |
| **Generate** | Makes the name from the other fields | Beside the name | While editing. **From** and **To** are filled in, for a line the number | |
| Fix a problem | Does what the button says, such as **Order along the path**. All of them are in [problems in routes](problems.md) | Beside the problem in the panel | While editing. The problem has a fix | |

## New routes and lines

More about it: [Creating routes](creating-routes.md) and [Lines and variants](lines.md).

| Action | What it does | Where | When | Hotkey |
| --- | --- | --- | --- | --- |
| **Create new route** | Starts an empty route. From a road or stop, it starts there | Above the list, or above the routes of a road or stop | You can edit | `Shift + N` |
| **New route from here** | Starts a route at this road or stop, and goes on to drawing | Right-click the road or stop | You can edit | |
| **Create route variant** | Adds an empty route to the line. Without a line, makes that too | Last button under the yellow bar | While editing a route or line. Not while rerouting | |
| **Create the opposite direction** | Makes the way back from the stops across the street | **More** menu while editing. The hotkey works without it | You can edit, and the route has stops. Not while rerouting | `O` |
| **Split into two directions** | Makes two routes of one that holds both directions | **More** menu | While editing a route that has ways. Not while rerouting | |
| **Duplicate as a new variant** | Makes a copy and opens it | **More** menu while editing. The hotkey works without it | You can edit. Not while rerouting | `D` |
| **Convert to PTv2** | Puts the route in the newer form, in two routes if it holds both directions | Buttons of the panel | While editing a route that does not follow PTv2. Not while rerouting | |
| **Delete this route** | Deletes the route from OpenStreetMap once you save | **More** menu | While editing. Not while rerouting | |
| **Sync tags with variants** | Gives the line and all its variants the same tags | Panel of the whole line, or **Sync…** beside the message that tags differ | While editing. Tags of the line and its variants are not the same | |
| **Delete the line** | Deletes a line that has no routes | Panel of the line | While editing. The line has no routes | |

## Drawing by keyboard

More about it: [Creating routes](creating-routes.md#by-keyboard).

| Action | What it does | Where | When | Hotkey |
| --- | --- | --- | --- | --- |
| **Continue by keyboard** | Goes on from the end of the route | Buttons of the panel | While editing a route that has ways. Not while rerouting | `K` |
| Take a direction | Adds the road to the next intersection | The panel over the map, or the circles on the map | While drawing | `1 – 9` |
| Go on to the busy turn | Adds the roads to where many routes turn | The second line of a direction in the panel | While drawing | `Shift + 1 – 9` |
| Go straight on | Adds the next road straight ahead | Only the hotkey | While drawing, and a road goes straight on | `Space` |
| **Turn back** | Goes back along the same road | The panel over the map | While drawing | `0` |
| **Back** | Takes the last step back | The panel over the map | While drawing, after the first step | `Backspace` |
| **Finish** | Ends drawing. The roads stay in the route | The panel over the map | While drawing. Not while rerouting | `Enter` |

## Rerouting and suggestions

More about it: [Rerouting](rerouting.md).

| Action | What it does | Where | When | Hotkey |
| --- | --- | --- | --- | --- |
| **Reroute from here** | Sets aside everything after this road, so that you can add a new path | Right-click the road, or the chosen way in the **Ways** tab | You can edit, and the road is in the open route and not its last one. In the tab only while editing | `R`, with a way chosen |
| Use an old road again | Adds a road that was set aside | Click it on the map, or under the ways in the **Ways** tab | While rerouting | |
| **Join the old route** | Goes on along the old route. At its end the button is **Finish here** | The panel over the map | While rerouting, when the new roads meet the old route | `Enter` |
| **End route here** | Leaves out everything that was set aside | The panel over the map | While rerouting | |
| **Cancel** rerouting | Brings the old route back | The panel over the map | While rerouting | |
| **Use keyboard** | Brings back the keys for drawing | The panel over the map | While rerouting, after the keys were put away | |
| **Apply** | Takes the suggested stops or, as **Use this path**, the suggested path | The panel over the map | TREdi has a suggestion | `A` |
| **Dismiss** a suggestion | Leaves everything as it is | The panel over the map | TREdi has a suggestion | |

## Many routes at once

More about it: [Changing many routes at once](many-routes.md).

| Action | What it does | Where | When | Hotkey |
| --- | --- | --- | --- | --- |
| Select routes | Ticks routes, to change them together | Boxes in the list. In **Compact**, `Shift` + click. On a touch screen, hold the row or badge | You can edit | |
| **Edit selected** | Opens the window for the ticked routes | Above the list | At least one route is ticked | `Shift + E` |
| Change tags of many routes | Sets, replaces, renames or removes a tag, or generates names. Shows what would change first | **Tags** tab of that window | Something would change | |
| **Apply fixes** | Makes the ticked fixes in all ticked routes | **Safe fixes** tab of that window | A fix is ticked | |
| **Create route_master** | Puts the ticked routes into one new line | **Line** tab of that window | Two routes or more are ticked, and none is in a line | |

## Reviewing and saving

More about it: [Reviewing and saving](saving.md).

| Action | What it does | Where | When | Hotkey |
| --- | --- | --- | --- | --- |
| **Review changes** | Shows everything you have changed | At the top, with the number of changes | You can edit, and there are changes | `Ctrl + Enter` |
| **Continue here** | Goes on editing in this tab, with all changes made so far | At the top | TREdi is being edited in another tab | |
| **Discard all** | Drops every change. **Undo** brings them back | **Review changes** | There are changes | |
| **Download .osc** | Saves the changes as a file for JOSM | **Review changes** | There are changes. The sample town only shows the file | |
| Describe the changes | Says what you changed and why, and how you know | **Review changes** | The server can be saved to | |
| **Save to OpenStreetMap** | Sends the changes. The button names the practice server or the sample town when one of them is open | **Review changes** | Logged in, with **Test** or **OSM with saving** as the server. There is a description, and nothing that would be refused | |
| **Keep mine** or **Take theirs** | Decides between your change and that of someone else | The window that opens while saving | Someone else changed the same thing | |

## Account, settings and help

More about it: [First steps](first-steps.md) and [Settings](settings.md).

| Action | What it does | Where | When | Hotkey |
| --- | --- | --- | --- | --- |
| **Log in** | Connects your OpenStreetMap account | At the top right, or **Sign in to save** in **Review changes** | Not logged in, with **Test** or **OSM with saving** as the server | |
| **Open OSM profile** | Opens your page on OpenStreetMap | Your picture at the top right | Logged in | |
| **Log out** | Disconnects the account. Changes stay in the browser | Your picture at the top right | Logged in | |
| **Settings** | Opens the settings. They count once you press **Save settings** | Gear at the top right | Always | `Ctrl + ,` |
| Choose the **Server** | Goes to the real map or the practice server | **Settings**, **General** | Not in the sample town. Between the real map and the practice server only without unsaved changes | |
| Choose the **Overpass servers** | Sets which servers are asked for routes. **Use the default servers** puts the usual ones back | **Settings**, **General** | Not in the sample town | |
| **Traffic drives on the** left or right | Sets on which side stops are looked for and routes are drawn | **Settings**, **Routes** | Always | |
| **Stop positions** | Adds or creates the stop position when you add a platform | **Settings**, **Routes** | Always | |
| **Names of routes** | Sets how names are generated | **Settings**, **Routes** | Always | |
| **Show possible issues** | Shows or hides yellow issues everywhere | **Settings**, **Validation** | Always | |
| **Help** | Opens this manual | At the top right | Always | |
| All hotkeys | Opens the list of hotkeys | **Hotkeys** in **Help** | Always | `?` |
| **About TREdi** | Tells what TREdi is and where it comes from | At the top right | Always | |
