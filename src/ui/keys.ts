import type { App } from '../app';

/**
 * Hotkeys. An element with `data-key="Ctrl + Enter"` is pressed by that key while it can be seen and is not switched off, and
 * its tooltip shows the same key. So a key never does what its button could not. Keys go by their place on the keyboard,
 * so that they work with any layout. What has no button all the time is in `press` below.
 */
export const MAC = /Mac|iP(hone|ad|od)/.test(navigator.platform);
/** The key as it is written on this computer. */
export const keyText = (key: string) =>
  MAC ? key.replace('Ctrl', '⌘').replace('Shift', '⇧').replace('Alt', '⌥').replaceAll(' + ', ' ') : key;

/** What the window with all hotkeys shows. */
export const HOTKEYS: [group: string, keys: [key: string, name: string][]][] = [
  [
    'Anywhere',
    [
      ['/', 'Filter routes'],
      ['T', 'Filters'],
      ['S', 'Show routes in this area'],
      ['Shift + N', 'Create new route'],
      ['N', 'Pick a stop or road on the map'],
      ['Shift + E', 'Edit the ticked routes'],
      ['Ctrl + Z', 'Undo'],
      ['Ctrl + Shift + Z', 'Redo'],
      ['Ctrl + Enter', 'Review changes'],
      ['L', 'Language of names'],
      ['I', 'Switch between the map and imagery'],
      ['Ctrl + ,', 'Settings'],
      ['Esc', 'One step back, or close'],
      ['?', 'All hotkeys'],
    ],
  ],
  [
    'With a route open',
    [
      ['Ctrl + E', 'Edit'],
      ['Ctrl + S', 'Done'],
      ['[', 'Previous tab'],
      [']', 'Next tab'],
      ['Z', 'Zoom to the route'],
      ['O', 'Create the opposite direction'],
      ['D', 'Duplicate as a new variant'],
    ],
  ],
  [
    'While editing',
    [
      ['P', 'New platform'],
      ['K', 'Continue by keyboard'],
      ['B', 'Build path from stops'],
      ['R', 'Reroute from the chosen road'],
      ['X', 'Split the chosen road'],
      ['Alt + ↑', 'Move the chosen stop up'],
      ['Alt + ↓', 'Move the chosen stop down'],
      ['Delete', 'Remove from the route'],
      ['A', 'Apply the suggestion'],
    ],
  ],
  [
    'While drawing',
    [
      ['1 – 9', 'Take that direction'],
      ['Shift + 1 – 9', 'On to the busy turn'],
      ['Space', 'Straight on'],
      ['0', 'Turn back'],
      ['Backspace', 'Take the last step back'],
      ['Enter', 'Finish'],
    ],
  ],
];

const NAMES: Record<string, string> = {
  Slash: '/',
  Comma: ',',
  BracketLeft: '[',
  BracketRight: ']',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
  ArrowUp: '↑',
  ArrowDown: '↓',
};
/** A tag counts when its field is left, so a key that does more than write leaves it first. */
export const leaveField = () => {
  const at = document.activeElement as HTMLElement | null;
  if (at?.closest('form.tagedit')) at.blur();
};
function nameOf(e: KeyboardEvent): string {
  if (e.key === '?' || (e.code === 'Slash' && e.shiftKey)) return '?';
  const key = e.key === '/' ? '/' : (e.code.match(/^Key([A-Z])$/)?.[1] ?? NAMES[e.code]);
  return key
    ? [(e.ctrlKey || e.metaKey) && 'Ctrl', e.altKey && 'Alt', e.shiftKey && key !== '/' && 'Shift', key]
        .filter(Boolean)
        .join(' + ')
    : '';
}

/** Returns true when the key was used. */
export function press(app: App, e: KeyboardEvent): boolean {
  const key = nameOf(e),
    at = e.target as HTMLElement;
  if (!key || app.dialog || at.closest?.('dialog')) return false;
  // While typing only keys that write nothing count.
  if (!key.startsWith('Ctrl') && at.closest?.('input:not([type=checkbox],[type=radio]),textarea,[role=combobox]'))
    return false;
  if (document.querySelector('.menu:popover-open, .options, .context')) return false;
  const menu = document.querySelector('.more');
  const el = [...(menu ?? document).querySelectorAll<HTMLButtonElement | HTMLInputElement>('[data-key]')].find(
    x => x.dataset.key === key && !x.disabled && !x.closest('[inert]') && x.getClientRects().length > 0,
  );
  const open = !menu && app.route && !app.rerouting.rest && !app.onLine && app.mayEdit;
  const f = el
    ? () => {
        if (!(el instanceof HTMLInputElement)) return el.click();
        el.focus();
        el.select();
      }
    : menu && !(key === 'I' && app.layersOpen)
      ? undefined
      : key === '?'
        ? () => app.set({ dialog: { kind: 'help', keys: true } })
        : key === '/' && (app.tool === 'pick' || app.picked)
          ? () => {
              // the list lies under what was picked
              app.tool === 'pick' ? app.setTool('none') : app.unpick();
              setTimeout(() => document.querySelector<HTMLInputElement>('.search input')?.focus(), 50);
            }
          : key === 'I' && app.backend.name !== 'demo'
            ? () => app.setLayer(app.otherLayer)
            : key === 'Z' && app.route
              ? () => app.zoomTo(app.selected!)
              : key === 'O' && open
                ? () => app.planOpposite()
                : key === 'D' && open
                  ? () => app.duplicate()
                  : undefined;
  if (!f) return false;
  e.preventDefault();
  if (!e.repeat || e.altKey) {
    if (key.startsWith('Ctrl')) leaveField();
    f();
  }
  return true;
}
