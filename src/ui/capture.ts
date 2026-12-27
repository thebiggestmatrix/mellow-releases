import { type Messages, withName } from '../shared/i18n.ts';
import { longestRecording, mostPictures } from '../shared/report.ts';
import { drawIcons } from './icons.ts';

type Taken = { blob: Blob; url: string; isVideo: boolean };

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const panel = find('#report');
const list = find('#report-files');
const template = find<HTMLTemplateElement>('#report-file-template');
const pictureButton = find<HTMLButtonElement>('#take-picture');
const recordButton = find<HTMLButtonElement>('#record-window');
const failed = find('#capture-failed');
const stopButton = find<HTMLButtonElement>('#stop-recording');
const closingTime = 300;
const largestPicture = 9 * 1024 * 1024;

let taken: Taken[] = [];
let isBusy = false;

const timeOf = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
const openPanel = () => panel.showPopover({ source: find('#menu-button') });
const openStream = (video: MediaTrackConstraints | true) => navigator.mediaDevices.getDisplayMedia({ video, audio: false });

function show(texts: Messages): void {
  let [pictures, recordings] = [0, 0];
  list.replaceChildren(...taken.map((file) => {
    const item = document.importNode(template.content, true).querySelector('li')!;
    drawIcons(item);
    const name = `${file.isVideo ? texts.recording : texts.picture} ${file.isVideo ? ++recordings : ++pictures}`;
    const [image, video, remove] = [item.querySelector('img')!, item.querySelector('video')!, item.querySelector('button')!];
    if (file.isVideo) {
      image.remove();
      video.src = file.url;
      video.ariaLabel = name;
    } else {
      video.remove();
      image.src = file.url;
    }
    item.querySelector('span')!.textContent = name;
    remove.ariaLabel = remove.title = withName(texts.removeNamedFile, name);
    remove.addEventListener('click', () => {
      URL.revokeObjectURL(file.url);
      taken = taken.filter((other) => other !== file);
      show(texts);
      pictureButton.focus();
    });
    return item;
  }));
  list.hidden = !taken.length;
  pictureButton.disabled = isBusy || pictures >= mostPictures;
  recordButton.disabled = isBusy || recordings > 0;
}

async function takePicture(): Promise<Blob> {
  await new Promise((resolve) => setTimeout(resolve, closingTime));
  const stream = await openStream(true);
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    const canvas = new OffscreenCanvas(video.videoWidth, video.videoHeight);
    canvas.getContext('2d')!.drawImage(video, 0, 0);
    const exact = await canvas.convertToBlob({ type: 'image/png' });
    return exact.size <= largestPicture ? exact : await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
  } finally {
    for (const track of stream.getTracks()) track.stop();
  }
}

async function record(texts: Messages): Promise<Blob> {
  const stream = await openStream({ frameRate: 15, width: { max: 1920 }, height: { max: 1080 } });
  const parts: Blob[] = [];
  const recorder = new MediaRecorder(stream, { mimeType: 'video/mp4', videoBitsPerSecond: 1_800_000 });
  let seconds = 0;
  const showTime = () => {
    const time = timeOf(seconds);
    stopButton.querySelector('.time')!.textContent = time;
    stopButton.ariaLabel = stopButton.title = `${texts.stopRecording} ${time}`;
  };
  const stop = () => (recorder.state === 'inactive' ? undefined : recorder.stop());
  const timer = setInterval(() => {
    seconds++;
    showTime();
    if (seconds >= longestRecording) stop();
  }, 1_000);
  try {
    await new Promise<void>((resolve, reject) => {
      recorder.addEventListener('dataavailable', ({ data }) => parts.push(data));
      recorder.addEventListener('stop', () => resolve());
      recorder.addEventListener('error', () => reject(new Error('Recording failed')));
      stream.getVideoTracks()[0]!.addEventListener('ended', stop);
      stopButton.addEventListener('click', stop, { once: true });
      recorder.start(1_000);
      showTime();
      stopButton.hidden = false;
      stopButton.focus();
    });
    return new Blob(parts, { type: 'video/mp4' });
  } finally {
    clearInterval(timer);
    stopButton.hidden = true;
    stopButton.removeEventListener('click', stop);
    for (const track of stream.getTracks()) track.stop();
  }
}

async function capture(texts: () => Messages, isVideo: boolean): Promise<void> {
  if (isBusy) return;
  isBusy = true;
  failed.textContent = '';
  panel.hidePopover();
  try {
    const blob = await (isVideo ? record(texts()) : takePicture());
    if (!blob.size) throw new Error('Nothing was captured');
    taken.push({ blob, url: URL.createObjectURL(blob), isVideo });
  } catch (error) {
    console.error('The window was not captured', error);
    failed.textContent = texts().captureFailed;
  }
  isBusy = false;
  show(texts());
  openPanel();
  (isVideo ? find('#report-text') : pictureButton.disabled ? find('#report-text') : pictureButton).focus();
}

export async function attachTaken(texts: Messages): Promise<boolean> {
  failed.textContent = '';
  if (!taken.length || (await mellow.attach(await Promise.all(taken.map(({ blob }) => blob.arrayBuffer()))))) return true;
  failed.textContent = texts.filesFailed;
  return false;
}

export function dropTaken(texts: Messages): void {
  for (const { url } of taken) URL.revokeObjectURL(url);
  taken = [];
  show(texts);
}

export function connectCapture(texts: () => Messages): void {
  pictureButton.addEventListener('click', () => void capture(texts, false));
  recordButton.addEventListener('click', () => void capture(texts, true));
}
