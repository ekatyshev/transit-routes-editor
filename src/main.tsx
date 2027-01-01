import '@fontsource-variable/overpass';
import 'maplibre-gl/dist/maplibre-gl.css';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import { DemoBackend } from './demo/backend';
import { buildTown } from './demo/town';
import { readLink, withoutLink } from './osm/link';
import './ui/style.css';
import { Shell } from './ui/Shell';

const demo = import.meta.env.VITE_DEMO === '1' || new URLSearchParams(location.search).has('demo');
const app = new App(
  demo ? new DemoBackend(buildTown(), { name: 'Null Island', id: 1 }) : undefined,
  readLink(location.search),
);
// A link is followed once. Loading the page again then shows what was worked on.
const rest = withoutLink(location.search);
if (rest !== location.search) history.replaceState(null, '', location.pathname + rest + location.hash);
if (import.meta.env.DEV || demo) (window as any).app = app;
createRoot(document.getElementById('root')!).render(<Shell app={app} demo={demo} />);
