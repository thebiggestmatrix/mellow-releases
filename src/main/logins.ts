import { isInsecure } from '../shared/address.ts';
import type { Login } from '../shared/commands.ts';

type Answer = (name?: string, password?: string) => void;
type Waiting = Login & { key: string; answer: Answer };

let nextId = 1;

export class Logins {
  #waiting: Waiting[] = [];
  readonly #refused = new Set<string>();

  get first(): Login | null {
    const [waiting] = this.#waiting;
    if (!waiting) return null;
    const { id, host, isProxy, isWrong, isOpen } = waiting;
    return { id, host, isProxy, isWrong, isOpen };
  }

  ask({ url, firstAuthAttempt }: Pick<Electron.AuthenticationResponseDetails, 'url' | 'firstAuthAttempt'>, { isProxy, host, port, realm }: Electron.AuthInfo, answer: Answer): void {
    const key = JSON.stringify([isProxy, host, port, realm]);
    if (this.#refused.has(key)) return answer();
    this.#waiting.push({
      id: nextId++,
      host: isProxy ? `${host}:${port}` : (URL.parse(url)?.host ?? host),
      isProxy,
      isWrong: !firstAuthAttempt,
      isOpen: isProxy || isInsecure(url),
      key,
      answer,
    });
  }

  answer(id: number, name: string, password: string): void {
    for (const { answer } of this.#take(id)) answer(name, password);
  }

  refuse(id: number): void {
    for (const { key, answer } of this.#take(id)) {
      this.#refused.add(key);
      answer();
    }
  }

  clear(): void {
    this.#refused.clear();
    for (const { answer } of this.#waiting.splice(0)) answer();
  }

  #take(id: number): Waiting[] {
    const key = this.#waiting.find((waiting) => waiting.id === id)?.key;
    const { yes = [], no = [] } = Object.groupBy(this.#waiting, (waiting) => (waiting.key === key ? 'yes' : 'no'));
    this.#waiting = no;
    return yes;
  }
}
