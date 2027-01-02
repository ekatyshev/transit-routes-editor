# Colours

Every colour of the editor by its name. The values are set in `src/ui/tokens.css` and nowhere else: change one there and it changes everywhere, on the map too. `test/tokens.test.ts` checks that this list agrees with that file.

- `--uui-…` are names of [EPAM UUI](https://uui.epam.com/documents?id=tokens&mode=doc&category=themes&theme=loveship). They have the values of its Loveship theme. Should one differ on purpose, the last column shows the value of Loveship.
- `--app-…`, `--route-…` and `--map-…` are our own, for what UUI has no name for.
- In CSS write `var(--name)`; for the map and drawn pictures use `token('--name')` from `src/ui/tokens.ts`.
- The three shadows, `--uui-shadow-level-1` to `3`, are there as well.

## Text

What is written, on a light ground.

| Name | Value | Used for | Loveship |
| --- | --- | --- | --- |
| `--uui-text-primary` | `#1d1e26` | Text. Darker than in Loveship, so that it differs more from secondary text. Agreed by Evgeny on 1 January 2027 |  |
| `--uui-text-secondary` | `#474a59` | Text of buttons and counters |  |
| `--uui-text-tertiary` | `#6c6f80` | Second text: hints, small notes |  |
| `--uui-text-disabled` | `#acafbf` | What is off, roads set aside while rerouting |  |
| `--uui-text-critical` | `#ad0000` | Gaps, stops without a match |  |
| `--uui-link` | `#009ecc` | Links |  |
| `--uui-link-hover` | `#0086ad` | Links, pointed at |  |

## Main blue

The main button, tabs, tick boxes and what is switched on.

| Name | Value | Used for | Loveship |
| --- | --- | --- | --- |
| `--uui-primary-50` | `#009ecc` | Main button, chosen tab, ticked box, edge of a message |  |
| `--uui-primary-60` | `#0086ad` | The same, pointed at |  |
| `--uui-primary-70` | `#006b8a` | The same, pressed; text of what is switched on |  |
| `--uui-primary-20` | `#a0ddee` | Light blue button, pressed |  |
| `--uui-primary-10` | `#e1f4fa` | Open route in the lists, ground of what is switched on, of notes and of a light blue button pointed at |  |
| `--uui-primary-5` | `#f5fdff` | Place to drop a file, pointed at |  |
| `--uui-primary-contrast` | `#fff` | Text on the main blue |  |

## Saving green

Only for saving and for suggestions to add.

| Name | Value | Used for | Loveship |
| --- | --- | --- | --- |
| `--uui-accent-50` | `#67a300` | Review and Save buttons |  |
| `--uui-accent-60` | `#528500` | The same, pointed at |  |
| `--uui-accent-70` | `#396f1f` | The same, pressed |  |
| `--uui-accent-contrast` | `#fff` | Text on the saving green |  |
| `--uui-success-60` | `#528500` | Tick at a suggested stop to add |  |

## Problems red

Errors, gaps and deleting.

| Name | Value | Used for | Loveship |
| --- | --- | --- | --- |
| `--uui-critical-60` | `#e22a2a` | The break in the line of roads, tick at a stop to take out |  |
| `--uui-critical-50` | `#ff4242` | Delete buttons, number of problems, edge of a certain problem or an error message |  |
| `--uui-critical-70` | `#ad0000` | Darkest red, for text |  |
| `--uui-critical-20` | `#fbb6b6` | Delete button, pressed |  |
| `--uui-critical-10` | `#fde1e1` | Ground of problems, delete button pointed at |  |
| `--uui-critical-contrast` | `#fff` | Text on red |  |

## Possible problems yellow

What may be fine.

| Name | Value | Used for | Loveship |
| --- | --- | --- | --- |
| `--uui-warning-50` | `#fcaa00` | Edge of a possible problem, number of them |  |
| `--uui-warning-contrast` | `#303240` | Text on that yellow |  |
| `--uui-warning-10` | `#ffedc9` | Ground of a possible problem, tags in the header such as Practice server |  |

## Surfaces, lines and fields

| Name | Value | Used for | Loveship |
| --- | --- | --- | --- |
| `--uui-surface-main` | `#fff` | Panels, menus, dialogs |  |
| `--uui-surface-higher` | `#f5f6fa` | Row or menu entry pointed at, keys |  |
| `--uui-surface-highest` | `#ebedf5` | Button pointed at |  |
| `--uui-divider` | `#ced0db` | Lines above and below the body of a window |  |
| `--uui-divider-light` | `#e1e3eb` | Lines between things |  |
| `--uui-control-bg` | `#fff` | Fields |  |
| `--uui-control-bg-disabled` | `#fafafc` | Tick box that is off limits |  |
| `--uui-control-border` | `#ced0db` | Edge of fields, tick boxes and keys |  |
| `--uui-control-border-hover` | `#6c6f80` | Edge of a field pointed at |  |
| `--uui-control-border-focus` | `#009ecc` | Field being typed in |  |
| `--uui-control-border-disabled` | `#e1e3eb` | Edge of what is off |  |
| `--uui-control-placeholder` | `#acafbf` | Example text in an empty field |  |
| `--uui-outline-focus` | `#009ecc7f` | Ring around what the keyboard is on |  |
| `--uui-overlay` | `#1d1e26cc` | Behind a window |  |

## Greys

The scale that the names above are made of.

| Name | Value | Used for | Loveship |
| --- | --- | --- | --- |
| `--uui-neutral-0` | `#fff` | White, also text on dark |  |
| `--uui-neutral-5` | `#fafafc` | Lightest grey |  |
| `--uui-neutral-10` | `#f5f6fa` |  |  |
| `--uui-neutral-20` | `#ebedf5` |  |  |
| `--uui-neutral-30` | `#e1e3eb` | Also button pressed, ground of counters |  |
| `--uui-neutral-40` | `#ced0db` | Also small print in tips |  |
| `--uui-neutral-50` | `#acafbf` | Also edge of notes |  |
| `--uui-neutral-60` | `#6c6f80` | Also edge of buttons |  |
| `--uui-neutral-70` | `#474a59` |  |  |
| `--uui-neutral-80` | `#303240` | Dark backgrounds and signs |  |
| `--uui-neutral-90` | `#1d1e26` | Darkest |  |
| `--uui-secondary-10` | `#ebedf5` | Light grey icon button, pointed at |  |
| `--uui-secondary-20` | `#e1e3eb` | The same, pressed, or showing the view that is chosen |  |
| `--uui-secondary-50` | `#6c6f80` | Icon of a light grey button |  |
| `--uui-secondary-70` | `#303240` | The same, when it is chosen |  |

## Selection and dark parts

The editor’s own.

| Name | Value | Used for |
| --- | --- | --- |
| `--app-selected` | `#ffc93c` | Chosen stop or road, bar while editing, crossings to click. Also on the map |
| `--app-selected-row` | `#fff3cf` | Chosen row in the list of stops or roads |
| `--app-also-row` | `#fff9e8` | The other rows of a stop or road that is in the route more than once, when one of them is chosen |
| `--map-selected-also` | `#ffe79a` | The same on the map, and what is pointed at in the lists |
| `--app-inverted` | `#303240` | Tips, hints over the map, dot of an edited route |
| `--app-inverted-text` | `#fff` | Text on dark |
| `--app-inverted-faint` | `#303240f2` | Name of the stop under the pointer |
| `--app-floating` | `#ffffffe6` | Note at the bottom of the map |
| `--app-added-text` | `#12612f` | New value when changes are reviewed |
| `--app-spinner` | `#8a93a1` | Moving part of the spinner |
| `--app-spinner-track` | `#dfe3e8` | Ring of the spinner |
| `--app-badge-border` | `#b9c0cc` | Edge of a badge that is almost white |

## Routes

A route is drawn in its own colour from OSM.

| Name | Value | Used for |
| --- | --- | --- |
| `--route-neutral` | `#cbd5e3` | Badge of a route without a colour of its own |
| `--route-stop-line` | `#7f8798` | Line and numbers in the list of stops |
| `--route-way-line` | `#d3d8df` | Line in the list of roads |
| `--route-against-oneway` | `#e08a00` | Road driven against one-way |
| `--route-bus` | `#0b63ce` | Bus, in the filter |
| `--route-trolleybus` | `#00857a` | Trolleybus, in the filter |
| `--route-share-taxi` | `#b25e00` | Share taxi, in the filter |
| `--route-minibus` | `#8a6d00` | Minibus, in the filter |
| `--route-coach` | `#4b5b8c` | Coach, in the filter |
| `--route-tram` | `#c8102e` | Tram, in the filter |
| `--route-light-rail` | `#a3195b` | Light rail, in the filter |
| `--route-subway` | `#7a2a90` | Metro, in the filter |
| `--route-train` | `#3c4650` | Train, in the filter |
| `--route-monorail` | `#5c4bb3` | Monorail, in the filter |
| `--route-funicular` | `#6b4a2f` | Funicular, in the filter |
| `--route-aerialway` | `#56707e` | Aerial lift, in the filter |
| `--route-ferry` | `#00789c` | Ferry, in the filter |

## Map

| Name | Value | Used for |
| --- | --- | --- |
| `--map-route-other` | `#94a1b2` | Routes that are not open |
| `--map-route-neutral` | `#7b8ca6` | Open route without a colour of its own |
| `--map-road` | `#98a0ab` | Road that can be clicked, while a tool is on |
| `--map-road-idle` | `#c5cad1` | The same with no tool on |
| `--map-road-odd` | `#cfa58c` | Road that this type of route rarely uses |
| `--map-gap` | `#d00000` | Gap in the open route |
| `--map-edge` | `#fff` | White edge of lines and marks |
| `--map-stop` | `#fff` | Stop that is not in the route |
| `--map-stop-position` | `#303240` | Stop position on the road |
| `--map-stop-border` | `#303240` | Edge of both |
| `--map-suggest-add` | `#528500` | Suggested road or stop |
| `--map-suggest-remove` | `#e22a2a` | Road or stop suggested to go |
| `--map-direction` | `#303240` | Directions offered while drawing, points to split at |
| `--map-point` | `#fff` | Ordinary point to click |
| `--map-area` | `#303240` | Edge of a chosen area, dashed until its routes are loaded |
| `--map-me` | `#009ecc` | Your own position, and the circle that tells how exact it is |
| `--map-ground` | `#eef0ea` | Ground without the background map |
| `--map-street` | `#fff` | Street of the sample town |
| `--map-street-edge` | `#c9cdc2` | Edge of it |

## Palette

The colours behind the names. Not used directly.

| Name | Value | Used for |
| --- | --- | --- |
| `--white` | `#fff` |  |
| `--sky-5` | `#f5fdff` |  |
| `--sky-10` | `#e1f4fa` |  |
| `--sky-20` | `#a0ddee` |  |
| `--sky-50` | `#009ecc` |  |
| `--sky-60` | `#0086ad` |  |
| `--sky-70` | `#006b8a` |  |
| `--grass-50` | `#67a300` |  |
| `--grass-60` | `#528500` |  |
| `--grass-70` | `#396f1f` |  |
| `--fire-10` | `#fde1e1` |  |
| `--fire-20` | `#fbb6b6` |  |
| `--fire-50` | `#ff4242` |  |
| `--fire-60` | `#e22a2a` |  |
| `--fire-70` | `#ad0000` |  |
| `--sun-10` | `#ffedc9` |  |
| `--sun-50` | `#fcaa00` |  |
