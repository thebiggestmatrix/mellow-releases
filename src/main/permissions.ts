import { type PermissionKind, permissionKinds, type SitePermission } from '../shared/commands.ts';
import type { MessageKey } from '../shared/i18n.ts';
import type { ScreenRequests } from './screen.ts';

export type Question = { text: MessageKey; host: string; detail?: string };
type Ask = (contents: Electron.WebContents, question: Question) => Promise<boolean>;

const automatic = new Set(['fullscreen', 'pointerLock', 'clipboard-sanitized-write', 'storage-access', 'top-level-storage-access', 'screen-wake-lock', 'persistent-storage']);
const kinds: Record<string, PermissionKind> = {
  media: 'media',
  notifications: 'notifications',
  geolocation: 'location',
  'clipboard-read': 'clipboard',
  'local-network': 'network',
  'local-network-access': 'network',
  'loopback-network': 'network',
};
const questions: Record<PermissionKind, MessageKey> = { media: 'askMedia', notifications: 'askNotifications', location: 'askLocation', clipboard: 'askClipboard', network: 'askNetwork' };
const refusedPrograms =
  /^(about|blob|chrome|data|devtools|disks?|file|filesystem|hcp|its|jar|javascript|ldap|mellow|mk|ms-(appinstaller|cxh|cxh-full|help|its|msdt|officecmd|search|settings)|nntp|res|search|search-ms|shell|vbscript|view-source|vnd\.ms\.radio):/i;

export const consented = new WeakSet<Electron.WebContents>();

export type Permissions = { list(): SitePermission[]; forget(origin: string, kind: PermissionKind): void };

export function handlePermissions(session: Electron.Session, ask: Ask, extensionMay: (origin: string, permission: string, contents?: Electron.WebContents | null) => boolean, screen: ScreenRequests, changed: () => void): Permissions {
  const answers = new Map<string, Promise<boolean>>();
  const decided = new Map<string, SitePermission>();

  session.setPermissionCheckHandler((_contents, permission, requestingOrigin) => {
    return automatic.has(permission) || extensionMay(requestingOrigin, permission) || decided.get(`${permission} ${URL.parse(requestingOrigin)?.origin}`)?.allowed === true;
  });
  session.setDevicePermissionHandler(() => false);
  session.setPermissionRequestHandler((contents, permission, decide, details) => {
    if (automatic.has(permission)) return decide(true);
    const site = URL.parse(details.requestingUrl);
    if (!site) return decide(false);
    if (permission === 'display-capture') {
      const { securityOrigin = '' } = details as Electron.MediaAccessPermissionRequest;
      if (securityOrigin.startsWith('chrome-extension:')) return decide(extensionMay(securityOrigin, permission, contents));
      return /^https?:$/.test(site.protocol) ? screen.allow(contents, decide) : decide(false);
    }
    if (site.protocol === 'chrome-extension:') return decide(extensionMay(site.href, permission));

    if (permission === 'openExternal') {
      const { externalURL } = details as Electron.OpenExternalPermissionRequest;
      if (!externalURL || refusedPrograms.test(externalURL)) return decide(false);
      void ask(contents, { text: 'askExternal', host: site.host, detail: externalURL.slice(0, 300) }).then(decide, () => decide(false));
      return;
    }

    const kind = kinds[permission];
    if (!kind) return decide(false);
    const key = `${permission} ${site.origin}`;
    const answer = answers.get(key) ?? ask(contents, { text: questions[kind], host: site.host }).catch(() => false);
    answers.set(key, answer);
    void answer.then((allowed) => {
      if (answers.get(key) === answer) decided.set(key, { origin: site.origin, kind, allowed });
      if (allowed) consented.add(contents);
      decide(allowed);
      changed();
    });
  });

  return {
    list: () => permissionKinds.flatMap((kind) => {
      const all = [...decided.values()].filter((each) => each.kind === kind);
      return [...new Set(all.map(({ origin }) => origin))].map((origin) => ({ origin, kind, allowed: all.some((each) => each.origin === origin && each.allowed) }));
    }),
    forget: (origin, kind) => {
      for (const [key, each] of decided) if (each.origin === origin && each.kind === kind && decided.delete(key)) answers.delete(key);
      changed();
    },
  };
}
