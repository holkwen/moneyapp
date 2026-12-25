// Everything is kept in the browser's IndexedDB on this device.
let db, seen; // seen: the revision this tab last read or wrote. Every write gives the data a new one.
const channel = globalThis.BroadcastChannel && new BroadcastChannel("money"); // tells other tabs about a write

const done = tx => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onabort = tx.onerror = () => reject(tx.error ?? new Error("Saving failed."));
});
const result = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

export async function open() {
  const request = indexedDB.open("money", 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore("entries", { keyPath: "id" });
    request.result.createObjectStore("meta");
  };
  db = await result(request);
  return load();
}

export async function load() {
  const tx = db.transaction(["entries", "meta"]);
  const [entries, meta, revision] = await Promise.all([
    result(tx.objectStore("entries").getAll()), result(tx.objectStore("meta").get("meta")), result(tx.objectStore("meta").get("revision"))]);
  seen = revision;
  return { entries, meta };
}

/** Whether another tab saved something since this one last read or wrote. */
export const outdated = async () => await result(db.transaction("meta").objectStore("meta").get("revision")) !== seen;

export const onOtherTab = f => channel?.addEventListener("message", f);

async function finish(tx) {
  const revision = crypto.randomUUID();
  tx.objectStore("meta").put(revision, "revision");
  await done(tx);
  seen = revision;
  channel?.postMessage("saved");
}

/** Saves one change (`put` can be several entries) together with the bookkeeping, so both succeed or neither does. */
export async function save({ put, remove, meta }) {
  const tx = db.transaction(["entries", "meta"], "readwrite");
  if (put) for (const e of [put].flat()) tx.objectStore("entries").put(e);
  if (remove) tx.objectStore("entries").delete(remove);
  tx.objectStore("meta").put(meta, "meta");
  await finish(tx);
}

export async function replaceAll(entries, meta) {
  const tx = db.transaction(["entries", "meta"], "readwrite");
  const store = tx.objectStore("entries");
  store.clear();
  for (const e of entries) store.put(e);
  tx.objectStore("meta").put(meta, "meta");
  await finish(tx);
}
