// IndexedDB wrapper. Stores:
//   events  key [storeId, seq]  — watch detection events (overwrite = no duplicates)
//   devices key storeId         — { storeId, lastSeq } per watch event store
//   notes   auto key            — app-side log lines (e.g. events lost to watch overflow)

const DB_NAME = 'synapse';
const DB_VERSION = 1;
let dbPromise;

function open() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      const ev = db.createObjectStore('events', { keyPath: ['storeId', 'seq'] });
      ev.createIndex('startUtc', 'startUtc');
      db.createObjectStore('devices', { keyPath: 'storeId' });
      db.createObjectStore('notes', { autoIncrement: true });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function run(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  }));
}

export const get = (store, key) => run(store, 'readonly', (s) => s.get(key));
export const put = (store, value) => run(store, 'readwrite', (s) => s.put(value));
export const add = (store, value) => run(store, 'readwrite', (s) => s.add(value));
export const getAll = (store) => run(store, 'readonly', (s) => s.getAll());
