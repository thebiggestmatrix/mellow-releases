import { app, type BaseWindow, dialog } from 'electron';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ImportAction } from '../shared/commands.ts';
import { type Messages, withName } from '../shared/i18n.ts';
import { parseBookmarks, writeBookmarks } from './bookmark-file.ts';
import { findBrowsers, readBrowser } from './browsers.ts';
import type { Library } from './library.ts';

const largestFile = 50_000_000;

export const otherBrowsers = () => findBrowsers(process.platform === 'linux' ? { config: app.getPath('appData'), home: app.getPath('home') } : { local: process.env.LOCALAPPDATA, roaming: process.env.APPDATA });

async function fromBrowser({ id, bookmarks, history }: Extract<ImportAction, { type: 'from-browser' }>, library: Library, folder: string, texts: Messages): Promise<string> {
  const browser = (await otherBrowsers()).find((each) => each.id === id);
  if (!browser) return '';
  try {
    const added = library.add(await readBrowser(browser, { bookmarks, history }, path.join(folder, 'import.tmp'), texts.otherBookmarks));
    return [bookmarks && withName(texts.addedBookmarks, String(added.bookmarks)), history && withName(texts.addedHistory, String(added.history))].filter(Boolean).join(' ');
  } catch (error) {
    console.error('Import failed', error);
    return withName(texts[['EBUSY', 'EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '') ? 'importBusy' : 'importFailed'], browser.name);
  }
}

async function fromFile(library: Library, window: BaseWindow, filters: Electron.FileFilter[], texts: Messages): Promise<string> {
  const { filePaths: [file] } = await dialog.showOpenDialog(window, { filters, properties: ['openFile', 'dontAddToRecent'] });
  if (!file) return '';
  if ((await stat(file)).size > largestFile) return texts.fileFailed;
  const bookmarks = parseBookmarks(await readFile(file, 'utf8'));
  return bookmarks.length ? withName(texts.addedBookmarks, String(library.add({ bookmarks, history: [] }).bookmarks)) : texts.noBookmarksInFile;
}

async function toFile(library: Library, window: BaseWindow, filters: Electron.FileFilter[], texts: Messages): Promise<string> {
  const { filePath } = await dialog.showSaveDialog(window, { filters, defaultPath: 'mellow.html', properties: ['dontAddToRecent'] });
  if (!filePath) return '';
  await writeFile(filePath, writeBookmarks(library.bookmarks));
  return withName(texts.savedBookmarks, String(library.bookmarks.length));
}

export async function runImport(action: ImportAction, library: Library, window: BaseWindow, folder: string, texts: Messages): Promise<string> {
  if (action.type === 'from-browser') return fromBrowser(action, library, folder, texts);
  try {
    return await (action.type === 'from-file' ? fromFile : toFile)(library, window, [{ name: texts.bookmarkFile, extensions: ['html', 'htm'] }], texts);
  } catch (error) {
    console.error('Bookmark file failed', error);
    return texts.fileFailed;
  }
}
