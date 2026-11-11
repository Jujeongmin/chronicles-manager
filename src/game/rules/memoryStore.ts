import type { Row, Store } from "./service";

// A Store in plain memory, for tests and as the base of the offline mode.
export class MemoryStore implements Store {
  users: Record<string, Record<string, unknown>> = {};
  collections: Record<string, Row[]> = {};
  private nextId = 1;
  private tail: Promise<unknown> = Promise.resolve();

  async getUser(account: string): Promise<Record<string, unknown>> {
    return JSON.parse(JSON.stringify(this.users[account] ?? {})) as Record<string, unknown>;
  }

  async setUser(account: string, patch: Record<string, unknown>): Promise<void> {
    this.users[account] = { ...(this.users[account] ?? {}), ...JSON.parse(JSON.stringify(patch)) };
  }

  async add(collection: string, row: Record<string, unknown>): Promise<string> {
    // Unique also across a reload of a saved store (offline mode).
    const id = `row${Date.now().toString(36)}-${this.nextId++}`;
    (this.collections[collection] ??= []).push({ ...row, __id: id });
    return id;
  }

  // Merges, as Verse8's updateCollectionItem does.
  async update(collection: string, id: string, row: Record<string, unknown>): Promise<void> {
    const list = (this.collections[collection] ??= []);
    const i = list.findIndex((r) => r.__id === id);
    if (i >= 0) list[i] = { ...list[i], ...JSON.parse(JSON.stringify(row)), __id: id };
  }

  async get(collection: string, id: string): Promise<Row | null> {
    const row = (this.collections[collection] ?? []).find((r) => r.__id === id);
    return row ? (JSON.parse(JSON.stringify(row)) as Row) : null;
  }

  async findBy(collection: string, field: string, value: string, limit: number): Promise<Row[]> {
    return (this.collections[collection] ?? []).filter((r) => r[field] === value).slice(0, limit);
  }

  async topBy(collection: string, field: string, limit: number): Promise<Row[]> {
    return [...(this.collections[collection] ?? [])].sort((a, b) => Number(b[field]) - Number(a[field])).slice(0, limit);
  }

  lock<T>(_key: string, fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn, fn);
    this.tail = run.catch(() => undefined);
    return run;
  }
}
