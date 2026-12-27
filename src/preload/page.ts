import { ipcRenderer, webFrame } from 'electron';
import type { PageRules } from '../main/blocker.ts';
import type { Outfit } from '../main/styles.ts';
import { applyRule, type ElementRule } from './element-rules.ts';
import { strongStyle } from './own-style.ts';
import { watchScrolling } from './scrolling.ts';
import { watchSwiping } from './swiping.ts';

const pause = 40;
const rulePause = 250;

function protect(rules: PageRules): void {
  const hide = (selectors: string[]) => {
    if (selectors.length) webFrame.insertCSS(selectors.map((selector) => `${selector}{display:none!important}`).join('\n'), { cssOrigin: 'user' });
  };
  if (rules.script) void webFrame.executeJavaScript(`(()=>{const scriptletGlobals={};${rules.script}\n})()`).catch(() => undefined);
  hide(rules.hide);

  const parsed = rules.procedural.map((rule) => JSON.parse(rule) as ElementRule);
  const isPlainStyle = ({ selector, action }: ElementRule) => selector.length === 1 && selector[0]!.type === 'css-selector' && action?.type === 'style';
  const styles = parsed.filter(isPlainStyle).map(({ selector, action }) => `${selector[0]!.arg}{${action!.arg}}`);
  if (styles.length) webFrame.insertCSS(styles.join('\n'), { cssOrigin: 'user' });
  const elementRules = parsed.filter((rule) => !isPlainStyle(rule));
  let ruleTimer = 0;
  const applyRules = () => {
    ruleTimer = 0;
    for (const rule of elementRules) applyRule(rule);
  };

  const seen = new WeakSet<Element>();
  const known = { classes: new Set<string>(), ids: new Set<string>() };
  let fresh: { classes: string[]; ids: string[] } = { classes: [], ids: [] };
  let timer = 0;
  const ask = async () => {
    timer = 0;
    const { classes, ids } = fresh;
    fresh = { classes: [], ids: [] };
    hide((await ipcRenderer.invoke('page-names', classes, ids, rules.exceptions)) as string[]);
  };
  const remember = (kind: 'classes' | 'ids', name: string) => {
    if (!name || known[kind].has(name)) return;
    known[kind].add(name);
    fresh[kind].push(name);
  };
  const read = (element: Element) => {
    remember('ids', element.getAttribute('id') ?? '');
    for (const name of element.classList) remember('classes', name);
  };
  const visit = (root: Element) => {
    if (seen.has(root)) return;
    for (const element of [root, ...root.querySelectorAll('*')]) {
      seen.add(element);
      read(element);
    }
  };

  new MutationObserver((changes) => {
    if (!rules.generichide) {
      for (const { type, target, addedNodes } of changes) {
        if (type === 'attributes') read(target as Element);
        else for (const node of addedNodes) if (node instanceof Element) visit(node);
      }
      if (!timer && (fresh.classes.length || fresh.ids.length)) timer = window.setTimeout(ask, pause);
    }
    if (elementRules.length) ruleTimer ||= window.setTimeout(applyRules, rulePause);
  }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'id'] });
}

let worn: string | undefined;

function dress(outfit: Outfit | null): void {
  const last = worn;
  const css = [...(outfit?.hidden ?? []).map((selector) => `${selector}{display:none!important}`), ...(outfit?.style ? [strongStyle(outfit.style)] : [])].join('\n');
  worn = css ? webFrame.insertCSS(css, { cssOrigin: 'user' }) : undefined;
  if (last) webFrame.removeInsertedCSS(last);
}

function glanceOnClick(event: MouseEvent): void {
  if (!event.isTrusted || event.button !== 0 || !event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) return;
  const link = event.composedPath().find((element) => element instanceof HTMLAnchorElement);
  if (!link || !/^https?:$/.test(link.protocol)) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  ipcRenderer.send('glance', link.href);
}

ipcRenderer.on('page:run', ({ ports: [port] }, { world, code, isAsked }: { world: number; code: string; isAsked: boolean }) => {
  webFrame.executeJavaScriptInIsolatedWorld(world, [{ code }], isAsked).then((result) => port!.postMessage(result), () => port!.postMessage(false));
});

for (const [name, isFloating] of [['enterpictureinpicture', true], ['leavepictureinpicture', false]] as const) {
  addEventListener(name, ({ isTrusted }) => isTrusted && ipcRenderer.send('page:floating', isFloating), { capture: true });
}

if (parent === window) {
  const wear = () => dress(ipcRenderer.sendSync('page:outfit') as Outfit | null);
  ipcRenderer.on('page:outfit', wear);
  wear();
}

if (/^https?:$/.test(location.protocol)) {
  addEventListener('click', glanceOnClick, { capture: true });
  watchScrolling();
  watchSwiping();
  const rules = ipcRenderer.sendSync('page-rules', location.href.slice(0, 4096)) as PageRules | null;
  if (rules) protect(rules);
}
