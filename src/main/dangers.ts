import { app, session } from 'electron';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { refreshDaily } from './daily.ts';
import { downloadHosts, isListed, read } from './danger-lists.ts';

export class Dangers {
  readonly #dist = path.join(app.getAppPath(), 'dist');
  readonly #shipped = path.join(this.#dist, 'dangers.bin');
  #hosts: BigUint64Array;

  constructor() {
    const updated = path.join(app.getPath('userData'), 'dangers.bin');
    this.#hosts = read(readFileSync(existsSync(updated) ? updated : this.#shipped));
    refreshDaily(updated, () => this.#download());
  }

  has(host: string): boolean {
    return isListed(this.#hosts, host);
  }

  async #download(): Promise<Uint8Array> {
    const service = session.fromPartition('mellow-service');
    const lists = await downloadHosts((url) => service.fetch(url, { credentials: 'omit', cache: 'no-store' }));
    const [popular, shipped] = [path.join(this.#dist, 'popular.bin'), this.#shipped].map((file) => readFileSync(file));
    const worker = new Worker(path.join(this.#dist, 'dangers-worker.cjs'), { workerData: { lists, popular, shipped } });
    const [saved] = (await once(worker, 'message')) as [Uint8Array];
    this.#hosts = read(saved);
    return saved;
  }
}
