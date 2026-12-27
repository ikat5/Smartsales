// A second copy of the waiting work in IndexedDB. The browser writes localStorage to the disk some seconds later, so a phone that dies or
// a killed app can lose the newest work. This copy is on the disk before the page says "saved".
import type { Item } from "./outbox";

const STORE = "outbox", ROW = "items";
const ask = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

async function db(): Promise<IDBDatabase> {
  const r = indexedDB.open("salesgate", 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE);
  return ask(r);
}
export const hasJournal = () => typeof indexedDB !== "undefined";

/** Resolves when the list is on the disk. */
export async function saveJournal(items: Item[]): Promise<void> {
  const d = await db();
  try {
    await new Promise<void>((ok, no) => {
      const t = d.transaction(STORE, "readwrite", { durability: "strict" });
      t.objectStore(STORE).put(items, ROW);
      t.oncomplete = () => ok();
      t.onabort = t.onerror = () => no(t.error ?? new Error("The phone could not save this."));
    });
  } finally { d.close(); }
}
export async function loadJournal(): Promise<Item[]> {
  const d = await db();
  try { return ((await ask(d.transaction(STORE).objectStore(STORE).get(ROW))) as Item[] | undefined) ?? []; } finally { d.close(); }
}
