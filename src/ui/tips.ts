import { keyText } from './keys';

/**
 * Tooltips in the style of UUI, one for the whole page. An element says what it is with `data-tip`: the first line is its name,
 * the lines after it tell how to use it. `data-key` is the shortcut. A single line on anything but a picture is only a remark.
 */
const DELAY = 350;
export function startTips(): () => void {
  const box = document.createElement('div');
  box.className = 'tip';
  box.id = 'tip';
  box.setAttribute('role', 'tooltip');
  box.popover = 'manual';
  document.body.append(box);
  let on: Element | null = null,
    timer = 0,
    shownAt = 0;
  const hide = () => {
    clearTimeout(timer);
    timer = 0;
    if (box.matches(':popover-open')) {
      box.hidePopover();
      shownAt = Date.now();
    }
    if (on?.getAttribute('aria-describedby') === 'tip') on.removeAttribute('aria-describedby');
    on = null;
  };
  const show = (el: Element) => {
    const text = el.getAttribute('data-tip');
    if (!text || !el.isConnected) return;
    const [name, ...rest] = text.split('\n'),
      key = el.getAttribute('data-key'),
      named = rest.length > 0 || !!key || el.matches('.icon,.quiet,[data-name]');
    const part = (tag: string, text: string) => {
      const e = document.createElement(tag);
      e.textContent = text;
      return e;
    };
    const head = document.createElement('div');
    head.append(part(named ? 'b' : 'span', name));
    if (key) head.append(part('kbd', keyText(key)));
    box.replaceChildren(head, ...(rest.length ? [part('p', rest.join('\n'))] : []));
    box.showPopover();
    el.setAttribute('aria-describedby', 'tip');
    // Above the element where there is room, otherwise below, and never beyond the edge of the window.
    const r = el.getBoundingClientRect(),
      w = box.offsetWidth,
      h = box.offsetHeight,
      up = r.top > h + 12,
      mid = r.left + r.width / 2,
      x = Math.max(6, Math.min(innerWidth - w - 6, mid - w / 2));
    box.style.left = `${x}px`;
    box.style.top = `${up ? r.top - h - 8 : r.bottom + 8}px`;
    box.style.setProperty('--at', `${Math.max(10, Math.min(w - 10, mid - x))}px`);
    box.classList.toggle('below', !up);
  };
  const aim = (el: Element | null) => {
    if (el === on) {
      if (el && !el.isConnected) hide();
      return;
    }
    const quick = box.matches(':popover-open') || Date.now() - shownAt < 300;
    hide();
    if (!el) return;
    on = el;
    timer = window.setTimeout(
      () => {
        if (on === el) show(el);
      },
      quick ? 0 : DELAY,
    );
  };
  const under = (e: PointerEvent): Element | null => {
    const t = e.target as Element,
      el = t.closest?.('[data-tip],[title]') ?? null;
    // Buttons that are off let the pointer through to what is around them.
    const off = [...(t.querySelectorAll?.(':scope :disabled[data-tip]') ?? [])].find(b => {
      const r = b.getBoundingClientRect();
      return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    });
    // The buttons of the map come with plain ones.
    if (el?.hasAttribute('title')) {
      el.setAttribute('data-tip', el.getAttribute('title')!);
      el.setAttribute('data-name', '');
      el.removeAttribute('title');
    }
    return off ?? el;
  };
  const move = (e: PointerEvent) => {
    if (e.pointerType !== 'touch' && !e.buttons) aim(under(e));
  };
  const focus = (e: FocusEvent) => {
    const t = e.target as Element;
    if (t.matches?.(':focus-visible')) aim(t.closest('[data-tip]'));
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || !['Tab', 'Shift'].includes(e.key)) hide();
  };
  const all: [string, (e: any) => void][] = [
    ['pointermove', move],
    ['pointerdown', hide],
    ['focusin', focus],
    ['focusout', hide],
    ['keydown', key],
    ['scroll', hide],
    ['blur', hide],
  ];
  for (const [n, f] of all) window.addEventListener(n, f, true);
  document.documentElement.addEventListener('pointerleave', hide);
  return () => {
    for (const [n, f] of all) window.removeEventListener(n, f, true);
    document.documentElement.removeEventListener('pointerleave', hide);
    hide();
    box.remove();
  };
}
