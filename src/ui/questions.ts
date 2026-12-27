import type { ShareSource, UiState } from '../shared/commands.ts';
import { type Messages, withName } from '../shared/i18n.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const login = find<HTMLFormElement>('#login');
const name = find<HTMLInputElement>('#login-name');
const password = find<HTMLInputElement>('#login-password');
const wrong = find('#login-wrong');
const share = find<HTMLFormElement>('#share');
const list = find('#share-list');
const wait = find('#share-wait');
const failed = find('#share-failed');
const template = find<HTMLTemplateElement>('#share-template');
const sound = find<HTMLInputElement>('#share-sound');
const start = find<HTMLButtonElement>('#share-start');

let loginId: number | null = null;
let shareId: number | null = null;
let hasSound = false;

function showChoice(): void {
  const chosen = share.querySelector<HTMLInputElement>('[type=radio]:checked');
  start.disabled = !chosen;
  find('#share-sound-row').hidden = !hasSound || !chosen?.hasAttribute('data-screen');
}

function createSource({ id, name: title, isScreen, picture }: ShareSource): HTMLElement {
  const item = document.importNode(template.content, true).querySelector('label')!;
  const input = item.querySelector('input')!;
  const image = item.querySelector('img')!;
  input.value = id;
  input.toggleAttribute('data-screen', isScreen);
  image.src = picture;
  image.hidden = !picture;
  item.querySelector('span')!.textContent = title;
  return item;
}

async function showSources(id: number): Promise<void> {
  const sources = await mellow.shareSources();
  if (shareId !== id) return;
  wait.hidden = true;
  failed.hidden = Boolean(sources?.length);
  list.replaceChildren(...(sources ?? []).map(createSource));
  (list.querySelector('input') ?? find('#share-refuse')).focus();
}

export function renderQuestions(state: UiState, texts: Messages): void {
  login.hidden = !state.login;
  share.hidden = !state.share || Boolean(state.login);
  if (loginId !== (state.login?.id ?? null)) {
    loginId = state.login?.id ?? null;
    password.value = '';
    if (state.login && !state.login.isWrong) name.value = '';
    if (state.login) (state.login.isWrong ? password : name).focus();
  }
  if (state.login) {
    find('#login-title').textContent = withName(texts[state.login.isProxy ? 'proxyTitle' : 'loginTitle'], state.login.host);
    find('#login-open').hidden = !state.login.isOpen;
    wrong.textContent = state.login.isWrong ? texts.loginWrong : '';
    password.ariaInvalid = String(state.login.isWrong);
  }
  if (shareId !== (state.share?.id ?? null)) {
    shareId = state.share?.id ?? null;
    hasSound = state.share?.audio ?? false;
    sound.checked = false;
    list.replaceChildren();
    wait.hidden = false;
    failed.hidden = true;
    showChoice();
    if (state.share) {
      find('#share-refuse').focus();
      void showSources(state.share.id);
    }
  }
  if (state.share) find('#share-title').textContent = withName(texts.shareTitle, state.share.host);
  const sharing = find('#sharing');
  sharing.hidden = state.sharing === null;
  sharing.ariaLabel = sharing.title = withName(texts.sharing, state.sharing ?? '');
}

export function connectQuestions(): void {
  const refuseLogin = () => (loginId === null ? undefined : mellow.send({ type: 'refuse-login', id: loginId }));
  const refuseShare = () => (shareId === null ? undefined : mellow.send({ type: 'refuse-share', id: shareId }));
  login.addEventListener('submit', (event) => {
    event.preventDefault();
    if (loginId !== null) mellow.send({ type: 'log-in', id: loginId, name: name.value, password: password.value });
    password.value = '';
  });
  share.addEventListener('submit', (event) => {
    event.preventDefault();
    const chosen = share.querySelector<HTMLInputElement>('[type=radio]:checked');
    if (shareId !== null && chosen) mellow.send({ type: 'share', id: shareId, source: chosen.value, audio: chosen.hasAttribute('data-screen') && sound.checked });
  });
  share.addEventListener('change', showChoice);
  find('#login-refuse').addEventListener('click', refuseLogin);
  find('#share-refuse').addEventListener('click', refuseShare);
  find('#sharing').addEventListener('click', () => mellow.send({ type: 'stop-sharing' }));
  for (const [form, refuse] of [[login, refuseLogin], [share, refuseShare]] as const) {
    form.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') refuse();
    });
  }
}
