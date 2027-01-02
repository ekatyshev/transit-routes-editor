# Reviewing and saving

Nothing goes to OpenStreetMap by itself. Your changes are kept in this browser, also when you close the tab, until you save or discard them. The sample town is the exception: it starts afresh each time.

If the browser cannot keep your latest changes, for example because its storage is full, this is shown at the top with a **Review** button. Save or download the changes then, before you close the tab.

Only one tab can edit at a time, so that two tabs do not overwrite each other. The other one shows **Editing in another tab**. Press **Continue here** to go on in this tab, with all changes made so far.

## Review

The review button at the top has the number of your changes. Press it to see everything that was added, changed and deleted, with old and new values.

![Reviewing changes](images/review.png)

**Discard all** drops every change. Undo brings them back.

If something would be refused by OpenStreetMap, it is named at the top and has to be fixed first. A route that is still [being rerouted](rerouting.md) has to be finished before you can review.

## Download the changes

With **OSM read-only** chosen as the server, this is the way to get your changes on to the map.

1. Press **Download .osc**.
2. Open the file in [JOSM](https://josm.openstreetmap.de/), check it, and upload it from there.

The file holds the version of each object as it was when you edited it, so do this soon.

## Save

This needs **Test** or **OSM with saving** as the server, see [first steps](first-steps.md#choose-where-the-data-comes-from). On the real map everyone sees and uses what you save, so save only what you know to be true.

1. Press **Sign in to save** if you are not logged in.
2. Check the text under **What did you change, and why?** It is written from your changes. Add the reason if it is not obvious.
3. Fill in the **Source**, such as a survey or the website of the operator.
4. Press **Save to practice server** or **Save to OpenStreetMap**.

It can take a few minutes until new routes are found when the area is fetched again.

In the sample town the button is **Save to the sample**, and nothing leaves your browser.

## When someone else changed the same route

Just before saving, TREdi compares your changes with the current state of the map. Changes that do not touch each other are merged. If both of you changed the same thing, you are asked which version to keep: **Keep mine** or **Take theirs**.

## When there is no answer

If OpenStreetMap does not answer a save, press the button again. TREdi first looks whether the changes have arrived, so nothing is added twice.
