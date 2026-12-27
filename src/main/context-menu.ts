import { clipboard, Menu, type MenuItemConstructorOptions } from 'electron';
import { type Messages, withName } from '../shared/i18n.ts';

type Actions = { openTab(url: string): void; glance(url: string): void; search(text: string): void; save(url: string): void; hide(place: { x: number; y: number }): void };

const isWeb = (url: string) => /^https?:/i.test(url);

export function contextMenuItems(
  contents: Electron.WebContents,
  params: Electron.ContextMenuParams,
  texts: Messages,
  actions: Actions | null,
): MenuItemConstructorOptions[] {
  const { editFlags, linkURL, srcURL, mediaType, isEditable, selectionText } = params;
  const selection = selectionText.trim();
  const groups: MenuItemConstructorOptions[][] = [];

  if (actions && isWeb(linkURL)) {
    groups.push([
      { label: texts.openLink, click: () => actions.openTab(linkURL) },
      { label: texts.glanceLink, click: () => actions.glance(linkURL) },
      { label: texts.saveLink, click: () => actions.save(linkURL) },
      { label: texts.copyLink, click: () => clipboard.writeText(linkURL) },
    ]);
  }
  if (actions && mediaType === 'image') {
    groups.push([
      { label: texts.openImage, visible: isWeb(srcURL), click: () => actions.openTab(srcURL) },
      { label: texts.saveImage, visible: isWeb(srcURL), click: () => actions.save(srcURL) },
      { label: texts.copyImage, click: () => contents.copyImageAt(params.x, params.y) },
    ]);
  }
  if (isEditable) {
    groups.push(
      [{ label: texts.undo, enabled: editFlags.canUndo, click: () => contents.undo() }],
      [
        { label: texts.cut, enabled: editFlags.canCut, click: () => contents.cut() },
        { label: texts.copy, enabled: editFlags.canCopy, click: () => contents.copy() },
        { label: texts.paste, enabled: editFlags.canPaste, click: () => contents.paste() },
        { label: texts.selectAll, enabled: editFlags.canSelectAll, click: () => contents.selectAll() },
      ],
    );
  } else if (selection) {
    const short = selection.length > 30 ? `${selection.slice(0, 30)}…` : selection;
    groups.push([{ label: texts.copy, click: () => contents.copy() }]);
    if (actions) groups[groups.length - 1]!.push({ label: withName(texts.searchSelection, short.replaceAll('&', '&&')), click: () => actions.search(selection) });
  }
  if (actions && groups.length === 0) {
    const { navigationHistory } = contents;
    groups.push([
      { label: texts.back, enabled: navigationHistory.canGoBack(), click: () => navigationHistory.goBack() },
      { label: texts.forward, enabled: navigationHistory.canGoForward(), click: () => navigationHistory.goForward() },
      { label: texts.reload, click: () => contents.reload() },
    ]);
  }
  if (actions) groups.push([{ label: texts.hideThis, click: () => actions.hide(params) }], [{ label: texts.inspect, click: () => contents.inspectElement(params.x, params.y) }]);
  return groups.flatMap((group, index) => (index ? [{ type: 'separator' as const }, ...group] : group));
}

export function showContextMenu(window: Electron.BaseWindow, items: (MenuItemConstructorOptions | Electron.MenuItem)[], at?: { x: number; y: number }): void {
  if (items.length) Menu.buildFromTemplate(items).popup({ window, ...at });
}
