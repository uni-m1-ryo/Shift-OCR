import { DRAFT_TTL_DAYS, type Draft } from "@/domain/draft";

export interface KvBackend {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export function memoryBackend(): KvBackend {
  const values = new Map<string, unknown>();
  return {
    async get(key) { return structuredClone(values.get(key)); },
    async set(key, value) { values.set(key, structuredClone(value)); },
    async delete(key) { values.delete(key); },
    async keys() { return [...values.keys()]; },
  };
}

export function indexedDbBackend(dbName = "shiftocr"): KvBackend {
  if (typeof indexedDB === "undefined") throw new Error("IndexedDB を利用できません。");
  const store = "drafts";
  const database = new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(dbName, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(store);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });

  async function run<T>(mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T>) {
    const db = await database;
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const request = action(tx.objectStore(store));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  }

  return {
    get: key => run("readonly", s => s.get(key)),
    async set(key, value) { await run("readwrite", s => s.put(value, key)); },
    async delete(key) { await run("readwrite", s => s.delete(key)); },
    async keys() { return (await run("readonly", s => s.getAllKeys())).map(String); },
  };
}

const ttl = DRAFT_TTL_DAYS * 86_400_000;
const prefix = "draft:";
const imagePrefix = "image:";

export class DraftStore {
  constructor(private backend: KvBackend, private now: () => Date = () => new Date()) {}

  async saveDraft(d: Draft): Promise<void> {
    await this.backend.set(prefix + d.id, d);
  }

  private async read(id: string) {
    return (await this.backend.get(prefix + id) as Draft | undefined) ?? null;
  }

  private expired(d: Draft) {
    return this.now().getTime() - Date.parse(d.updated_at) >= ttl;
  }

  async loadDraft(id: string): Promise<Draft | null> {
    const draft = await this.read(id);
    if (!draft || !this.expired(draft)) return draft;
    await this.remove(draft);
    return null;
  }

  private async ids() {
    return (await this.backend.keys()).filter(k => k.startsWith(prefix)).map(k => k.slice(prefix.length));
  }

  async listDrafts(): Promise<Draft[]> {
    const drafts = await Promise.all((await this.ids()).map(id => this.loadDraft(id)));
    return drafts.filter(d => d !== null).sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  }

  private async remove(d: Draft) {
    if (d.image_key !== null) await this.backend.delete(imagePrefix + d.image_key);
    await this.backend.delete(prefix + d.id);
  }

  async deleteDraft(id: string): Promise<void> {
    const draft = await this.read(id);
    if (draft) await this.remove(draft);
  }

  async saveImage(key: string, blob: Blob): Promise<void> {
    await this.backend.set(imagePrefix + key, blob);
  }

  async loadImage(key: string): Promise<Blob | null> {
    return (await this.backend.get(imagePrefix + key) as Blob | undefined) ?? null;
  }

  async purgeExpired(): Promise<number> {
    let count = 0;
    for (const id of await this.ids()) {
      const draft = await this.read(id);
      if (draft && this.expired(draft)) {
        await this.remove(draft);
        count++;
      }
    }
    return count;
  }

  async clearAll(): Promise<void> {
    for (const key of await this.backend.keys()) {
      if (key.startsWith(prefix) || key.startsWith(imagePrefix)) await this.backend.delete(key);
    }
  }
}
