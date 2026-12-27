import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { isProfileId, mainProfile, oneOf, type Profile, profileColors, profileNameOf } from '../shared/commands.ts';
import { readJson, writeJson } from './json-file.ts';

export { mainProfile };

function readProfile(value: unknown): Profile[] {
  const { id, name, color } = (value ?? {}) as Record<string, unknown>;
  return isProfileId(id) ? [{ id, name: profileNameOf(name), color: oneOf(profileColors, color) ?? profileColors[0] }] : [];
}

export class Profiles {
  readonly #root: string;
  readonly #file: string;
  #list: Profile[];
  #removed: string[];
  #last: string;

  constructor(root: string) {
    this.#root = root;
    this.#file = path.join(root, 'profiles.json');
    const saved = (readJson(this.#file) ?? {}) as Record<string, unknown>;
    const all = [...(Array.isArray(saved.profiles) ? saved.profiles : []), { id: mainProfile }].flatMap(readProfile);
    const unique = new Map(all.toReversed().map((profile) => [profile.id, profile]));
    this.#list = [unique.get(mainProfile)!, ...all.filter((profile) => profile.id !== mainProfile && unique.get(profile.id) === profile)];
    this.#removed = (Array.isArray(saved.removed) ? saved.removed : []).filter((id) => isProfileId(id) && !this.has(id));
    this.#last = this.has(saved.last) ? saved.last : mainProfile;
  }

  get list(): Profile[] {
    return this.#list;
  }

  get last(): string {
    return this.#last;
  }

  has(id: unknown): id is string {
    return this.#list.some((profile) => profile.id === id);
  }

  folder(id: string): string {
    return id === mainProfile ? this.#root : path.join(this.#root, 'profiles', id);
  }

  partition(id: string): string {
    return id === mainProfile ? 'web' : `profile-${id}`;
  }

  add(name: string, color: Profile['color']): string {
    const id = randomUUID();
    this.#list = [...this.#list, { id, name, color }];
    this.#save();
    return id;
  }

  change(id: string, name: string, color: Profile['color']): void {
    if (!this.has(id)) return;
    this.#list = this.#list.map((profile) => (profile.id === id ? { id, name, color } : profile));
    this.#save();
  }

  use(id: string): void {
    if (!this.has(id) || this.#last === id) return;
    this.#last = id;
    this.#save();
  }

  remove(id: string): void {
    if (!this.has(id) || id === mainProfile) return;
    this.#list = this.#list.filter((profile) => profile.id !== id);
    this.#removed.push(id);
    if (this.#last === id) this.#last = mainProfile;
    this.#save();
  }

  async forget(id: string): Promise<void> {
    if (!this.#removed.includes(id)) return;
    try {
      for (const folder of [this.folder(id), path.join(this.#root, 'Partitions', this.partition(id))]) await rm(folder, { recursive: true, force: true });
    } catch (error) {
      return console.error('Files of a removed profile will be deleted at the next start', error);
    }
    this.#removed = this.#removed.filter((other) => other !== id);
    this.#save();
  }

  async forgetRemoved(): Promise<void> {
    for (const id of [...this.#removed]) await this.forget(id);
  }

  #save(): void {
    try {
      writeJson(this.#file, { profiles: this.#list, removed: this.#removed, last: this.#last });
    } catch (error) {
      console.error('Profiles were not saved', error);
    }
  }
}
