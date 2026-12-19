// Everything is kept in the browser's IndexedDB on this device.
let db;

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
  const tx = db.transaction(["entries", "meta"]);
  const [entries, meta] = await Promise.all([
    result(tx.objectStore("entries").getAll()), result(tx.objectStore("meta").get("meta"))]);
  return { entries, meta };
}

/** Saves one change together with the bookkeeping, so both succeed or neither does. */
export async function save({ put, remove, meta }) {
  const tx = db.transaction(["entries", "meta"], "readwrite");
  if (put) tx.objectStore("entries").put(put);
  if (remove) tx.objectStore("entries").delete(remove);
  tx.objectStore("meta").put(meta, "meta");
  await done(tx);
}

export async function replaceAll(entries, meta) {
  const tx = db.transaction(["entries", "meta"], "readwrite");
  const store = tx.objectStore("entries");
  store.clear();
  for (const e of entries) store.put(e);
  tx.objectStore("meta").put(meta, "meta");
  await done(tx);
}
