type Step = { type: string; arg: string };
export type ElementRule = { selector: Step[]; action?: { type: string; arg?: string } };

function matcher(pattern: string, isWhole = false): (text: string) => boolean {
  const expression = pattern.match(/^\/(.+)\/([imsu]*)$/s);
  if (!expression) return (text) => (isWhole ? text === pattern : text.includes(pattern));
  const regex = new RegExp(expression[1]!, expression[2]);
  return (text) => regex.test(text);
}

function matchesStyle(element: Element, declaration: string, pseudo?: string): boolean {
  const colon = declaration.indexOf(':');
  return matcher(declaration.slice(colon + 1).trim(), true)(getComputedStyle(element, pseudo).getPropertyValue(declaration.slice(0, colon).trim()));
}

function matchesAttribute(element: Element, pattern: string): boolean {
  const [, name = '', value = '/^/'] = pattern.match(/^"?(.+?)"?(?:="?(.*?)"?)?$/s) ?? [];
  const isName = matcher(name, true);
  const isValue = matcher(value, true);
  return [...element.attributes].some((attribute) => isName(attribute.name) && isValue(attribute.value));
}

function select(element: Element, selector: string): Element[] {
  const [combinator, rest] = [selector.trimStart()[0], selector.trimStart().slice(1).trim()];
  if (combinator === '+') return element.nextElementSibling?.matches(rest) ? [element.nextElementSibling] : [];
  if (combinator === '~') {
    const siblings = [...(element.parentElement?.children ?? [])];
    return siblings.slice(siblings.indexOf(element) + 1).filter((sibling) => sibling.matches(rest));
  }
  if (combinator === '>' || selector.startsWith(' ')) return [...element.querySelectorAll(`:scope ${selector}`)];
  return element.matches(selector) ? [element] : [];
}

function climb(element: Element, target: string): Element[] {
  let found: Element | null = element;
  if (/^\d+$/.test(target)) for (let steps = Number(target); steps && found; steps--) found = found.parentElement;
  else found = element.parentElement?.closest(target) ?? null;
  return found ? [found] : [];
}

function evaluate(root: Node, path: string): Element[] {
  const result = document.evaluate(path, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE);
  return Array.from({ length: result.snapshotLength }, (_, index) => result.snapshotItem(index)).filter((node) => node instanceof Element);
}

const steps: Record<string, (element: Element, arg: string) => Element[] | boolean> = {
  'css-selector': select,
  'has-text': (element, arg) => matcher(arg)(element.textContent ?? ''),
  'matches-attr': matchesAttribute,
  'matches-css': (element, arg) => matchesStyle(element, arg),
  'matches-css-before': (element, arg) => matchesStyle(element, arg, '::before'),
  'matches-css-after': (element, arg) => matchesStyle(element, arg, '::after'),
  'min-text-length': (element, arg) => (element.textContent ?? '').length >= Number(arg),
  upward: climb,
  xpath: evaluate,
};

export function findElements(selector: Step[]): Element[] {
  const isPath = ({ type }: Step) => type === 'matches-path';
  if (!selector.filter(isPath).every(({ arg }) => matcher(arg)(location.pathname + location.search))) return [];
  let [first, ...rest] = selector.filter((step) => !isPath(step));
  if (!first) return [];
  let found: Element[];
  if (first.type === 'css-selector') found = [...document.querySelectorAll(first.arg)];
  else if (first.type === 'xpath') found = evaluate(document, first.arg);
  else [found, rest] = [[...document.querySelectorAll('*')], [first, ...rest]];
  for (const { type, arg } of rest) {
    const step = steps[type];
    if (!step) return [];
    found = found.flatMap((element) => {
      const result = step(element, arg);
      return typeof result === 'boolean' ? (result ? [element] : []) : result;
    });
  }
  return [...new Set(found)];
}

export function applyRule({ selector, action }: ElementRule): void {
  let found: Element[];
  try {
    found = findElements(selector);
  } catch {
    return;
  }
  for (const element of found) {
    const { type, arg = '' } = action ?? { type: 'hide' };
    if (type === 'remove') element.remove();
    else if (type === 'remove-attr') element.removeAttribute(arg);
    else if (type === 'remove-class') element.classList.remove(arg);
    else if (element instanceof HTMLElement || element instanceof SVGElement) {
      const style = type === 'style' ? arg : 'display:none!important';
      if (!element.style.cssText.endsWith(style)) element.style.cssText += `;${style}`;
    }
  }
}
