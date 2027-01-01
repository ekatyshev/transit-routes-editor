import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Chevron, icon } from './parts';

export interface Option {
  value: string;
  label: string;
  detail?: string;
  icon?: ReactNode;
}
const TICK = icon('M4.500 10.500l3.700 3.700 7.300-8');

/** The list under a field, in the style of UUI's PickerInput. It lies over everything, windows too, and never leaves the page. */
export function List({
  id,
  at,
  options,
  active,
  chosen,
  setActive,
  pick,
  close,
  none,
}: {
  none?: string;
  id: string;
  at: RefObject<HTMLElement | null>;
  options: Option[];
  active: number;
  chosen?: string;
  setActive: (i: number) => void;
  pick: (o: Option) => void;
  close: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null),
    end = useRef(close);
  end.current = close;
  useLayoutEffect(() => {
    const e = ref.current!,
      r = at.current!.getBoundingClientRect(),
      below = innerHeight - r.bottom - 12,
      above = r.top - 12;
    e.showPopover();
    e.style.minWidth = `${r.width}px`;
    const up = e.scrollHeight > below && above > below;
    e.style.maxHeight = `${Math.min(300, up ? above : below)}px`;
    e.style.left = `${Math.max(6, Math.min(r.left, innerWidth - e.offsetWidth - 6))}px`;
    e.style.top = `${up ? r.top - e.offsetHeight - 3 : r.bottom + 3}px`;
  }, [options.length]);
  useEffect(() => {
    ref.current!.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  useEffect(() => {
    const out = (e: Event) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !(e.type === 'pointerdown' && at.current?.contains(t))) end.current();
    };
    const all = ['pointerdown', 'scroll', 'resize'] as const;
    for (const n of all) window.addEventListener(n, out, true);
    return () => {
      for (const n of all) window.removeEventListener(n, out, true);
    };
  }, []);
  // The keyboard stays with the field, so a press here must not take it away.
  return (
    <div
      className="options"
      id={id}
      role="listbox"
      popover="manual"
      ref={ref}
      onMouseDown={e => e.preventDefault()}
      onTouchStart={e => e.stopPropagation()}
    >
      {options.map((o, i) => (
        <div
          key={o.value}
          id={`${id}-${i}`}
          role="option"
          aria-selected={o.value === chosen}
          className={i === active ? 'active' : undefined}
          onMouseMove={() => i !== active && setActive(i)}
          onClick={() => pick(o)}
        >
          <span>
            {o.label}
            {o.detail && <small>{o.detail}</small>}
          </span>
          {o.value === chosen && TICK}
        </div>
      ))}
      {!options.length && <p>{none}</p>}
    </div>
  );
}
export const step = (key: string, i: number, n: number) =>
  key === 'ArrowDown'
    ? Math.min(n - 1, i + 1)
    : key === 'ArrowUp'
      ? Math.max(0, i - 1)
      : key === 'Home'
        ? 0
        : key === 'End'
          ? n - 1
          : null;

/** One of many options. In place of `select`, whose list the browser draws in its own way. */
export function Picker({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id?: string;
  label?: string;
  value: string;
  options: Option[];
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false),
    [active, setActive] = useState(0),
    button = useRef<HTMLButtonElement>(null),
    list = useId(),
    typed = useRef({ text: '', at: 0 });
  const now = options.findIndex(o => o.value === value);
  const show = () => {
      setActive(Math.max(0, now));
      setOpen(true);
    },
    pick = (o: Option) => {
      setOpen(false);
      if (o.value !== value) onChange(o.value);
    };
  const key = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey) return;
    if (e.key === 'Tab') return setOpen(false);
    if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
      return;
    }
    const to = step(e.key, active, options.length),
      letter = e.key.length === 1 && e.key !== ' ';
    if (to !== null) {
      e.preventDefault();
      open ? setActive(to) : show();
    } else if (open && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      if (options[active]) pick(options[active]);
    } else if (letter) {
      const t = typed.current,
        near = e.timeStamp - t.at < 700;
      typed.current = { text: (near ? t.text : '') + e.key.toLowerCase(), at: e.timeStamp };
      const i = options.findIndex(o => o.label.toLowerCase().startsWith(typed.current.text));
      if (!open) show();
      if (i >= 0) setActive(i);
    }
  };
  return (
    <span className="pick">
      <button
        type="button"
        ref={button}
        id={id}
        className="picker"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? list : undefined}
        aria-activedescendant={open ? `${list}-${active}` : undefined}
        data-value={value}
        onClick={() => {
          button.current!.focus();
          open ? setOpen(false) : show();
        }}
        onKeyDown={key}
        onBlur={() => setOpen(false)}
      >
        <span>{options[now]?.label ?? value}</span>
        <Chevron up={open} />
      </button>
      {open && (
        <List
          id={list}
          at={button}
          options={options}
          active={active}
          chosen={value}
          setActive={setActive}
          pick={pick}
          close={() => setOpen(false)}
        />
      )}
    </span>
  );
}

/** Text with suggestions: anything can be typed, and what is known already can be taken from the list. */
export function Suggest({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id?: string;
  label?: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false),
    [active, setActive] = useState(-1),
    [all, setAll] = useState(true),
    input = useRef<HTMLInputElement>(null),
    list = useId();
  const q = value.trim().toLowerCase(),
    fits = options.filter(o => all || o.toLowerCase().includes(q)).map(o => ({ value: o, label: o })),
    shown = open && fits.length > 0 && !(fits.length === 1 && fits[0].value === value);
  const show = (whole: boolean) => {
      setAll(whole);
      setActive(-1);
      setOpen(true);
    },
    pick = (o: Option) => {
      onChange(o.value);
      setOpen(false);
    };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && shown) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      shown ? setActive(step(e.key, active, fits.length)!) : show(true);
    } else if (e.key === 'Enter' && shown && fits[active]) {
      e.preventDefault();
      pick(fits[active]);
    }
  };
  return (
    <span className="pick">
      <input
        ref={input}
        id={id}
        role="combobox"
        aria-label={label}
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls={shown ? list : undefined}
        aria-activedescendant={shown && active >= 0 ? `${list}-${active}` : undefined}
        value={value}
        onChange={e => {
          onChange(e.target.value);
          show(!e.target.value.trim());
        }}
        onClick={() => !open && show(true)}
        onKeyDown={key}
        onBlur={() => setOpen(false)}
      />
      {shown && (
        <List
          id={list}
          at={input}
          options={fits}
          active={active}
          chosen={value}
          setActive={setActive}
          pick={pick}
          close={() => setOpen(false)}
        />
      )}
    </span>
  );
}

/** One of a few short options, all in view. An option with an icon shows only that, and its name in a tip. */
export function MultiSwitch({
  label,
  labelledby,
  value,
  options,
  onChange,
}: {
  label?: string;
  labelledby?: string;
  value: string;
  options: Option[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="switch" role="group" aria-label={label} aria-labelledby={labelledby}>
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          className={o.icon ? 'icon' : undefined}
          aria-label={o.icon ? o.label : undefined}
          data-tip={o.icon ? o.label : undefined}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.icon ?? o.label}
        </button>
      ))}
    </div>
  );
}

/** A field with its name above it. */
export const Field = ({ id, label, children }: { id: string; label: string; children: ReactNode }) => (
  <div className="field">
    <label htmlFor={id}>{label}</label>
    {children}
  </div>
);
