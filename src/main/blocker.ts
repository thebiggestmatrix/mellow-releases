export type FilterList = { text: string; trusted: boolean };
export type WebRequest = { url: string; type: string; source: string; method: string };
export type Verdict = { block: boolean; redirect: string | null; rewritten: string | null };
export type PageRules = { hide: string[]; procedural: string[]; exceptions: string[]; script: string; generichide: boolean };

type Engine = {
  memory: WebAssembly.Memory;
  reserve(length: number): number;
  output_length(): number;
  parse(pointer: number, length: number): number;
  load(pointer: number, length: number): number;
  use_resources(pointer: number, length: number): number;
  ask(pointer: number, length: number): number;
};

const trustedScripts = 1;
const types: Record<string, string> = { mainFrame: 'document', subFrame: 'subdocument', cspReport: 'csp_report', webSocket: 'websocket' };

export class Blocker {
  readonly #engine: Engine;

  constructor(module: WebAssembly.Module) {
    this.#engine = new WebAssembly.Instance(module, {}).exports as Engine;
  }

  parse(lists: FilterList[]): Buffer {
    return this.#read(this.#engine.parse(...this.#give(JSON.stringify(lists.map(({ text, trusted }) => [text, trusted ? trustedScripts : 0])))));
  }

  load(saved: Uint8Array): boolean {
    return this.#engine.load(...this.#give(saved)) === 1;
  }

  useResources(resources: string): boolean {
    return this.#engine.use_resources(...this.#give(resources)) === 1;
  }

  request({ type, ...request }: WebRequest): Verdict | null {
    return this.#ask({ ask: 'request', type: types[type] ?? type, ...request });
  }

  policy({ url, type, source }: WebRequest): string | null {
    return this.#ask({ ask: 'policy', url, source, type: types[type] ?? type });
  }

  page(url: string): PageRules | null {
    return this.#ask({ ask: 'page', url });
  }

  names(classes: string[], ids: string[], exceptions: string[]): string[] {
    return this.#ask({ ask: 'names', classes, ids, exceptions }) ?? [];
  }

  #ask<Answer>(question: object): Answer | null {
    return JSON.parse(this.#read(this.#engine.ask(...this.#give(JSON.stringify(question)))).toString()) as Answer | null;
  }

  #give(input: string | Uint8Array): [number, number] {
    const bytes = typeof input === 'string' ? Buffer.from(input) : input;
    const pointer = this.#engine.reserve(bytes.length);
    new Uint8Array(this.#engine.memory.buffer, pointer >>> 0, bytes.length).set(bytes);
    return [pointer, bytes.length];
  }

  #read(pointer: number): Buffer {
    return Buffer.from(new Uint8Array(this.#engine.memory.buffer, pointer >>> 0, this.#engine.output_length()));
  }
}
