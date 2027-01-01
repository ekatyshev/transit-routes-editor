import { Fragment, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type Block, blocks, type Inline } from '../model/markdown';
import { Chevron } from './parts';

// The pages of docs/manual as they are, with their pictures. Loaded only when Help is opened.
const PAGES = import.meta.glob<string>('../../docs/manual/*.md', { query: '?raw', import: 'default', eager: true });
const PICTURES = import.meta.glob<string>('../../docs/manual/images/*.png', {
  query: '?url',
  import: 'default',
  eager: true,
});
const START = 'README.md';

/** The user manual, one page at a time. The table of hotkeys has a tab of its own in this window, so links to it lead there. */
export default function Manual({ toHotkeys }: { toHotkeys: () => void }) {
  const [{ page, at }, go] = useState({ page: START, at: '' }),
    box = useRef<HTMLDivElement>(null),
    first = useRef(true);
  const list = useMemo(() => blocks(PAGES[`../../docs/manual/${page}`]), [page]);
  useLayoutEffect(() => {
    const scroll = box.current!.closest('.modal-body')!,
      to = at && box.current!.querySelector(`[id="manual-${at}"]`);
    if (to) to.scrollIntoView();
    else scroll.scrollTop = 0;
  }, [page, at]);
  // For a reader that follows the focus, a new page begins at its title.
  useEffect(() => {
    if (first.current) first.current = false;
    else box.current!.querySelector<HTMLElement>('h3')?.focus({ preventScroll: true });
  }, [page]);
  const follow = (to: string) => {
    const [file, hash = ''] = to.split('#');
    if (file === 'hotkeys.md') toHotkeys();
    else go({ page: file || page, at: hash });
  };
  const words = (l: Inline[]): ReactNode =>
    l.map((x, i) =>
      typeof x === 'string' ? (
        <Fragment key={i}>{x}</Fragment>
      ) : 'code' in x ? (
        <code key={i}>{x.code}</code>
      ) : 'bold' in x ? (
        <b key={i}>{words(x.bold)}</b>
      ) : /^https:/.test(x.link) ? (
        <a key={i} href={x.link} target="_blank" rel="noreferrer">
          {words(x.text)}
        </a>
      ) : (
        <button key={i} type="button" className="link" onClick={() => follow(x.link)}>
          {words(x.text)}
        </button>
      ),
    );
  const show = (b: Block, i: number): ReactNode => {
    switch (b.kind) {
      case 'heading': {
        const T = b.level === 1 ? 'h3' : b.level === 2 ? 'h4' : 'h5';
        return (
          <T key={i} id={`manual-${b.id}`} tabIndex={-1}>
            {words(b.text)}
          </T>
        );
      }
      case 'text':
        return <p key={i}>{words(b.text)}</p>;
      case 'image':
        return <img key={i} src={PICTURES[`../../docs/manual/${b.src}`]} alt={b.alt} loading="lazy" />;
      case 'table':
        return (
          <table key={i}>
            <thead>
              <tr>
                {b.head.map((c, k) => (
                  <th key={k}>{words(c)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r, k) => (
                <tr key={k}>
                  {r.map((c, n) => (
                    <td key={n}>{words(c)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        );
      case 'list': {
        const T = b.ordered ? 'ol' : 'ul';
        return (
          <T key={i}>
            {b.items.map((x, k) => (
              <li key={k}>
                {words(x.text)}
                {x.more.map(show)}
              </li>
            ))}
          </T>
        );
      }
    }
  };
  return (
    <div className="manual" ref={box}>
      {page !== START && (
        <button type="button" className="link back" onClick={() => go({ page: START, at: '' })}>
          <Chevron up={false} />
          Contents
        </button>
      )}
      {list.map(show)}
    </div>
  );
}
