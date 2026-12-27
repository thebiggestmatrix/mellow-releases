import addBookmark from '@phosphor-icons/core/regular/star.svg';
import back from '@phosphor-icons/core/regular/arrow-left.svg';
import camera from '@phosphor-icons/core/regular/camera.svg';
import bookmarked from '@phosphor-icons/core/fill/star-fill.svg';
import download from '@phosphor-icons/core/regular/download-simple.svg';
import article from '@phosphor-icons/core/regular/book-open.svg';
import down from '@phosphor-icons/core/regular/caret-down.svg';
import edit from '@phosphor-icons/core/regular/pencil-simple.svg';
import extension from '@phosphor-icons/core/regular/puzzle-piece.svg';
import file from '@phosphor-icons/core/regular/file.svg';
import folder from '@phosphor-icons/core/regular/folder-open.svg';
import forward from '@phosphor-icons/core/regular/arrow-right.svg';
import fullScreen from '@phosphor-icons/core/regular/corners-out.svg';
import command from '@phosphor-icons/core/regular/lightning.svg';
import keyboard from '@phosphor-icons/core/regular/keyboard.svg';
import insecure from '@phosphor-icons/core/regular/lock-simple-open.svg';
import menu from '@phosphor-icons/core/regular/dots-three-vertical.svg';
import minus from '@phosphor-icons/core/regular/minus.svg';
import newTab from '@phosphor-icons/core/regular/plus.svg';
import open from '@phosphor-icons/core/regular/arrow-square-out.svg';
import page from '@phosphor-icons/core/regular/globe-simple.svg';
import palette from '@phosphor-icons/core/regular/palette.svg';
import pinned from '@phosphor-icons/core/fill/push-pin-fill.svg';
import pause from '@phosphor-icons/core/regular/pause.svg';
import power from '@phosphor-icons/core/regular/power.svg';
import reload from '@phosphor-icons/core/regular/arrow-clockwise.svg';
import resume from '@phosphor-icons/core/regular/play.svg';
import record from '@phosphor-icons/core/regular/record.svg';
import remove from '@phosphor-icons/core/regular/trash.svg';
import search from '@phosphor-icons/core/regular/magnifying-glass.svg';
import settings from '@phosphor-icons/core/regular/gear-six.svg';
import silent from '@phosphor-icons/core/regular/speaker-slash.svg';
import sliders from '@phosphor-icons/core/regular/sliders-horizontal.svg';
import split from '@phosphor-icons/core/regular/columns.svg';
import sound from '@phosphor-icons/core/regular/speaker-high.svg';
import share from '@phosphor-icons/core/regular/monitor-arrow-up.svg';
import side from '@phosphor-icons/core/regular/sidebar-simple.svg';
import stopRecording from '@phosphor-icons/core/fill/stop-circle-fill.svg';
import stop from '@phosphor-icons/core/regular/x.svg';
import tabs from '@phosphor-icons/core/regular/tabs.svg';
import unpinned from '@phosphor-icons/core/regular/push-pin.svg';
import up from '@phosphor-icons/core/regular/caret-up.svg';
import visited from '@phosphor-icons/core/regular/clock-counter-clockwise.svg';

const icons: Record<string, string> = { command, pause, resume, addBookmark, article, back, bookmarked, camera, download, down, edit, extension, file, folder, forward, fullScreen, insecure, keyboard, menu, minus, newTab, open, page, palette, pinned, power, record, reload, remove, search, settings, share, side, silent, sliders, sound, split, stop, stopRecording, tabs, unpinned, up, visited };

export function drawIcons(root: ParentNode): void {
  for (const element of root.querySelectorAll<HTMLElement>('[data-icon]')) {
    element.innerHTML = icons[element.dataset.icon!]!;
    element.firstElementChild!.setAttribute('aria-hidden', 'true');
  }
}
