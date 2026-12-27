import { parentPort, workerData } from 'node:worker_threads';
import { buildDangers, type HostList, read } from './danger-lists.ts';

const { lists, popular, shipped } = workerData as { lists: HostList[]; popular: Uint8Array; shipped: Uint8Array };
parentPort!.postMessage(new Uint8Array(buildDangers(lists, read(popular), read(shipped)).buffer));
