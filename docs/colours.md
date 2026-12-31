# Colours

Every colour of the editor by its name. The values are set in `src/ui/tokens.css` and nowhere else: change one there and it changes everywhere, on the map too. `test/tokens.test.ts` checks that this list agrees with that file.

- `--uui-…` are names of [EPAM UUI](https://uui.epam.com/documents?id=tokens&mode=doc&category=themes&theme=loveship). "Loveship" and "Promo" show the value in those themes where it differs from ours.
- `--app-…`, `--route-…` and `--map-…` are our own, for what UUI has no name for.
- In CSS write `var(--name)`; for the map and drawn pictures use `token('--name')` from `src/ui/tokens.ts`.
- The two shadows, `--uui-shadow-level-2` and `--uui-shadow-level-3`, are there as well.

## Text

What is written, on a light ground.

| Name | Value | Used for | Loveship | Promo |
| --- | --- | --- | --- | --- |
| `--uui-text-primary` | `#303240` | Text |  |  |
| `--uui-text-secondary` | `#474a59` | Text of buttons and counters |  |  |
| `--uui-text-tertiary` | `#6c6f80` | Second text: hints, small notes |  |  |
| `--uui-text-disabled` | `#acafbf` | What is off, roads set aside while rerouting |  |  |
| `--uui-text-critical` | `#a02b13` | Gaps, number of problems, stops without a match | `#ad0000` |  |
| `--uui-link` | `#007bbd` | Links | `#009ecc` |  |
| `--uui-link-hover` | `#005685` | Links, pointed at | `#0086ad` | `#006aa3` |

## Main blue

The main button, tabs, tick boxes and what is switched on.

| Name | Value | Used for | Loveship | Promo |
| --- | --- | --- | --- | --- |
| `--uui-primary-50` | `#007bbd` | Main button, chosen tab, ticked box, edge of a message | `#009ecc` |  |
| `--uui-primary-60` | `#006aa3` | The same, pointed at | `#0086ad` |  |
| `--uui-primary-70` | `#005685` | The same, pressed; text of what is switched on | `#006b8a` |  |
| `--uui-primary-10` | `#d6f2ff` | Ground of what is switched on | `#e1f4fa` |  |
| `--uui-primary-5` | `#f5fdff` | Open route in the list |  | `#f5fbff` |
| `--uui-primary-contrast` | `#fff` | Text on the main blue |  |  |

## Saving green

Only for saving and for suggestions to add.

| Name | Value | Used for | Loveship | Promo |
| --- | --- | --- | --- | --- |
| `--uui-accent-50` | `#67a300` | Review and Save buttons |  | `#65a300` |
| `--uui-accent-60` | `#528500` | The same, pointed at |  |  |
| `--uui-accent-70` | `#396f1f` | The same, pressed |  | `#446600` |
| `--uui-accent-contrast` | `#fff` | Text on the saving green |  |  |
| `--uui-success-60` | `#528500` | Tick at a suggested stop to add |  |  |

## Problems red

Errors, gaps and deleting.

| Name | Value | Used for | Loveship | Promo |
| --- | --- | --- | --- | --- |
| `--uui-critical-60` | `#c03316` | Delete buttons, the break in the line of roads, tick at a stop to take out | `#e22a2a` |  |
| `--uui-critical-50` | `#db3a1a` | Edge of a certain problem or an error message | `#ff4242` |  |
| `--uui-critical-70` | `#a02b13` | Darkest red, for text | `#ad0000` |  |
| `--uui-critical-10` | `#faded9` | Ground of problems and errors | `#fde1e1` |  |
| `--uui-critical-contrast` | `#fff` | Text on red |  |  |

## Possible problems yellow

What may be fine.

| Name | Value | Used for | Loveship | Promo |
| --- | --- | --- | --- | --- |
| `--uui-warning-50` | `#ffc000` | Edge of a possible problem | `#fcaa00` |  |
| `--uui-warning-20` | `#ffe38f` | Number of possible problems | `#ffd785` |  |
| `--uui-warning-10` | `#fff2cc` | Ground of a possible problem, tags in the header such as Practice server | `#ffedc9` |  |

## Surfaces, lines and fields

| Name | Value | Used for | Loveship | Promo |
| --- | --- | --- | --- | --- |
| `--uui-surface-main` | `#fff` | Panels, menus, dialogs |  |  |
| `--uui-surface-higher` | `#f5f6fa` | Row pointed at, notes |  |  |
| `--uui-surface-highest` | `#ebedf5` | Button or menu entry pointed at |  |  |
| `--uui-divider-light` | `#e1e3eb` | Lines between things |  |  |
| `--uui-control-bg` | `#fff` | Fields |  |  |
| `--uui-control-bg-disabled` | `#f5f6fa` | Tick box that is off limits | `#fafafc` | `#fafafc` |
| `--uui-control-border` | `#ced0db` | Edge of buttons and fields |  |  |
| `--uui-control-border-hover` | `#6c6f80` | The same, pointed at |  |  |
| `--uui-control-border-focus` | `#007bbd` | Field being typed in | `#009ecc` |  |
| `--uui-control-border-disabled` | `#e1e3eb` | Edge of what is off |  |  |
| `--uui-control-placeholder` | `#6c6f80` | Example text in an empty field | `#acafbf` | `#acafbf` |
| `--uui-outline-focus` | `#007bbd80` | Ring around what the keyboard is on | `#009ecc7f` | `#007bbd7f` |
| `--uui-overlay` | `#1d1e2699` | Behind a dialog | `#1d1e26cc` | `#1d1e26cc` |

## Greys

The scale that the names above are made of.

| Name | Value | Used for | Loveship | Promo |
| --- | --- | --- | --- | --- |
| `--uui-neutral-0` | `#fff` | White, also text on dark |  |  |
| `--uui-neutral-10` | `#f5f6fa` | Lightest grey |  |  |
| `--uui-neutral-20` | `#ebedf5` |  |  |  |
| `--uui-neutral-30` | `#e1e3eb` | Also button pressed, ground of counters |  |  |
| `--uui-neutral-40` | `#ced0db` | Also small print in tips |  |  |
| `--uui-neutral-50` | `#acafbf` | Also edge of tick boxes and notes |  |  |
| `--uui-neutral-60` | `#6c6f80` |  |  |  |
| `--uui-neutral-70` | `#474a59` |  |  |  |
| `--uui-neutral-80` | `#303240` | Darkest |  |  |

## Selection and dark parts

The editor’s own.

| Name | Value | Used for |
| --- | --- | --- |
| `--app-selected` | `#ffc93c` | Chosen stop or road, bar while editing, crossings to click. Also on the map |
| `--app-selected-row` | `#fff3cf` | Chosen row in the list of stops or roads |
| `--app-inverted` | `#303240` | Tips, hints over the map, keys, dot of an edited route |
| `--app-inverted-text` | `#fff` | Text on dark |
| `--app-inverted-faint` | `#303240f2` | Name of the stop under the pointer |
| `--app-inverted-key` | `#ffffff24` | Key inside a tip |
| `--app-primary-key` | `#ffffff2b` | Key inside a blue button |
| `--app-critical-hover` | `#ffffff88` | Close button of an error message, pointed at |
| `--app-floating` | `#ffffffe6` | Note at the bottom of the map |
| `--app-warning-text` | `#6b4703` | Number of possible problems, the text |
| `--app-added-text` | `#12612f` | New value when changes are reviewed |
| `--app-spinner` | `#8a93a1` | Moving part of the spinner |
| `--app-spinner-track` | `#dfe3e8` | Ring of the spinner |
| `--app-badge-border` | `#b9c0cc` | Edge of a badge that is almost white |

## Routes

A route is drawn in its own colour from OSM.

| Name | Value | Used for |
| --- | --- | --- |
| `--route-neutral` | `#46546a` | Route without a colour of its own |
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
| `--map-road` | `#98a0ab` | Road that can be clicked, while a tool is on |
| `--map-road-idle` | `#c5cad1` | The same with no tool on |
| `--map-road-odd` | `#cfa58c` | Road that this type of route rarely uses |
| `--map-gap` | `#d00000` | Gap in the open route |
| `--map-edge` | `#fff` | White edge of lines and marks |
| `--map-stop` | `#fff` | Stop that is not in the route |
| `--map-stop-position` | `#303240` | Stop position on the road |
| `--map-stop-border` | `#303240` | Edge of both |
| `--map-suggest-add` | `#528500` | Suggested road or stop |
| `--map-suggest-remove` | `#c03316` | Road or stop suggested to go |
| `--map-direction` | `#303240` | Directions offered while drawing, points to split at |
| `--map-point` | `#fff` | Ordinary point to click |
| `--map-area` | `#303240` | Edge of the chosen area |
| `--map-ground` | `#eef0ea` | Ground without the background map |
| `--map-street` | `#fff` | Street of the sample town |
| `--map-street-edge` | `#c9cdc2` | Edge of it |

## Palette

The colours behind the names. Not used directly.

| Name | Value | Used for |
| --- | --- | --- |
| `--white` | `#fff` |  |
| `--blue-10` | `#d6f2ff` |  |
| `--blue-50` | `#007bbd` |  |
| `--blue-60` | `#006aa3` |  |
| `--blue-70` | `#005685` |  |
| `--sky-5` | `#f5fdff` |  |
| `--grass-50` | `#67a300` |  |
| `--grass-60` | `#528500` |  |
| `--grass-70` | `#396f1f` |  |
| `--red-10` | `#faded9` |  |
| `--red-50` | `#db3a1a` |  |
| `--red-60` | `#c03316` |  |
| `--red-70` | `#a02b13` |  |
| `--amber-10` | `#fff2cc` |  |
| `--amber-20` | `#ffe38f` |  |
| `--amber-50` | `#ffc000` |  |
