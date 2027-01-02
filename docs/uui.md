# UUI elements

An index of the [EPAM UUI](https://uui.epam.com/) design system for work on the look of this editor. It covers version 6.5.6, all 71 component pages of its documentation.

The editor does not use the UUI library. It follows its look in `src/ui/style.css`, with its own components in `src/ui/parts.tsx` and `src/ui/Picker.tsx`.

**The theme is Loveship**, chosen by Evgeny on 31 December 2026. Where themes differ, take Loveship's value. Promo is listed because the editor followed it in part before.

## How to use it

1. Before adding or restyling a control, find the element for the job in the lists below, and open its page.
2. Take its sizes from "Measures" and its colours from "Colours". Do not invent a value in between.
3. Use a class or component that the editor already has for it (last column). Add a new one only when there is none.
4. Do not use a native control that the browser draws itself, such as the list of a `select`. Keep what it does for the keyboard and for screen readers.
5. What Evgeny asked for wins over UUI, see "Kept on purpose".

## Which element to take

| Need | Element |
| --- | --- |
| One of two to about four short options, all in view | MultiSwitch |
| One of a few options that need a line each | RadioGroup |
| One of many options | PickerInput |
| Text with suggestions | PickerInput with search |
| Several of many, such as places to load | PickerInput with its values as Tags in the field (`.tokens`) |
| One of two views of the same thing, such as a list | Two icon Buttons, light, secondary, next to each other (`.views`) |
| On or off, acts at once | Switch |
| On or off, saved with a form; ticking rows | Checkbox |
| Main action of a window or panel | Button, solid, one per place |
| Other actions beside it | Button, outline, secondary |
| An action and other ways to do the same | ControlGroup: Button and a second one with an arrow that opens a DropdownMenu (`.joined`). Filled buttons have no line between them, outlined ones do |
| Action inside a message or a row of text | LinkButton |
| Action that destroys something | Button, outline, critical (`.danger`) |
| Yes to destroying something, in the window that asks | Button, solid, critical (`.risk`) |
| An icon beside a field, such as the filter | Button, light, secondary (`.light`) |
| Actions behind a "More" button or a right click | DropdownMenu |
| Something is wrong here, and it stays | Alert |
| Something has just happened | NotificationCard |
| A field to fill in, without a window around it | Counts when it is left, no button to apply |
| How many | CountIndicator |
| A button hides a choice that is on, such as a filter | Small yellow dot in its top right corner |
| Rows that can be put in another order | Handle of six dots before the row, as in UUI's DragHandle |

## Kept on purpose

- The font is Overpass, not Source Sans.
- The route list is more compact than UUI rows.
- Yellow stands for what is selected or edited, here and on the map.
- Only saving is green. Every other main action is blue.
- The open route stands on light blue 10, not on UUI's fainter blue 5 for a selected row.
- Route numbers have the colour of their route.
- There is one spinner, a ring.

UUI has nothing for these, so the editor has its own look for them:

- A key to press is `Key` in `parts.tsx`: light grey, with a border, the same everywhere.
- Colours are chosen in the browser's own window, behind a field that looks like UUI's.

## Measures

Measured in a browser from the real components. Loveship and Promo have the same sizes; only corners and colours differ. Everything stands on a grid of 6 px.

| Element | Height | Padding at the sides | Text | Other |
| --- | --- | --- | --- | --- |
| Button 24 | 24 | 12 | 12/18, 600 | |
| Button 30 | 30 | 12 | 14/18, 600 | |
| Button 36 | 36 | 12 | 14/18, 600 | Default size, also in window footers |
| Button, outline secondary | | | gray 70 | Border gray 60, pointed at gray 20, pressed gray 30 |
| Button, outline critical | | | red 50 | Border red 50, pointed at red 10 |
| Button that is off | | | gray 50 | Solid: gray 30. Outline: border gray 30 |
| MultiSwitch 30 | 30 | 12 | 14/18, 600 | Buttons touch. Chosen: solid blue. Others: white, blue text and border. |
| Button, light secondary | 30 | | | No ground or border, icon secondary 50. Pointed at secondary 10, pressed or chosen secondary 20 |
| TextInput 30, 36 | 30, 36 | 12 | 14/18, 400 | Border gray 40, pointed at gray 60, focus blue, invalid red 50 |
| PickerInput 30 | 30 | 12 | 14/18, 400 | Arrow 18 px, turns when open |
| PickerInput list | 36 a row | 12 | 14/18, 400 | Pointed at gray 10, tick on the chosen row, shadow 2, corners 6 px |
| LabeledInput | 30 for the label | | 12/18 at size 30, 14/18 at 36; 600 | Error text under the field 12/18, red 50 |
| Checkbox, RadioInput | 18, small 12 | 12 to the label | 14/18, 400 | Border gray 40, pointed at blue 60 |
| Switch | 18, 36 wide | | 14/18, 400 | |
| TabButton | 36, 48, 60 | 9 | 14/18, 600 | Line of 3 px under the chosen tab |
| CountIndicator 18 | 18 | 6 | 12, 600 | Pill |
| Alert 36 | 36 | 9 | 14/18, 400 | Stripe of 3 px on the left, icon 18, actions as LinkButton 24 |
| NotificationCard | 54 | 18 | 14/18, 400 | White, stripe of 6 px on top, icon 24, shadow |
| DropdownMenu row | 36 | 12 | 14/18, 400 | Chosen: blue text. Menu has 6 px above and below |
| Tooltip | 36 | 12 | 14/24, 400 | Dark gray 80, white text. With an explanation under it, the name is 600 and the explanation 12/18, 400. Write it as `data-tip="Name\nExplanation"`; a list has `data-list` and no name |
| Modal header | 61 | 24 | 18/24, 600 | Line gray 40 below, cross 24 |
| Modal footer | 61 | 24 | | Line gray 40 above, buttons 36, 12 px apart |

Corners: 3 px, and 6 px on windows, menus and lists.

Text sizes: 10, 12, 14, 16, 18 px. Weights: 400 and 600.

Shadows: level 1 for panels, 2 for menus, tooltips and lists, 3 for windows (`--uui-shadow-level-1` to `3`).

## Colours

The names are tokens of UUI themes, and the editor uses the same names. Its values are set in `src/ui/tokens.css`, and `docs/colours.md` lists all of them, with the editor's own `--app-`, `--route-` and `--map-` colours. In code, write the name and not the value. All of them have Loveship's values. Below are the main ones.

| Use | Token | Loveship, as in the editor | Promo |
| --- | --- | --- | --- |
| Main blue | `--uui-primary-50` | `#009ecc` | `#007bbd` |
| Main blue, pointed at | `--uui-primary-60` | `#0086ad` | `#006aa3` |
| Main blue, pressed | `--uui-primary-70` | `#006b8a` | `#005685` |
| Light blue, open route | `--uui-primary-10` | `#e1f4fa` | `#d6f2ff` |
| Selected row | `--uui-primary-5` | `#f5fdff` | `#f5fbff` |
| Save green | `--uui-accent-50` | `#67a300` | `#65a300` |
| Save green, pointed at | `--uui-accent-60` | `#528500` | `#528500` |
| Save green, pressed | `--uui-accent-70` | `#396f1f` | `#446600` |
| Error | `--uui-critical-50` | `#ff4242` | `#db3a1a` |
| Error text | `--uui-critical-70` | `#ad0000` | `#a02b13` |
| Error background | `--uui-critical-10` | `#fde1e1` | `#faded9` |
| Warning | `--uui-warning-50` | `#fcaa00` | `#ffc000` |
| Warning background | `--uui-warning-10` | `#ffedc9` | `#fff2cc` |
| Text | `--uui-text-primary` | `#1d1e26` | `#303240` in Loveship. Darker here on purpose, see `colours.md` |
| Second text | `--uui-text-secondary` | `#474a59` | `#474a59` |
| Third text | `--uui-text-tertiary` | `#6c6f80` | `#6c6f80` |
| Text that is off | `--uui-text-disabled` | `#acafbf` | `#acafbf` |
| Field border | `--uui-control-border` | `#ced0db` | `#ced0db` |
| Light line | `--uui-divider-light` | `#e1e3eb` | `#e1e3eb` |
| Row pointed at | `--uui-surface-higher` | `#f5f6fa` | `#f5f6fa` |

## All elements

Bold in "Options" is the default. An empty last column means that the editor has nothing like it.

### Buttons and links

| Element | What for | Options | In the editor |
| --- | --- | --- | --- |
| [Button](https://uui.epam.com/documents?id=button&mode=doc&category=components&theme=loveship) | Use buttons to trigger actions or make a redirects. | color critical neutral **primary** secondary accent white; fill **solid** outline ghost none; size 18 24 30 **36** 42 48 60 | `button`, `.main`, `.go`, `.quiet`, `.ghost`, `.light`, `.danger`, `.risk` |
| [Icon Button](https://uui.epam.com/documents?id=iconButton&mode=doc&category=components&theme=loveship) | An icon alone that can be clicked, without a box around it. For an icon in a box, a Button with an icon and no caption. | color info success warning error critical **neutral** primary secondary accent white; size 18 24 30 36 | `button.quiet.icon`, `.hover-acts`. Icons are drawn with `icon()` in `parts.tsx`, such as `CROSS`; do not write ✕ or arrows as text |
| [Link Button](https://uui.epam.com/documents?id=linkButton&mode=doc&category=components&theme=loveship) | A button that looks like a link. For secondary actions in a row of text. | color critical **primary** secondary accent white contrast; size 24 30 **36** 42 48 | `button.link` |
| [Anchor](https://uui.epam.com/documents?id=anchor&mode=doc&category=components&theme=loveship) | A link, also to a place inside the app without loading the page again. |  | `a.link` |
| [MultiSwitch](https://uui.epam.com/documents?id=multiSwitch&mode=doc&category=components&theme=loveship) | MultiSwitch is a UI element allowing users to choose one value from a predefined list of values. | color **primary** secondary; size 24 30 **36** 42 48 60 | `MultiSwitch` in `Picker.tsx` |
| [Tab Button](https://uui.epam.com/documents?id=tabButton&mode=doc&category=components&theme=loveship) | TabButton is an stand-alone component of one tab item. | size 36 **48** 60 | `.tabs button` |
| [Tabs](https://uui.epam.com/documents?id=tabs&mode=doc&category=components&theme=loveship) | A wrapper around TabButton, that implements accessible navigation according to the tabs pattern. | size 24 30 **36** 42 48 | `.tabs`, `role="tablist"` |
| [Vertical Tab Button](https://uui.epam.com/documents?id=verticalTabButton&mode=doc&category=components&theme=loveship) | A tab in a vertical list, such as a side menu. | size 30 36 **48** |  |
| [Control Group](https://uui.epam.com/documents?id=controlGroup&mode=doc&category=components&theme=loveship) | Sticks components together. |  | `.joined`, such as **Edit** with its arrow. A MultiSwitch is built from it too |

### Fields

| Element | What for | Options | In the editor |
| --- | --- | --- | --- |
| [Text Input](https://uui.epam.com/documents?id=textInput&mode=doc&category=components&theme=loveship) | Allow to input a single line of text. | mode inline form cell; size 24 30 **36** 42 48 60 | `input` |
| [Search Input](https://uui.epam.com/documents?id=searchInput&mode=doc&category=components&theme=loveship) | A text field designed for the user to enter search queries. | mode inline form cell; size 24 30 **36** 42 48 60 | `.search` in the route list |
| [Text Area](https://uui.epam.com/documents?id=textArea&mode=doc&category=components&theme=loveship) | Allows users to input a multi-line text. | mode inline form cell; size 24 30 **36** 42 48 | `textarea` |
| [Numeric Input](https://uui.epam.com/documents?id=numericInput&mode=doc&category=components&theme=loveship) | Lets the user enter a number. | mode inline form cell; size 24 30 **36** 42 48 |  |
| [Labeled Input](https://uui.epam.com/documents?id=labeledInput&mode=doc&category=components&theme=loveship) | LabeledInput wraps input components to add label, validation messages, info-tips, footnotes, char counters. | size 24 30 **36** 42 48 | `Field` in `Picker.tsx`; in the tag form the label is on the left |
| [Checkbox](https://uui.epam.com/documents?id=checkbox&mode=doc&category=components&theme=loveship) | Yes or no for one item, or ticking rows. For a setting that acts at once, a Switch. | mode **form** cell; size 12 **18** | `input[type=checkbox]` |
| [Checkbox Group](https://uui.epam.com/documents?id=checkboxGroup&mode=doc&category=components&theme=loveship) | Several checkboxes with one value, a list of ids. | size 12 18 |  |
| [Radio Input](https://uui.epam.com/documents?id=radioInput&mode=doc&category=components&theme=loveship) | One option out of a few, all in view. | size 12 **18** | `input[type=radio]` in the tag sync window |
| [Radio Group](https://uui.epam.com/documents?id=radioGroup&mode=doc&category=components&theme=loveship) | Use to display and control a group of similar RadioInputs. | size 12 18 |  |
| [Switch](https://uui.epam.com/documents?id=switch&mode=doc&category=components&theme=loveship) | A simple binary choice between two options. | size 12 **18** 24 |  |
| [Slider](https://uui.epam.com/documents?id=slider&mode=doc&category=components&theme=loveship) | Slider is a UI element that enables users to choose some (usually numeric) value or a range of values using a simple drag action. |  |  |
| [Slider Rating](https://uui.epam.com/documents?id=sliderRating&mode=doc&category=components&theme=loveship) | SliderRating is a user interface element used to evaluate something. |  |  |
| [Rating](https://uui.epam.com/documents?id=rating&mode=doc&category=components&theme=loveship) | Stars to give or show a mark. |  |  |
| [Date Picker](https://uui.epam.com/documents?id=datePicker&mode=doc&category=components&theme=loveship) | Allows user to select or input a date. | mode inline form cell; size 24 30 **36** 42 48 |  |
| [Range Date Picker](https://uui.epam.com/documents?id=rangeDatePicker&mode=doc&category=components&theme=loveship) | A period: two dates in one field. | size 24 30 36 42 48 |  |
| [Time Picker](https://uui.epam.com/documents?id=timePicker&mode=doc&category=components&theme=loveship) | Timepicker is a UI widget that allows users to select time from a time range. | size 24 30 **36** 42 48; mode inline form cell |  |
| [File Upload](https://uui.epam.com/documents?id=fileUpload&mode=doc&category=components&theme=loveship) | File Upload is a set of utilities and components for file uploading. |  | `.drop` on the copy page |
| [Form](https://uui.epam.com/documents?id=form&mode=doc&category=components&theme=loveship) | Keeps the state of a form: validation, unsaved changes, undo and saving. |  |  |

### Choosing from a list

| Element | What for | Options | In the editor |
| --- | --- | --- | --- |
| [Picker Input](https://uui.epam.com/documents?id=pickerInput&mode=doc&category=components&theme=loveship) | Picker Input is used when you need to select some value(s) from a list. | size 24 30 **36** 42 48; mode inline form cell | `Picker` for one of many, `Suggest` for text with suggestions, both in `Picker.tsx`. No native `select` or `datalist` |
| [Picker List](https://uui.epam.com/documents?id=pickerList&mode=doc&category=components&theme=loveship) | A short list to choose from, shown in the page. "Show all" opens the rest in a window. | size 24 30 **36** 42 48 |  |
| [Picker Modal](https://uui.epam.com/documents?id=pickerModal&mode=doc&category=components&theme=loveship) | PickerModal is a selectable list of items opened in modal window. |  |  |

### Menus, windows and messages

| Element | What for | Options | In the editor |
| --- | --- | --- | --- |
| [Dropdown](https://uui.epam.com/documents?id=dropdown&mode=doc&category=components&theme=loveship) | The base for anything that opens under or beside an element. |  | `useMenu()` in `parts.tsx` |
| [Dropdown Container](https://uui.epam.com/documents?id=dropdownContainer&mode=doc&category=components&theme=loveship) | DropdownContainer component is used as a wrapper over the content in the Dropdown. |  |  |
| [Dropdown Menu](https://uui.epam.com/documents?id=dropdownMenu&mode=doc&category=components&theme=loveship) | DropdownMenu, and related set of components, allows to create vertical menus with a nested structure that pops up on hover or click (default is on hover). |  | `.more`, `.menu`, `.context`; `.layers` on the map |
| [Tooltip](https://uui.epam.com/documents?id=tooltip&mode=doc&category=components&theme=loveship) | Tooltips provide contextual information or additional details when "focusing" on or "hovering" over a specific interactive UI element. | color critical neutral **inverted** | `.tip`, `tips.ts` |
| [Modals](https://uui.epam.com/documents?id=modals&mode=doc&category=components&theme=loveship) | Windows over the page: ModalBlocker, ModalWindow, ModalHeader, ModalFooter. |  | `Modal` in `parts.tsx`. Main buttons go in `foot` |
| [Alert](https://uui.epam.com/documents?id=alert&mode=doc&category=components&theme=loveship) | A simple interactive informational text message. | size 36 **48**; color info success warning error | `Alert` in `parts.tsx` for windows; `.issues li` and `.lack` in the panel |
| [Notification Card](https://uui.epam.com/documents?id=notificationCard&mode=doc&category=components&theme=loveship) | This is a component to notify the user about the result of a particular action. | color info success warning error | `.toasts` in `Shell.tsx`, with `Sign` for the icon |
| [Blocker](https://uui.epam.com/documents?id=blocker&mode=doc&category=components&theme=loveship) | Covers a part of the page while it waits for something. |  |  |

### Status and labels

| Element | What for | Options | In the editor |
| --- | --- | --- | --- |
| [Badge](https://uui.epam.com/documents?id=badge&mode=doc&category=components&theme=loveship) | Use to label, categorize, make selections, filter content, or trigger actions. | color info success warning critical neutral; fill **solid** outline; size 18 24 30 **36** 42 48 | `Badge` in `parts.tsx`, for route numbers: own look, on purpose |
| [Tag](https://uui.epam.com/documents?id=tag&mode=doc&category=components&theme=loveship) | A label for a chosen filter or value, which can have a cross to remove it. | fill **solid** outline; color info success warning critical **neutral**; size 18 24 30 **36** 42 48 | `.tag` in the header, `.chips` for the chosen areas |
| [Count Indicator](https://uui.epam.com/documents?id=countIndicator&mode=doc&category=components&theme=loveship) | A number in a small pill: how many items, or how many are new. | color info success warning critical neutral white; size 12 18 **24** | `.count`, `.flag` |
| [Status Indicator](https://uui.epam.com/documents?id=statusIndicator&mode=doc&category=components&theme=loveship) | Status indicators are used to identify the status of some entity. | size 12 18 **24**; fill **solid** outline; color info success warning critical **neutral** |  |
| [Progress Bar](https://uui.epam.com/documents?id=progressBar&mode=doc&category=components&theme=loveship) | A progress bar displays progress by animating an indicator along the length of a fixed, visible track. | size **12** 18 24 | `progress` on the copy page, 12 px |
| [Spinner](https://uui.epam.com/documents?id=spinner&mode=doc&category=components&theme=loveship) | Displays a loading state of a page or a section. |  | `Spinner`: one ring everywhere, asked for |
| [Loader](https://uui.epam.com/documents?id=loader&mode=doc&category=components&theme=loveship) | Displays a loading state of a page or a section. |  |  |
| [Text Placeholder](https://uui.epam.com/documents?id=textPlaceholder&mode=doc&category=components&theme=loveship) | This component is a placeholder for text blocks to show while particular data is loading. |  |  |
| [Avatar](https://uui.epam.com/documents?id=avatar&mode=doc&category=components&theme=loveship) | Avatar can be used to represent users graphically. | size 12 18 24 30 36 42 48 54 60 72 78 90 144 | Account button |
| [Avatar Stack](https://uui.epam.com/documents?id=avatarStack&mode=doc&category=components&theme=loveship) | An AvatarStack is a component that pushes avatars onto a stack and can add an overflow of type +n. |  |  |

### Layout and text

| Element | What for | Options | In the editor |
| --- | --- | --- | --- |
| [Accordion](https://uui.epam.com/documents?id=accordion&mode=doc&category=components&theme=loveship) | A vertically stacked list of items (labels/titles/thumbnails). | mode **block** inline | `details` in Review, with UUI's arrow |
| [Panel](https://uui.epam.com/documents?id=panel&mode=doc&category=components&theme=loveship) | A white surface with rounded corners, with or without a shadow. |  | `.card`, `.pop` |
| [Flex Row](https://uui.epam.com/documents?id=flexRow&mode=doc&category=components&theme=loveship) | A row of elements with standard height, gaps and padding. | size 24 30 **36** 42 48 |  |
| [Flex Cell](https://uui.epam.com/documents?id=flexCell&mode=doc&category=components&theme=loveship) | A cell of a FlexRow with a width or a share of it. |  |  |
| [Flex Spacer](https://uui.epam.com/documents?id=flexSpacer&mode=doc&category=components&theme=loveship) | Pushes what follows it to the end of a FlexRow. |  |  |
| [Adaptive Panel](https://uui.epam.com/documents?id=adaptivePanel&mode=doc&category=components&theme=loveship) | A row that hides what does not fit, by priority, and offers it in a menu. |  |  |
| [Scroll Bars](https://uui.epam.com/documents?id=scrollBars&mode=doc&category=components&theme=loveship) | ScrollBars component provides custom scrollbars with cross-platform compatibility and enhanced visual features like shadows and auto-hide behavior. |  |  |
| [Scroll Spy](https://uui.epam.com/documents?id=scrollSpy&mode=doc&category=components&theme=loveship) | Marks which section of a long page is in view, for a list of links to them. |  |  |
| [Virtual List](https://uui.epam.com/documents?id=virtualList&mode=doc&category=components&theme=loveship) | VirtualList provides a scrollable container, which renders only a visible part of a list of components. |  | `content-visibility` in the route list |
| [Text](https://uui.epam.com/documents?id=text&mode=doc&category=components&theme=loveship) | Displays a simple text with various configurations. | color info success warning critical **primary** secondary white tertiary disabled; size 18 24 30 **36** 42 48 none | Plain text |
| [Rich Text View](https://uui.epam.com/documents?id=richTextView&mode=doc&category=components&theme=loveship) | Renders HTML markup according to a design typography specification. | size 12 **14** 16 |  |
| [Icon Container](https://uui.epam.com/documents?id=iconContainer&mode=doc&category=components&theme=loveship) | Shows an icon at a set size and colour, not clickable by itself. |  |  |
| [Main Menu](https://uui.epam.com/documents?id=mainMenu&mode=doc&category=components&theme=loveship) | MainMenu provides the top-level navigation for your app. |  |  |
| [Paginator](https://uui.epam.com/documents?id=paginator&mode=doc&category=components&theme=loveship) | Use to select a specific page from a range of pages. | size 24 **30** |  |

### Tables and trees

| Element | What for | Options | In the editor |
| --- | --- | --- | --- |
| [Overview](https://uui.epam.com/documents?id=tablesOverview&mode=doc&category=components&theme=loveship) | DataTable: header, rows, sorting, selection, only visible rows drawn. | size 24 30 **36** 42 48 |  |
| [Advanced](https://uui.epam.com/documents?id=advancedTables&mode=doc&category=components&theme=loveship) | Pinned columns, column settings, nested rows, grouping. |  |  |
| [Editable](https://uui.epam.com/documents?id=editableTables&mode=doc&category=components&theme=loveship) | Tables with cells that can be edited in place. |  |  |
| [useTableState](https://uui.epam.com/documents?id=useTableState&mode=doc&category=components&theme=loveship) | A hook that keeps filters, sorting and columns of a table, also in the address. |  |  |
| [Filters Panel](https://uui.epam.com/documents?id=filtersPanel&mode=doc&category=components&theme=loveship) | A row of filters made from a configuration. | size 24 30 **36** 42 48 |  |
| [Presets Panel](https://uui.epam.com/documents?id=presetsPanel&mode=doc&category=components&theme=loveship) | Saved sets of filters and columns, shown as tabs over a table. |  |  |
| [Tree](https://uui.epam.com/documents?id=tree&mode=doc&category=components&theme=loveship) | Nested lists that open and close. | size 30 36 48 |  |

### Rich text editor, a package of its own (`@epam/uui-editor`)

| Element | What for | Options | In the editor |
| --- | --- | --- | --- |
| [Rich Text Editor, overview](https://uui.epam.com/documents?id=rteOverview&mode=doc&category=components&theme=loveship) | An editor for formatted text. |  |  |
| [Rich Text Editor, serializers](https://uui.epam.com/documents?id=rteSerializers&mode=doc&category=components&theme=loveship) | Reads and writes its content as HTML or Markdown. |  |  |

## Names in the package

Everything that `@epam/uui` exports as a component, by folder.

- **buttons:** Button, IconButton, LinkButton, TabButton, VerticalTabButton
- **datePickers:** Calendar, CalendarPresets, DatePicker, DatePickerBody, DatePickerComponent, DatePickerHeader, RangeDatePicker, RangeDatePickerBody, RangeDatePickerInput, RangeDatePickerModal, StatelessDatePickerBody
- **dnd:** DropMarker
- **errors:** ErrorHandler, ErrorPage
- **fileUpload:** DropSpot, FileCard, SvgCircleProgress
- **filters:** FilterColumnBody, FilterDatePickerBody, FilterDatePickerBodyFooter, FilterItemBody, FilterNumericBody, FilterPanelItemToggler, FilterPickerBody, FilterPredicatePanel, FilterRangeDatePickerBody, FilterRangeDatePickerBodyFooter, FiltersPanel, FiltersPanelItem, Preset, PresetActionsDropdown, PresetInput, PresetsPanel
- **forms:** Form
- **inputs:** Checkbox, InputAddon, MultiSwitch, NumericInput, RadioInput, Rating, SearchInput, Slider, Switch, TextArea, TextInput, TimePicker, TimePickerBody, TimePickerComponent
- **layout:** Accordion, Blocker, CheckboxGroup, ControlGroup, FlexCell, FlexRow, LabeledInput, Panel, RadioGroup, ScrollBars, Tabs, Tree, VirtualList
- **navigation:** Anchor, Burger, BurgerButton, BurgerGroupHeader, BurgerSearch, GlobalMenu, MainMenu, MainMenuAvatar, MainMenuButton, MainMenuDropdown, MainMenuIcon, MainMenuSearch
- **overlays:** Alert, ClearNotification, Dropdown, DropdownContainer, DropdownMenuBody, DropdownMenuButton, DropdownMenuHeader, DropdownMenuSplitter, DropdownMenuSwitchButton, DropdownSubMenu, ErrorAlert, ErrorNotification, HintAlert, HintNotification, ModalBlocker, ModalFooter, ModalHeader, ModalWindow, NotificationCard, Snackbar, SuccessAlert, SuccessNotification, Tooltip, WarningAlert, WarningNotification
- **pickers:** DataPickerBody, DataPickerFooter, DataPickerMobileHeader, DataPickerRow, PickerBodyMobileView, PickerInput, PickerItem, PickerList, PickerListRow, PickerModal, PickerToggler, PickerTogglerTag
- **tables:** ColumnHeaderDropdown, ColumnRow, ColumnsConfigurationModal, DataRowsContainer, DataRowsGroups, DataTable, DataTableCell, DataTableHeaderCell, DataTableHeaderRow, DataTableRow, PinIconButton, SortingPanel
- **typography:** RichTextView, Text, TextPlaceholder
- **widgets:** AvatarStack, Badge, CountIndicator, DataRowAddons, IndeterminateBar, IndicatorBar, Paginator, ProgressBar, Spinner, StatusIndicator, Tag

A few things come from other packages: Avatar, FlexSpacer, IconContainer, AdaptivePanel and ScrollSpy from `@epam/uui-components`, SliderRating from the theme packages such as `@epam/loveship`, and 377 icons in `@epam/assets/icons`.

## Keeping it up to date

The lists come from the [UUI repository](https://github.com/epam/UUI), tag `v6.5.6`: pages in `app/src/docs/pages`, texts in `public/docs/content`, options in `public/docs/docsGenOutput`. For a new version, compare those folders and the [changelog](https://github.com/epam/UUI/blob/main/changelog.md), then correct the rows that changed.
