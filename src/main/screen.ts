import { desktopCapturer, webContents } from 'electron';
import type { ShareSource } from '../shared/commands.ts';

type Grant = Electron.Streams | null;
type Pick = (contents: Electron.WebContents, host: string, audio: boolean) => Promise<Grant>;

const pictureSize = { width: 320, height: 180 };
const longestName = 200;

export async function screenSources(): Promise<ShareSource[]> {
  const [screens, windows] = await Promise.all([
    desktopCapturer.getSources({ types: ['screen'], thumbnailSize: pictureSize }),
    desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: true }),
  ]);
  const pictureOf = (image: Electron.NativeImage | null) => (image && !image.isEmpty() ? image.toDataURL() : '');
  return [
    ...screens.map(({ id, name, thumbnail }) => ({ id, name: name.slice(0, longestName), isScreen: true, picture: pictureOf(thumbnail) })),
    ...windows.map(({ id, name, appIcon }) => ({ id, name: name.slice(0, longestName), isScreen: false, picture: pictureOf(appIcon) })),
  ];
}

export class ScreenRequests {
  #isPicking = false;

  constructor(session: Electron.Session, pick: Pick) {
    session.setDisplayMediaRequestHandler(({ frame, securityOrigin, userGesture, audioRequested }, decide) => {
      this.#isPicking = true;
      const contents = frame && webContents.fromFrame(frame);
      const host = URL.parse(securityOrigin)?.host;
      const answer = (grant: Grant) => {
        try {
          decide(grant as Electron.Streams);
        } catch (error) {
          console.error('The page that wanted the screen is gone', error);
        }
      };
      if (!contents || !host || !userGesture) return answer(null);
      pick(contents, host, audioRequested).then(answer, () => answer(null));
    });
  }

  allow(contents: Electron.WebContents, decide: (allowed: boolean) => void): void {
    this.#isPicking = false;
    decide(true);
    if (this.#isPicking) return;
    for (const pid of new Set(contents.mainFrame.framesInSubtree.map(({ osProcessId }) => osProcessId))) process.kill(pid);
  }
}
