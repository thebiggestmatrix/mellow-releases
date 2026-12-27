export type Found = { selector: string; everywhere: boolean };

const longestName = 60;
const roundingError = 8;
const moods = /^(?:is|has)-|^(?:active|open|hover|focus|visible|show|shown|selected|loaded|lazyloaded)$/;
const isSteady = (name: string) => /^[A-Za-z_][\w-]*$/.test(name) && name.length <= longestName && !/\d{4}|[a-z]\d+[a-z]+\d/i.test(name) && !moods.test(name);

function nameOf(element: Element): { text: string; isOwn: boolean } | null {
  const tag = element.localName;
  if (!/^[a-z][\w-]*$/.test(tag)) return null;
  if (isSteady(element.id)) return { text: `${tag}#${element.id}`, isOwn: true };
  const classes = [...element.classList].filter(isSteady);
  return { text: [tag, ...classes].join('.'), isOwn: classes.length > 0 || tag.includes('-') };
}

export function describe(element: Element): Found | null {
  const { body, documentElement } = document;
  if (element === body || element === documentElement) return null;
  const isOnly = (selector: string) => {
    const found = document.querySelectorAll(selector);
    return found.length === 1 && found[0] === element;
  };
  let below = '';
  let isNamed = false;
  let isCounted = false;
  for (let node: Element | null = element; node && node !== documentElement; node = node.parentElement) {
    const name = nameOf(node);
    if (!name) return null;
    isNamed ||= name.isOwn;
    const short = `${node === body ? 'body' : name.text}${below}`;
    if (isOnly(short)) return { selector: short, everywhere: isNamed && !isCounted };
    if (node === body) return null;
    const brothers = [...(node.parentElement?.children ?? [])].filter((each) => each.localName === node!.localName);
    const isTwin = brothers.filter((each) => each.matches(name.text)).length > 1;
    isCounted ||= isTwin;
    const counted = `${name.text}${isTwin ? `:nth-of-type(${brothers.indexOf(node) + 1})` : ''}${below}`;
    if (isTwin && isOnly(counted)) return { selector: counted, everywhere: false };
    below = ` > ${counted}`;
  }
  return null;
}

let cover: HTMLElement | null = null;
let frame: HTMLElement;
let answer: ((found: Found | null) => void) | null = null;
const ready: Found[] = [];

function elementAt(x: number, y: number): Element | null {
  let found = document.elementsFromPoint(x, y).find((element) => element !== cover) ?? null;
  for (let parent = found?.parentElement; found && parent && parent !== document.body && parent !== document.documentElement; parent = parent.parentElement) {
    const [inner, outer] = [found.getBoundingClientRect(), parent.getBoundingClientRect()];
    if (Math.abs(outer.width - inner.width) > roundingError || Math.abs(outer.height - inner.height) > roundingError) break;
    found = parent;
  }
  return found && found !== document.body && found !== document.documentElement ? found : null;
}

const force = (element: HTMLElement, style: Record<string, string>) => {
  for (const [name, value] of Object.entries(style)) element.style.setProperty(name, value, 'important');
};

function outline(element: Element | null): void {
  const { left = 0, top = 0, width = 0, height = 0 } = element?.getBoundingClientRect() ?? {};
  force(frame, { display: element ? 'block' : 'none', left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
}

const clear = () => outline(null);

function show(accent: string): void {
  if (cover?.isConnected) return;
  cover = document.createElement('div');
  frame = document.createElement('div');
  cover.popover = 'manual';
  cover.attachShadow({ mode: 'closed' }).append(frame);
  force(cover, { all: 'initial', position: 'fixed', inset: '0', width: '100vw', height: '100vh', margin: '0', cursor: 'crosshair', 'touch-action': 'none', 'color-scheme': 'only light' });
  force(frame, { display: 'none', position: 'fixed', 'box-sizing': 'border-box', 'pointer-events': 'none', border: `3px solid ${accent}`, 'border-radius': '6px', background: `color-mix(in srgb, ${accent} 30%, transparent)`, outline: '1px solid rgb(30 24 26 / 0.8)' });
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'auxclick', 'contextmenu', 'dblclick', 'click', 'pointermove'] as const) {
    cover.addEventListener(type, (event) => {
      event.stopPropagation();
      if (type !== 'pointermove') event.preventDefault();
      if (!event.isTrusted) return;
      const { clientX, clientY } = event as MouseEvent;
      if (type === 'pointermove') return outline(elementAt(clientX, clientY));
      if (type !== 'click') return;
      const element = elementAt(clientX, clientY);
      const found = element && describe(element);
      if (!found) return;
      clear();
      if (answer) answer(found);
      else ready.push(found);
      answer = null;
    });
  }
  cover.addEventListener('pointerleave', clear);
  addEventListener('scroll', clear, { capture: true, passive: true });
  ([...document.querySelectorAll(':modal')].at(-1) ?? document.documentElement).append(cover);
  cover.showPopover();
}

export function next(accent: string): Promise<Found | null> {
  show(accent);
  const found = ready.shift();
  return found ? Promise.resolve(found) : new Promise((resolve) => (answer = resolve));
}

export function at(x: number, y: number): Found | null {
  const element = elementAt(x, y);
  return element && describe(element);
}

export function stop(): void {
  removeEventListener('scroll', clear, { capture: true });
  cover?.remove();
  cover = null;
  ready.length = 0;
  answer?.(null);
  answer = null;
}
