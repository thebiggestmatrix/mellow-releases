import { engines } from '../shared/address.ts';
import type { UiState } from '../shared/commands.ts';
import type { Messages } from '../shared/i18n.ts';
import { sendChoice, showChoices } from './settings.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const tour = find<HTMLDialogElement>('#tour');
const steps = [...tour.querySelectorAll<HTMLElement>('section')];
const next = find('#tour-next');
const back = find('#tour-back');
const skip = find('#tour-skip');
const mute = find('#mute');
const song = find<HTMLAudioElement>('#song');
const engine = find<HTMLSelectElement>('#tour-engine');
const browsers = find<HTMLSelectElement>('#tour-browser');
const bring = find('#tour-import');
const result = find('#tour-imported');

let step = 0;
let fading: number | undefined;

function show(index: number, texts: Messages): void {
  step = index;
  const isLast = step === steps.length - 1;
  steps.forEach((section, place) => { section.hidden = place !== step; });
  document.querySelector('.toured')?.classList.remove('toured');
  const { near } = steps[step]!.dataset;
  if (near) find(near).classList.add('toured');
  tour.setAttribute('aria-labelledby', steps[step]!.querySelector('h2')!.id);
  find('#tour-place').textContent = `${step + 1} / ${steps.length}`;
  next.textContent = isLast ? texts.tourStart : texts.tourNext;
  skip.hidden = isLast;
  back.style.visibility = step ? '' : 'hidden';
  if (!step) next.focus();
}

function play(): void {
  clearInterval(fading);
  song.volume = 1;
  song.muted = false;
  mute.ariaPressed = 'false';
  song.load();
  song.play().catch(() => undefined);
}

function fadeOut(): void {
  fading = window.setInterval(() => {
    song.volume = Math.max(0, song.volume - 0.1);
    if (song.volume) return;
    clearInterval(fading);
    song.pause();
  }, 60);
}

async function listBrowsers(): Promise<void> {
  const found = (await mellow.imports())?.browsers ?? [];
  browsers.replaceChildren(...found.map(({ id, name }) => new Option(name, id)));
  find('#tour-browsers').hidden = !found.length;
  find('#tour-no-browsers').hidden = found.length > 0;
}

export function openTour(texts: Messages): void {
  if (tour.open) return;
  result.textContent = '';
  void listBrowsers();
  tour.showModal();
  mellow.send({ type: 'set-recording', on: true });
  show(0, texts);
  play();
}

export function renderTour(state: UiState, texts: Messages): void {
  if (!tour.open) return;
  const all = [...engines, ...state.engines];
  if (engine.options.length !== all.length) engine.replaceChildren(...all.map(({ name, url }) => new Option(name, url)));
  showChoices(tour, state);
  if (bring.ariaDisabled !== 'true') bring.textContent = texts.importNow;
  show(step, texts);
}

export function connectTour(texts: () => Messages): void {
  find('#open-tour').addEventListener('click', () => {
    find('#settings').hidePopover();
    openTour(texts());
  });
  tour.addEventListener('change', sendChoice);
  tour.querySelector('form')!.addEventListener('submit', (event) => {
    event.preventDefault();
    if (step < steps.length - 1) show(step + 1, texts());
    else tour.close();
  });
  back.addEventListener('click', () => show(step - 1, texts()));
  skip.addEventListener('click', () => tour.close());
  mute.addEventListener('click', () => {
    song.muted = !song.muted;
    mute.ariaPressed = String(song.muted);
  });
  tour.addEventListener('close', () => {
    if (tour.open) return;
    document.querySelector('.toured')?.classList.remove('toured');
    fadeOut();
    mellow.send({ type: 'set-recording', on: false });
    if (find('#start').hidden) mellow.send({ type: 'focus-page' });
    else find('#address').focus();
  });
  bring.addEventListener('click', async () => {
    if (bring.ariaDisabled === 'true') return;
    bring.ariaDisabled = 'true';
    bring.textContent = texts().importing;
    result.textContent = '';
    const state = await mellow.imports({ type: 'from-browser', id: browsers.value, bookmarks: true, history: true }).catch(() => null);
    result.textContent = state?.message ?? '';
    bring.ariaDisabled = 'false';
    bring.textContent = texts().importNow;
  });
}
