import type { ReactNode } from 'react';

// Drawn on a 12 by 12 grid in one colour; holes let the badge show through, so they stay readable when tiny.
const front =
  'M3 1h6a1.5 1.5 0 0 1 1.5 1.5V9a1 1 0 0 1-1 1v1.5H7.7V10H4.3v1.5H2.5V10a1 1 0 0 1-1-1V2.5A1.5 1.5 0 0 1 3 1zM3 3v3h6V3zM3.8 7.4a.8.8 0 1 0 0 1.6.8.8 0 0 0 0-1.6zM8.2 7.4a.8.8 0 1 0 0 1.6.8.8 0 0 0 0-1.6z';
const railFront =
  'M3.5 2.5h5A1.5 1.5 0 0 1 10 4v4a1.5 1.5 0 0 1-1.5 1.5L9.7 12H8.2l-.6-1.2H4.4L3.8 12H2.3l1.2-2.5A1.5 1.5 0 0 1 2 8V4a1.5 1.5 0 0 1 1.5-1.5zM3.4 4v2.2h5.2V4zM6 7a.8.8 0 1 0 0 1.6A.8.8 0 0 0 6 7z';
const van =
  'M1 3h7l3 3v3H9.9a1.5 1.5 0 0 1-2.8 0H4.9a1.5 1.5 0 0 1-2.8 0H1zM2.2 4.2V6h2V4.2zM5.2 4.2V6h2V4.2zM8.2 4.6V6h1.4z';
const solid = (d: string) => <path fillRule="evenodd" d={d} />;
const line = (d: string, w = 1.3) => (
  <path d={d} fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />
);
const ICONS: Record<string, ReactNode> = {
  bus: solid(front),
  trolleybus: (
    <>
      <g transform="translate(1.2 2.6) scale(.8 .78)">{solid(front)}</g>
      {line('M4.6 3 3 .7M7.4 3 9 .7', 1)}
    </>
  ),
  minibus: solid(van),
  share_taxi: (
    <>
      <g transform="translate(0 1.6)">{solid(van)}</g>
      <path d="M3 1h4v2.2H3z" />
    </>
  ),
  coach: solid('M1 2.5h9.5l.7 3.5v3h-1.4a1.4 1.4 0 0 1-2.6 0H4.8a1.4 1.4 0 0 1-2.6 0H1zM2 3.7v1.9h7.9l-.4-1.9z'),
  tram: (
    <>
      {solid(railFront)}
      {line('M3.5.6h5M6 .8v1.6', 1.1)}
    </>
  ),
  light_rail: (
    <>
      {solid(railFront)}
      {line('M4 1.6 6 .5l2 1.1', 1)}
    </>
  ),
  subway: line('M1.6 10V2.4L6 8l4.4-5.6V10', 1.9),
  train: solid(
    'M4 .5h4A2.5 2.5 0 0 1 10.500 3v4.500A1.800 1.800 0 0 1 8.700 9.300L10 11.500H8.300L7.600 10.300H4.400L3.700 11.500H2L3.300 9.300A1.800 1.800 0 0 1 1.500 7.500V3A2.500 2.500 0 0 1 4 .5zM3 2.800V5h2.500V2.800zM6.500 2.800V5H9V2.800zM3.800 6.500a.8.8 0 1 0 0 1.600.8.8 0 0 0 0-1.600zM8.200 6.500a.8.8 0 1 0 0 1.600.8.8 0 0 0 0-1.600z',
  ),
  monorail: (
    <>
      <g transform="translate(1.2 0) scale(.8)">{solid(railFront)}</g>
      {line('M1 11.200h10M6 9v2', 1.3)}
    </>
  ),
  funicular: (
    <>
      {line('M1 11 11 5')}
      {solid('M2 4.200 8.500.4v5L2 9.200zM3.200 5v1.700l1.500-.9V4.100zM5.800 3.500v1.700l1.500-.9V2.600z')}
    </>
  ),
  aerialway: (
    <>
      {line('M.8 2.600 11.200.8M6 1.800V4.500', 1.1)}
      {solid(
        'M3 4.500h6A1.200 1.200 0 0 1 10.200 5.700V10A1.200 1.200 0 0 1 9 11.200H3A1.200 1.200 0 0 1 1.800 10V5.700A1.200 1.200 0 0 1 3 4.500zM3 5.900v2.200h2.400V5.900zM6.600 5.900v2.200H9V5.900z',
      )}
    </>
  ),
  ferry: (
    <>
      {solid(
        'M4.800.8h2.400v1.700H9V5l1.800.6L9.700 9H2.300L1.200 5.600 3 5V2.500h1.800zM4.200 3.700v.9L6 4l1.800.6v-.9z',
      )}
      {line('M1 11c1 0 1-.8 2.500-.8S5 11 6 11s1-.8 2.500-.8S10 11 11 11', 1)}
    </>
  ),
  other: line('M2 10V6a2.500 2.500 0 0 1 5 0 1.500 1.500 0 0 0 3 0V2', 1.6),
};
export const ModeIcon = ({ mode }: { mode: string }) => (
  <svg className="mode-icon" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
    {ICONS[mode] ?? ICONS.other}
  </svg>
);
