# Notes for Claude

The look of the editor follows the EPAM UUI design system. Before you add or restyle anything visible, read [docs/uui.md](docs/uui.md): which UUI element fits which job, its measures and colours, and what the editor already has for it. Update the row there when the editor changes.

The user manual is in [docs/manual](docs/manual/README.md), one page per topic. Evgeny asked on 1 January 2027 that **every change of the interface is checked against it**, and that it is updated in the same commit when that makes sense.

- Read the pages that touch what you changed. Correct the text, and describe what is new where a user would look for it. A change that nobody would notice from the manual needs nothing.
- Bold is only for words that stand in the interface, exactly as written there. `test/manual.test.ts` fails when the editor no longer has them, when a fix for a problem is not described, or when a link or picture is missing.
- [actions.md](docs/manual/actions.md) has a row for every action. A new button, field or click on the map needs one, and its name goes to that row in `test/actions.ts`; the test names what is missing or gone. It cannot see when a condition changes, so **when you change when something is shown or switched off, correct the When column**. Read this page first to find out what the editor can do, and check the code before you change anything.
- After a change in `HOTKEYS`, run `npm run manual:hotkeys`. It writes `hotkeys.md`.
- When something in a picture looks different, take it again on the sample town: `npm run build`, `npm run preview &`, then `ONLY=name npm run manual:images`, and look at the result. `test/manual-images.mjs` has the names. Commit only the pictures that changed.

## Before a change goes live

The full browser run (`npm run e2e`) takes minutes and happens once, on GitHub. It blocks publishing when it fails, and must keep doing so. Evgeny asked for this on 31 December 2026.

1. Before pushing: `npm run format`, `npx tsc --noEmit`, `npm test`, a look at a screenshot when something visible changed, and only the affected browser steps with `ONLY="part of a step's name" npm run e2e`. Not the full browser run. A step without a page of its own runs everything before it as well; when it stands far down the list, look at the change in a small script of your own instead and leave the step to GitHub.
2. Push, then wait for the "Test and publish" run. Call a change live only after it has succeeded. When it fails nothing was published: reproduce the failed step with `ONLY`, fix it and push again.
3. New behaviour still gets its tests. Saving, merging, splitting, relations, undo and sign-in are never changed without them.
4. The sample town is updated once per batch of changes, not after each one.
