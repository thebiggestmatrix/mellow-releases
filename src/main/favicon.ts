import { net } from 'electron';
import { isLocal } from './local-address.ts';
import { readUpTo } from './read-up-to.ts';

const maxBytes = 128 * 1024;
const mostRedirects = 5;
const longestWait = 10_000;

type Answer = { type: string; body: AsyncIterable<Uint8Array> | null };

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
    const { headers, body } = await session.fetch(first, { signal });
    return { type: headers.get('content-type') ?? '', body };
  }
  let url = first;
  for (let turn = 0; turn <= mostRedirects; turn++) {
    if (!/^https?:/i.test(url) || ((await isLocal(session, url)) && !(await isLocal(session, page)))) return null;
    const answer = await request(session, url, signal);
    if (typeof answer !== 'string') return answer.statusCode >= 200 && answer.statusCode < 300 ? { type: [answer.headers['content-type']].flat()[0] ?? '', body: answer as unknown as AsyncIterable<Uint8Array> } : null;
    url = answer;
  }
  return null;
}

export async function fetchIcon(session: Electron.Session, url: string | undefined, page: string): Promise<string> {
  if (!url || !/^(https?|data):/i.test(url)) return '';
  const done = new AbortController();
  try {
    const answer = await ask(session, url, page, AbortSignal.any([done.signal, AbortSignal.timeout(longestWait)]));
    const type = answer?.type.split(';')[0]!.trim().toLowerCase() ?? '';
    if (!answer || !/^image\/[a-z0-9.+-]+$/.test(type)) return '';
    const content = await readUpTo(answer.body, maxBytes);
    return content ? `data:${type};base64,${content.toString('base64')}` : '';
  } catch {
    return '';
  } finally {
    done.abort();
  }
}
