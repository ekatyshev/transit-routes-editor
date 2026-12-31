import './tokens.css';

const known = new Map<string, string>();
/** The value of a colour from tokens.css, for the map and pictures drawn here, which cannot use the name itself. */
export function token(name: `--${string}`): string {
  let v = known.get(name);
  if (!v) {
    v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    if (!v) throw new Error(`There is no colour ${name} in tokens.css`);
    known.set(name, v);
  }
  return v;
}
