export type FloatStep = 'look' | 'enter' | 'leave';

function handleVideo(step: FloatStep, onlyPlaying: boolean): number | undefined {
  if (step === 'leave') {
    if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => undefined);
    return;
  }
  const isPlaying = (video: HTMLVideoElement) => !video.paused && !video.ended;
  const sizeOf = (video: HTMLVideoElement) => {
    const { width, height } = video.getBoundingClientRect();
    if (!video.videoWidth || (onlyPlaying && (!isPlaying(video) || video.muted || !video.volume))) return 0;
    return width * height * (isPlaying(video) ? 1000 : 1);
  };
  const best = [...document.querySelectorAll('video')].map((video) => ({ video, size: sizeOf(video) })).sort((one, other) => other.size - one.size)[0];
  if (step === 'look') return best?.size ?? 0;
  if (!best?.size) return;
  best.video.disablePictureInPicture = false;
  void best.video.requestPictureInPicture().catch(() => undefined);
}

function handleSound(step: 'pause' | 'resume'): number {
  const page = globalThis as { heldSounds?: HTMLMediaElement[] };
  if (step === 'pause') {
    const playing = [...document.querySelectorAll<HTMLMediaElement>('audio, video')].filter(({ paused, ended, muted, volume }) => !paused && !ended && !muted && volume);
    for (const each of playing) each.pause();
    if (playing.length) page.heldSounds = playing;
  } else for (const each of page.heldSounds ?? []) void each.play().catch(() => undefined);
  return page.heldSounds?.length ?? 0;
}

export const soundCode = (step: 'pause' | 'resume') => `(${handleSound})(${JSON.stringify(step)})`;

export const videoCode = (step: FloatStep, onlyPlaying = false) => `(${handleVideo})(${JSON.stringify(step)},${onlyPlaying})`;
