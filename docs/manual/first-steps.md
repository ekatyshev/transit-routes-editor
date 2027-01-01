# First steps

Open [ekatyshev.github.io/tredi](https://ekatyshev.github.io/tredi/). Nothing has to be installed.

## Try it on the sample town

The [sample town](https://ekatyshev.github.io/tredi/?demo) is an invented place whose routes have all kinds of problems. Nothing you do there leaves your browser, so it is the safest place to try everything in this manual.

## The window

![The editor with a line open](images/window.png)

- On the left is the list of routes, with the search and the filters above it.
- In the middle is the map.
- On the right is the panel of the route you have opened.
- At the top are undo and redo, the button to review your changes, the settings, the language of names, help, and information about TREdi.

Point at a button to see its name and its hotkey. **Help** has this manual and all [hotkeys](hotkeys.md). `?` opens the hotkeys at once.

On a narrow screen the map is at the top and the list below it. On a phone the panel of an open route takes the place of the list; close the route to come back.

## Choose where the data comes from

Open **Settings** and choose the **Server**:

- **Test** is the practice server, which has data of its own. Nothing saved there reaches the real map. You need to log in before you can edit.
- **OSM read-only** is the real map. You can look at everything, edit it and download your changes, but not save them. There is no login.
- **OSM with saving** is the real map too, and your changes are saved to it. You need to log in before you can edit. This choice is not offered yet, because TREdi first has to be registered at OpenStreetMap.

Save or discard your changes before you switch between the practice server and the real map.

## Log in

1. For the practice server, create an account on the [practice server](https://master.apis.dev.openstreetmap.org/user/new). Your usual OpenStreetMap account does not work there.
2. In **Settings** choose the **Server** and press **Save settings**.
3. Press **Log in** at the top right and allow TREdi to use your account. On a computer this opens in a window of its own. On a phone it happens in the same tab, and your place on the map and your changes come back afterwards.

Your picture or initial then appears at the top right. It opens a menu with **Open OSM profile** and **Log out**. If you log out with unsaved changes, they stay in the browser, and you can go on with them after the next login.

## Your first change

1. Move the map to a place you know and choose a route in the list.
2. Press **Edit** in its panel.
3. Change something, for example a tag in the **Info** tab.
4. Press **Done**.
5. Press the review button at the top, look through the changes, and [save or download them](saving.md).
