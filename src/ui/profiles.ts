import { mainProfile, type UiState } from '../shared/commands.ts';
import { type Messages, withName } from '../shared/i18n.ts';
import { createRoster } from './roster.ts';

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const people = createRoster('profile', (texts) => ({ named: texts.namedProfile, change: texts.changeNamedProfile, remove: texts.removeNamedProfile, missing: texts.profileNameMissing }));
const spaces = createRoster('space', (texts) => ({ named: texts.namedSpace, change: texts.changeNamedSpace, remove: texts.removeNamedSpace, missing: texts.spaceNameMissing }));

export function renderProfiles(state: UiState, texts: Messages): void {
  people.render(state.profiles.map((each) => ({ ...each, detail: each.id === state.profile ? texts.thisWindow : '', isFixed: each.id === mainProfile })), state.profile, find('#profile-button'), texts);
  const button = find('#space-button');
  const isOnly = state.spaces.length < 2;
  const open = spaces.render(state.spaces.map(({ count, ...each }) => ({ ...each, detail: withName(texts.tabsInSpace, String(count)), isFixed: isOnly })), state.space, button, texts)!;
  button.dataset.color = open.color;
  button.querySelector('.title')!.textContent = open.name;
}

export function connectProfiles(texts: () => Messages): void {
  people.connect(texts);
  spaces.connect(texts);
}
