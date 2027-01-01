import { useEffect, useRef, useState } from 'react';
import type { App } from '../app';
import { ESRI, ESRI_LAYER, type Layer, layersAt } from '../model/layers';
import { Chevron, Spinner } from './parts';

/** The backgrounds to choose from, beside their button on the map: the two that are always there, and what the index has for this place. */
export function LayersMenu({ app }: { app: App }) {
  const el = useRef<HTMLDivElement>(null),
    [all, setAll] = useState(false),
    close = () => app.set({ layersOpen: false });
  const button = () => document.querySelector<HTMLElement>('.sat button');
  useEffect(() => {
    app.readLayers();
    el.current?.querySelector<HTMLElement>('[aria-pressed=true]')?.focus({ preventScroll: true });
    const out = (e: Event) => {
        const t = e.target as Node;
        if (!el.current?.contains(t) && !button()?.contains(t)) close();
      },
      esc = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          close();
          button()?.focus();
        }
      };
    window.addEventListener('pointerdown', out, true);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', out, true);
      window.removeEventListener('keydown', esc);
    };
  }, []);
  const { here, more } = Array.isArray(app.layers) ? layersAt(app.layers, app.centre) : { here: [], more: [] },
    now = app.layer?.id ?? null,
    next = app.otherLayer?.id ?? null;
  const row = (l: Layer | null) => (
    <button key={l?.id ?? 'osm'} aria-pressed={now === (l?.id ?? null)} onClick={() => app.setLayer(l)}>
      <span>{l?.name ?? 'OpenStreetMap'}</span>
      {app.trying !== null && app.trying === l?.id ? (
        <Spinner />
      ) : l?.year && !l.name.includes(String(l.year)) ? (
        <small>{l.year}</small>
      ) : (
        next === (l?.id ?? null) && now !== next && <kbd aria-hidden="true">I</kbd>
      )}
    </button>
  );
  return (
    <div className="more layers" role="group" aria-label="Background" ref={el}>
      {row(null)}
      {row(ESRI_LAYER)}
      {/* The one in use stays in view, also when it is not among those of this place any more. */}
      {app.layer && now !== ESRI && ![...here, ...(all ? more : [])].some(l => l.id === now) && row(app.layer)}
      {here.length > 0 && (
        <>
          <hr />
          {here.map(row)}
        </>
      )}
      {app.layers === 'reading' && (
        <p role="status">
          <Spinner />
          Looking for layers of this place
        </p>
      )}
      {app.layers === 'failed' && (
        <p>
          The list of layers could not be read.{' '}
          <button className="link" onClick={() => app.readLayers()}>
            Try again
          </button>
        </p>
      )}
      {more.length > 0 && (
        <>
          <hr />
          <button aria-expanded={all} onClick={() => setAll(!all)}>
            <span>More</span>
            <Chevron up={all} />
          </button>
          {all && more.map(row)}
        </>
      )}
    </div>
  );
}
