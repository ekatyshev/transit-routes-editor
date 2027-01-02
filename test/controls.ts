import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseSync } from 'vite';

/** Something a user can press, fill in or do on the map: where it is in the code and what it says, and its hotkey. */
export interface Control {
  at: string;
  key?: string;
}
// What is pressed or filled in. The last four are our own, and take their words as a property.
const TAGS = new Set(['button', 'a', 'input', 'textarea', 'select', 'Tool', 'Picker', 'Suggest', 'MultiSwitch']);
/** Where clicks on the map, and keys without a button, are dealt with. What they call in the editor is an action too. */
const HANDLERS: Record<string, string[]> = {
  Shell: ['onPick', 'addStop', 'key'],
  Start: ['driveKey', 'loopKey'],
  keys: ['press'],
};
/** Calls that only look something up or tell something. */
const ASKS = /^app\.(ds\.\w+|say|loops\.stayTip|rerouting\.join)$/;
const DIR = 'src/ui';

type Node = { type: string; start: number; end: number; [k: string]: any };
const isNode = (x: unknown): x is Node => !!x && typeof (x as Node).type === 'string';
const inside = (n: Node): Node[] => Object.values(n).flat().filter(isNode);

/** The words of an expression as they stand in the code, with … for what is only known while the editor runs. */
function words(n: Node | null | undefined): string {
  switch (n?.type) {
    case undefined:
    case 'JSXSelfClosing':
    case 'JSXEmptyExpression':
      return '';
    case 'Literal':
      return typeof n!.value === 'string' ? n!.value : '';
    case 'JSXText':
      return n!.value;
    case 'TemplateLiteral':
      return n!.quasis.map((q: Node) => q.value.cooked).join('…');
    case 'JSXExpressionContainer':
      return words(n!.expression);
    case 'ConditionalExpression':
      return [words(n!.consequent), words(n!.alternate)].filter(x => x.trim() && x.trim() !== '…').join(' / ') || '…';
    case 'LogicalExpression':
      return words(n!.right);
    case 'BinaryExpression':
      return words(n!.left) + words(n!.right);
    case 'JSXElement':
    case 'JSXFragment':
      return n!.children.map(words).join('');
    default:
      return '…';
  }
}
/** A control whose words are only known while the editor runs is named by the functions it calls. */
const called = (code: string) =>
  [...new Set([...code.matchAll(/([\w.]+)\(/g)].map(m => `${m[1].replace(/^.*\.(?=\w+\.\w)/, '')}()`))].join(' ') ||
  code.replace(/[{}]/g, '');
/** Only words with a letter in them say what a control is for. */
const some = (s: string) => (/\p{L}/u.test(s) ? s.trim() : '');

export function controls(): Control[] {
  const out: Control[] = [];
  for (const file of readdirSync(DIR).filter(f => /\.tsx?$/.test(f))) {
    const code = readFileSync(join(DIR, file), 'utf8'),
      name = file.replace(/\.tsx?$/, ''),
      text = (n: Node) => code.slice(n.start, n.end),
      seen = new Map<string, number>();
    // The second one with the same words in the same file gets #2, so that none of them hides another.
    const add = (what: string, key?: string) => {
      const at = `${name}: ${what.replace(/\s+/g, ' ').trim()}`,
        n = (seen.get(at) ?? 0) + 1;
      seen.set(at, n);
      out.push({ at: n > 1 ? `${at} #${n}` : at, key });
    };
    const propsOf = (open: Node) =>
      new Map<string, Node | null>(
        open.attributes.filter((a: Node) => a.type === 'JSXAttribute').map((a: Node) => [a.name.name, a.value]),
      );
    /** A checkbox or field without words of its own has those of the label around it. */
    const around = (up: Node[]): string => {
      for (const p of [...up].reverse()) {
        if (/Function/.test(p.type)) return '';
        if (p.type !== 'JSXElement') continue;
        const tag = text(p.openingElement.name);
        if (tag === 'label') return some(words(p));
        if (tag === 'Field') return some(words(propsOf(p.openingElement).get('label')));
      }
      return '';
    };
    const walk = (n: Node, up: Node[]) => {
      if (n.type === 'JSXElement') {
        const open = n.openingElement,
          tag = text(open.name),
          props = propsOf(open),
          says = (p: string) => words(props.get(p)).split('\n')[0].trim();
        if (TAGS.has(tag)) {
          const label =
              [says('name'), words(n), says('aria-label'), says('label')].map(some).find(Boolean) ||
              around(up) ||
              [says('data-tip'), says('labelledby')].map(some).find(Boolean),
            does = ['onClick', 'onChange', 'href'].map(p => props.get(p)).find(Boolean);
          add(label || (does ? called(text(does)) : tag), says('data-key') || says('hotkey') || undefined);
        }
        for (const p of ['onDrop', 'onHold']) if (props.has(p)) add(`<${tag} ${p}>`);
        if (open.attributes.some((a: Node) => a.type === 'JSXSpreadAttribute' && /\bhold\b/.test(text(a))))
          add(`<${tag} held>`);
      }
      if (n.type === 'CallExpression' && text(n.callee) === 'item') add(words(n.arguments[0]));
      if (n.type === 'AssignmentExpression' && /\.onclick$/.test(text(n.left))) add(text(n.right));
      if (/^(VariableDeclarator|FunctionDeclaration)$/.test(n.type) && n.id && HANDLERS[name]?.includes(n.id.name)) {
        const handled = new Set<string>();
        const calls = (m: Node) => {
          if (m.type === 'CallExpression' && /^app(\.\w+)+$/.test(text(m.callee)) && !ASKS.test(text(m.callee)))
            handled.add(`${text(m.callee)}()`);
          for (const x of inside(m)) calls(x);
        };
        calls(n);
        for (const h of handled) add(h);
      }
      for (const x of inside(n)) walk(x, [...up, n]);
    };
    const { program, errors } = parseSync(file, code);
    if (errors.length) throw new Error(`${file} could not be read: ${errors[0].message}`);
    walk(program as unknown as Node, []);
  }
  return out;
}
