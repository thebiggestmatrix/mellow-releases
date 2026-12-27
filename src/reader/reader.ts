import { Readability } from '@mozilla/readability';

type Look = { background: string; text: string; accent: string; isDark: boolean };
type World = { mellowReader?: { root: ShadowRoot; paint(look: Look): void; close(): void } };

const world = globalThis as World;
const fewestLetters = 250;
const kept = new Set(['A', 'ABBR', 'ARTICLE', 'B', 'BLOCKQUOTE', 'BR', 'CAPTION', 'CITE', 'CODE', 'DD', 'DEL', 'DFN', 'DIV', 'DL', 'DT', 'EM', 'FIGCAPTION', 'FIGURE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR', 'I', 'IMG', 'INS', 'KBD', 'LI', 'MARK', 'OL', 'P', 'PRE', 'Q', 'S', 'SAMP', 'SECTION', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TABLE', 'TBODY', 'TD', 'TFOOT', 'TH', 'THEAD', 'TIME', 'TR', 'U', 'UL', 'VAR']);
const dropped = new Set(['AUDIO', 'BUTTON', 'CANVAS', 'EMBED', 'FORM', 'IFRAME', 'INPUT', 'MATH', 'NOSCRIPT', 'OBJECT', 'SCRIPT', 'SELECT', 'STYLE', 'SVG', 'TEMPLATE', 'TEXTAREA', 'VIDEO']);
const plain = ['alt', 'colspan', 'dir', 'id', 'lang', 'rowspan', 'start', 'title'];
const addresses = { href: /^(https?|mailto):/i, src: /^(https?:|data:image\/)/i };

const styles = `
  :host { all: initial !important; display: block !important; max-width: 68ch !important; margin: 0 auto !important; padding: 56px 24px 96px !important; overflow-wrap: break-word !important; color: inherit !important; color-scheme: inherit !important; font: 19px/1.65 system-ui, sans-serif !important; }
  h1, h2, h3, h4, h5, h6 { margin: 1.6em 0 0.5em; line-height: 1.25; }
  .title { margin: 0 0 0.4em; font-size: 2em; }
  .source { margin: 0 0 2em; font-size: 0.85em; }
  p, ul, ol, dl, figure, table, pre { margin: 0 0 1.1em; }
  a { color: inherit; text-decoration-color: var(--accent); text-decoration-thickness: 2px; text-underline-offset: 3px; }
  a:focus-visible { outline: 2px solid; outline-offset: 2px; }
  img { max-width: 100%; height: auto; border-radius: 8px; }
  figcaption { font-size: 0.85em; }
  blockquote { margin: 0 0 1.1em; padding-left: 1em; border-left: 3px solid var(--accent); }
  pre { padding: 14px; border-radius: 8px; background: color-mix(in srgb, currentColor 8%, transparent); }
  code, kbd, samp, pre { font-family: ui-monospace, Consolas, monospace; font-size: 0.9em; }
  pre, .wide { overflow-x: auto; }
  td, th { padding: 6px 10px; border: 1px solid color-mix(in srgb, currentColor 25%, transparent); text-align: start; }
  table { border-collapse: collapse; }
`;

function copy(source: Node, target: Node): void {
  for (const node of source.childNodes) {
    if (node instanceof Text) target.appendChild(new Text(node.data));
    if (!(node instanceof Element) || dropped.has(node.tagName.toUpperCase())) continue;
    if (!kept.has(node.tagName)) {
      copy(node, target);
      continue;
    }
    const element = document.createElement(node.tagName);
    for (const name of plain) if (node.hasAttribute(name)) element.setAttribute(name, node.getAttribute(name)!);
    for (const [name, allowed] of Object.entries(addresses)) {
      const url = URL.parse(node.getAttribute(name) ?? '', document.baseURI)?.href ?? '';
      if (node.hasAttribute(name) && allowed.test(url)) element.setAttribute(name, url);
    }
    copy(node, element);
    if (element instanceof HTMLTableElement) {
      const wide = document.createElement('div');
      wide.className = 'wide';
      wide.append(element);
      target.appendChild(wide);
    } else target.appendChild(element);
  }
}

export async function open(look: Look): Promise<boolean> {
  if (document.readyState === 'loading') await new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
  world.mellowReader?.close();
  const article = new Readability<Element>(document.cloneNode(true) as Document, { serializer: (node) => node as Element, charThreshold: fewestLetters }).parse();
  if (!article?.content || (article.textContent ?? '').trim().length < fewestLetters) return false;

  const dialog = document.createElement('dialog');
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'closed' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(styles);
  root.adoptedStyleSheets = [sheet];
  const title = document.createElement('h1');
  title.className = 'title';
  title.textContent = article.title || document.title;
  const source = document.createElement('p');
  source.className = 'source';
  source.textContent = [article.byline, article.siteName || location.host].filter(Boolean).join(', ');
  root.append(title, source);
  copy(article.content, root);
  host.lang = article.lang ?? '';
  host.dir = article.dir ?? '';
  root.addEventListener('click', (event) => {
    const link = (event.target as Element).closest('a');
    if (!link?.hash || link.href.split('#')[0] !== location.href.split('#')[0]) return;
    event.preventDefault();
    root.getElementById(decodeURIComponent(link.hash.slice(1)))?.scrollIntoView();
  });

  const force = (style: Record<string, string>) => {
    for (const [name, value] of Object.entries(style)) dialog.style.setProperty(name, value, 'important');
  };
  const paint = ({ background, text, accent, isDark }: Look) => force({ background, color: text, '--accent': accent, 'color-scheme': isDark ? 'dark' : 'light' });
  force({ all: 'initial', display: 'block', position: 'fixed', inset: '0', width: '100%', height: '100%', 'max-width': 'none', 'max-height': 'none', margin: '0', padding: '0', border: '0', outline: '0', 'box-sizing': 'border-box', overflow: 'hidden auto', visibility: 'visible', opacity: '1' });
  paint(look);
  dialog.tabIndex = -1;
  dialog.append(host);
  const page = document.documentElement;
  const { overflow } = page.style;
  page.style.setProperty('overflow', 'hidden', 'important');
  page.append(dialog);
  dialog.showModal();
  dialog.focus();
  world.mellowReader = { root, paint, close: () => {
    dialog.remove();
    page.style.overflow = overflow;
    world.mellowReader = undefined;
  } };
  return true;
}
