import { parentPort, workerData } from 'node:worker_threads';
import { buildFilters, type FilterList } from './filter-lists.ts';

const { module, lists } = workerData as { module: WebAssembly.Module; lists: FilterList[] };
parentPort!.postMessage(buildFilters(module, lists));
