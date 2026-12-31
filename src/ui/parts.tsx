import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { App } from '../app';
import { colorOf, modeOf } from '../model/modes';
import { ModeIcon } from './ModeIcon';
import { ends, shown } from './lang';
import type { OsmRelation } from '../osm/types';
import { token } from './tokens';

export const useApp = (app: App) => useSyncExternalStore(app.subscribe, app.snapshot);

const lum = (hex: string) => {
  const h = hex.length === 4 ? [...hex.slice(1)].map(c => c + c).join('') : hex.slice(1);
  const [r, g, b] = [0, 2, 4].map(i => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const inkOn = (hex: string) => token(lum(hex) > 0.3 ? '--uui-neutral-80' : '--uui-neutral-0');
export function Badge({ r }: { r: OsmRelation }) {
  const c = colorOf(r.tags);
  return <span className="badge" style={{ background: c, color: inkOn(c), boxShadow: lum(c) > 0.85 ? 'inset 0 0 0 1px var(--app-badge-border)' : undefined }} data-tip={modeOf(r.tags).label} data-mode={modeOf(r.tags).id}><ModeIcon mode={modeOf(r.tags).id} /><span>{r.tags?.ref || '–'}</span></span>;
}
export const routeTitle = (r: OsmRelation) => {
  const t = r.tags ?? {};
  return ends(t) ?? (shown(t, 'name') || (r.id > 0 ? `Relation ${r.id}` : 'New route'));
};
export function Modal({ title, onClose, children, foot, wide, side }: { side?: boolean; title: string; onClose: () => void; children: ReactNode; foot?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; d.showModal(); d.querySelector<HTMLElement>('[data-first]')?.focus(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'wide' : side ? 'side' : ''} onCancel={e => { e.preventDefault(); onClose(); }}>
      <header><h2>{title}</h2><button className="quiet" onClick={onClose} aria-label="Close">✕</button></header>
      <div className="modal-body">{children}</div>
      {foot && <footer>{foot}</footer>}
    </dialog>
  );
}
/** A menu under its button. It closes with Escape, and with a click anywhere else. */
export function useMenu() {
  const [open, setOpen] = useState(false), menu = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => { const t = e.target as Node; if (!menu.current?.contains(t) && !button.current?.contains(t)) setOpen(false); }, esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    window.addEventListener('pointerdown', out, true); window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('pointerdown', out, true); window.removeEventListener('keydown', esc); };
  }, [open]);
  return { open, menu, button, close: () => setOpen(false), toggle: () => setOpen(!open) };
}
/** The only sign of loading in the app. */
export const Spinner = () => <i className="spinner" aria-hidden="true" />;
export const Chevron = ({ up }: { up: boolean }) => <svg className="chev" viewBox="0 0 12 12" aria-hidden="true"><path d={up ? 'M3 7.500l3-3 3 3' : 'M3 4.500l3 3 3-3'} /></svg>;
export const icon = (d: string, size = 20) => <svg viewBox={`0 0 ${size} ${size}`} width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
export const count = (n: number, one: string, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
