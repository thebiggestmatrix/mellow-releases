import { app, protocol, session } from 'electron';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pictureFile, pictureType } from './picture.ts';

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
};

const contentSecurityPolicy = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const pictures = '/background/';

export const uiUrl = 'mellow://app/index.html';

export function registerSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'mellow', privileges: { standard: true, secure: true, stream: true } },
    { scheme: 'mellow-filter', privileges: { standard: true, secure: true, bypassCSP: true, corsEnabled: true, supportFetchAPI: true } },
  ]);
}

export function createUiSession(folderOf: (profile: string) => string | null, windowOf: (frame: Electron.WebFrameMain) => Electron.Video | null): Electron.Session {
  const root = path.join(app.getAppPath(), 'dist', 'ui');
  const ui = session.fromPartition('mellow-ui');
  ui.setPermissionRequestHandler((_contents, permission, decide) => decide(permission === 'display-capture'));
  ui.setPermissionCheckHandler(() => false);
  ui.setDisplayMediaRequestHandler(({ frame, userGesture, audioRequested }, answer) => {
    const video = frame && userGesture && !audioRequested ? windowOf(frame) : null;
    answer(video ? { video } : null);
  });
  ui.protocol.handle('mellow', async (request) => {
    const missing = new Response(null, { status: 404 });
    const url = new URL(request.url);
    if (url.host !== 'app') return missing;
    try {
      const folder = url.pathname.startsWith(pictures) && folderOf(url.pathname.slice(pictures.length));
      const file = folder ? pictureFile(folder) : path.join(root, decodeURIComponent(url.pathname));
      if (!folder && !file.startsWith(root + path.sep)) return missing;
      const content = await readFile(file);
      const contentType = folder ? pictureType(content) : contentTypes[path.extname(file)];
      if (!contentType) return missing;
      return new Response(content, {
        headers: {
          'content-type': contentType,
          'content-security-policy': contentSecurityPolicy,
          'x-content-type-options': 'nosniff',
        },
      });
    } catch {
      return missing;
    }
  });
  return ui;
}
