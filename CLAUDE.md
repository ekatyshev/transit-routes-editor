# Notes for Claude

The look of the editor follows the EPAM UUI design system. Before you add or restyle anything visible, read [docs/uui.md](docs/uui.md): which UUI element fits which job, its measures and colours, and what the editor already has for it. Update the row there when the editor changes.

## Before a change goes live

The full browser run (`npm run e2e`) takes minutes and happens once, on GitHub. It blocks publishing when it fails, and must keep doing so. Evgeny asked for this on 31 December 2026.

1. Before pushing: `npx tsc --noEmit`, `npm test`, a look at a screenshot when something visible changed, and only the affected browser steps with `ONLY="part of a step's name" npm run e2e`. Not the full browser run. A step without a page of its own runs everything before it as well; when it stands far down the list, look at the change in a small script of your own instead and leave the step to GitHub.
2. Push, then wait for the "Test and publish" run. Call a change live only after it has succeeded. When it fails nothing was published: reproduce the failed step with `ONLY`, fix it and push again.
3. New behaviour still gets its tests. Saving, merging, splitting, relations, undo and sign-in are never changed without them.
4. The sample town is updated once per batch of changes, not after each one.
