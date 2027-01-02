import { net } from 'electron';
import { iconIn } from './icon-link.ts';
import { isLocal } from './local-address.ts';
import { readUpTo } from './read-up-to.ts';

const maxBytes = 128 * 1024;
const longestHead = 512 * 1024;
const mostRedirects = 5;
const longestWait = 10_000;

type Answer = { url: string; type: string; body: AsyncIterable<Uint8Array> | null };

function request(session: Electron.Session, url: string, signal: AbortSignal): Promise<Electron.IncomingMessage | string> {
  return new Promise((resolve, reject) => {
    const asked = net.request({ url, session, credentials: 'omit', redirect: 'manual' });
    signal.addEventListener('abort', () => {
      asked.abort();
      reject(signal.reason);
    }, { once: true });
    asked.on('redirect', (_status, _method, next) => resolve(next));
    asked.on('response', resolve);
    asked.on('error', reject);
    asked.end();
  });
}

async function ask(session: Electron.Session, first: string, page: string, signal: AbortSignal): Promise<Answer | null> {
  if (/^data:/i.test(first)) {
    const { headers, body } = await fetch(first);
    return { url: first, type: headers.get('content-type') ?? '', body };
  }
  let url = first;
  for (let turn = 0; turn <= mostRedirects; turn++) {
    if (!/^https?:/i.test(url) || ((await isLocal(session, url)) && !(await isLocal(session, page)))) return null;
    const answer = await request(session, url, signal);
    if (typeof answer !== 'string') return answer.statusCode >= 200 && answer.statusCode < 300 ? { url, type: [answer.headers['content-type']].flat()[0] ?? '', body: answer as unknown as AsyncIterable<Uint8Array> } : null;
    url = answer;
  }
  return null;
}

const icoStart = Buffer.from([0, 0, 1, 0]);
const kindOf = (answer: Answer | null) => answer?.type.split(';')[0]!.trim().toLowerCase() ?? '';

async function linkedIcon(session: Electron.Session, origin: string): Promise<string> {
  const done = new AbortController();
  try {
    const answer = await ask(session, origin, origin, AbortSignal.any([done.signal, AbortSignal.timeout(longestWait)]));
    if (!answer || kindOf(answer) !== 'text/html') return '';
    let html = '';
    for await (const chunk of answer.body ?? []) {
      html += Buffer.from(chunk).toString('latin1');
      if (html.length > longestHead || /<\/head>/i.test(html.slice(-chunk.length - 7))) break;
    }
    return iconIn(html, answer.url);
  } catch {
    return '';
  } finally {
    done.abort();
  }
}

export async function siteIcon(session: Electron.Session, origin: string): Promise<string> {
  if (await isLocal(session, origin).catch(() => true)) return '';
  return (await fetchIcon(session, `${origin}/favicon.ico`, origin)) || fetchIcon(session, await linkedIcon(session, origin), origin);
}

export async function fetchIcon(session: Electron.Session, url: string | undefined, page: string): Promise<string> {
  if (!url || !/^(https?|data):/i.test(url)) return '';
  const done = new AbortController();
  try {
    const answer = await ask(session, url, page, AbortSignal.any([done.signal, AbortSignal.timeout(longestWait)]));
    const type = kindOf(answer);
    const isPicture = /^image\/[a-z0-9.+-]+$/.test(type);
    if (!answer || !(isPicture || type === 'application/octet-stream')) return '';
    const content = await readUpTo(answer.body, maxBytes);
    if (!content || !(isPicture || content.subarray(0, 4).equals(icoStart))) return '';
    return `data:${isPicture ? type : 'image/x-icon'};base64,${content.toString('base64')}`;
  } catch {
    return '';
  } finally {
    done.abort();
  }
}
