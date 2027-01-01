# Reviewing and saving

Nothing goes to OpenStreetMap by itself. Your changes are kept in this browser, also when you close the tab, until you save or discard them. The sample town is the exception: it starts afresh each time.

## Review

The review button at the top has the number of your changes. Press it to see everything that was added, changed and deleted, with old and new values.

![Reviewing changes](images/review.png)

**Discard all** drops every change. Undo brings them back.

To see the changes on a map, press **View in achavi**. It downloads a file and opens achavi, a website that compares versions of the map. Drag the file on to it. The file is only for looking at, and cannot be uploaded to OpenStreetMap. The sample town does not have this link.

If something would be refused by OpenStreetMap, it is named at the top and has to be fixed first. A route that is still [being rerouted](rerouting.md) has to be finished before you can review.

## On the real map: download the changes

TREdi cannot save to the real map yet.

1. Press **Download .osc**.
2. Open the file in [JOSM](https://josm.openstreetmap.de/), check it, and upload it from there.

The file holds the version of each object as it was when you edited it, so do this soon.

## On the practice server: save

1. Press **Sign in to save** if you are not logged in.
2. Check the text under **What did you change, and why?** It is written from your changes. Add the reason if it is not obvious.
3. Fill in the **Source**, such as a survey or the website of the operator.
4. Press **Save to practice server**.

It can take a few minutes until new routes are found when the area is fetched again.

In the sample town the button is **Save to the sample**, and nothing leaves your browser.

## When someone else changed the same route

Just before saving, TREdi compares your changes with the current state of the map. Changes that do not touch each other are merged. If both of you changed the same thing, you are asked which version to keep: **Keep mine** or **Take theirs**.

## When there is no answer

If OpenStreetMap does not answer a save, press the button again. TREdi first looks whether the changes have arrived, so nothing is added twice.
