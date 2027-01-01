import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { App } from '../app';
import { colorOf, modeOf } from '../model/modes';
import { plural } from '../model/words';
import type { OsmRelation } from '../osm/types';
import { ends, shown } from './lang';
import { ModeIcon } from './ModeIcon';
import { token } from './tokens';

export const useApp = (app: App) => useSyncExternalStore(app.subscribe, app.snapshot);

const lum = (hex: string) => {
  const h = hex.length === 4 ? [...hex.slice(1)].map(c => c + c).join('') : hex.slice(1);
  const [r, g, b] = [0, 2, 4].map(i => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const inkOn = (hex: string) => token(lum(hex) > 0.3 ? '--uui-neutral-80' : '--uui-neutral-0');
/** `plain` leaves out the tip, where the whole button has one. */
export function Badge({ r, plain }: { r: OsmRelation; plain?: boolean }) {
  const c = colorOf(r.tags);
  return (
    <span
      className="badge"
      style={{
        background: c,
        color: inkOn(c),
        boxShadow: lum(c) > 0.85 ? 'inset 0 0 0 1px var(--app-badge-border)' : undefined,
      }}
      data-tip={plain ? undefined : modeOf(r.tags).label}
      data-mode={modeOf(r.tags).id}
    >
      <ModeIcon mode={modeOf(r.tags).id} />
      <span>{r.tags?.ref || '–'}</span>
    </span>
  );
}
export const routeTitle = (r: OsmRelation) => {
  const t = r.tags ?? {};
  return ends(t) ?? (shown(t, 'name') || (r.id > 0 ? `Relation ${r.id}` : 'New route'));
};
export function Modal({
  title,
  onClose,
  children,
  foot,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  foot?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    d.querySelector<HTMLElement>('[data-first]')?.focus();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button className="quiet icon" onClick={onClose} aria-label="Close">
          {CROSS}
        </button>
      </header>
      <div className="modal-body">{children}</div>
      {foot && <footer>{foot}</footer>}
    </dialog>
  );
}
/** A menu under its button. It closes with Escape, and with a click anywhere else. */
export function useMenu() {
  const [open, setOpen] = useState(false),
    menu = useRef<HTMLDivElement>(null),
    button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => {
        const t = e.target as Node;
        if (!menu.current?.contains(t) && !button.current?.contains(t)) setOpen(false);
      },
      esc = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setOpen(false);
          button.current?.focus();
        }
      };
    window.addEventListener('pointerdown', out, true);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', out, true);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);
  return { open, menu, button, close: () => setOpen(false), toggle: () => setOpen(!open) };
}
/** The only sign of loading in the app. */
export const Spinner = () => <i className="spinner" aria-hidden="true" />;
export const Chevron = ({ up }: { up: boolean }) => (
  <svg className="chev" viewBox="0 0 12 12" aria-hidden="true">
    <path d={up ? 'M3 7.500l3-3 3 3' : 'M3 4.500l3 3 3-3'} />
  </svg>
);
export const icon = (d: string, size = 20) => (
  <svg
    viewBox={`0 0 ${size} ${size}`}
    width="18"
    height="18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.7"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={d} />
  </svg>
);
export const CROSS = icon('M5.500 5.500l9 9M14.500 5.500l-9 9'),
  REFRESH = icon('M16 10.500a6 6 0 1 1-1.700-4.700L16.500 8M16.500 3.500V8H12'),
  UP = icon('M10 16V4.500M5.500 9L10 4.500 14.500 9'),
  DOWN = icon('M10 4v11.500M5.500 11l4.500 4.500 4.500-4.500');
const BACKSPACE = icon('M7 5h9.500v10H7L2.500 10zM9.500 8l4 4M13.500 8l-4 4'),
  SHIFT = icon('M10 3.500l-6.500 7H7V16h6v-5.500h3.500z');
/** A key to press. */
export const Key = ({ name, children }: { name?: 'Backspace' | 'Shift'; children?: ReactNode }) => (
  <kbd aria-label={name && !children ? name : undefined}>
    {name === 'Backspace' ? BACKSPACE : name === 'Shift' && SHIFT}
    {children}
  </kbd>
);
/** Starts a new route, at the stop or road when one is given. */
export const NewRoute = ({
  app,
  from,
  autoFocus,
}: {
  app: App;
  from?: Parameters<App['newRoute']>[0];
  autoFocus?: boolean;
}) => (
  <button
    className="main new-route"
    autoFocus={autoFocus}
    data-tip="Create new route"
    data-key="Shift + N"
    onClick={() => app.newRoute(from)}
  >
    Create new route
  </button>
);
export const HELP = icon(
  'M17.500 10a7.500 7.500 0 1 1-15 0 7.500 7.500 0 0 1 15 0ZM7.900 7.900a2.100 2.100 0 1 1 3.100 1.850c-.7.400-1 .8-1 1.550M10 13.900v.01',
);
export const INFO = icon('M17.500 10a7.500 7.500 0 1 1-15 0 7.500 7.500 0 0 1 15 0ZM10 9.500V14M10 6.300v.01'),
  WRONG = icon('M17.500 10a7.500 7.500 0 1 1-15 0 7.500 7.500 0 0 1 15 0ZM10 6v4.500M10 13.700v.01'),
  MAYBE = icon('M10 3l7.800 13.500H2.200zM10 8.200v3.800M10 14.200v.01');
/** The sign at the start of a message. */
export const Sign = ({ of }: { of: 'info' | 'maybe' | 'error' }) => (
  <span className={'sign of-' + of} aria-hidden="true">
    {of === 'info' ? INFO : of === 'maybe' ? MAYBE : WRONG}
  </span>
);
/** Something that stays true until it is dealt with, inside a window. */
export const Alert = ({ of, children }: { of: 'info' | 'maybe' | 'error'; children: ReactNode }) => (
  <div className={'note alert' + (of === 'error' ? ' bad' : of === 'maybe' ? ' warn' : '')}>
    <Sign of={of} />
    <div>{children}</div>
  </div>
);
export const count = (n: number, one: string, many = one + 's') => `${n.toLocaleString()} ${plural(n, one, many)}`;
