// IndexedDB persistence layer for offline-first inspection data & photos.

const DB_NAME = 'home_inspect_db_v1';
const DB_VERSION = 1;

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('photos')) {
        const photoStore = db.createObjectStore('photos', { keyPath: 'id' });
        photoStore.createIndex('slotId', 'slotId', { unique: false });
        photoStore.createIndex('stageId', 'stageId', { unique: false });
      }
      if (!db.objectStoreNames.contains('slots')) {
        db.createObjectStore('slots', { keyPath: 'slotId' });
      }
      if (!db.objectStoreNames.contains('customSlots')) {
        db.createObjectStore('customSlots', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('kv')) {
        db.createObjectStore('kv', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
  });
}

function reqPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllPhotos() {
  const db = await openDB();
  const tx = db.transaction('photos', 'readonly');
  const items = await reqPromise(tx.objectStore('photos').getAll());
  return items.sort((a, b) => a.createdAt - b.createdAt);
}

export async function addPhoto(record) {
  const db = await openDB();
  const tx = db.transaction('photos', 'readwrite');
  tx.objectStore('photos').put(record);
  await txDone(tx);
  return record;
}

export async function updatePhoto(record) {
  return addPhoto(record);
}

export async function deletePhoto(photoId) {
  const db = await openDB();
  const tx = db.transaction('photos', 'readwrite');
  tx.objectStore('photos').delete(photoId);
  await txDone(tx);
}

export async function getAllSlotStates() {
  const db = await openDB();
  const tx = db.transaction('slots', 'readonly');
  const rows = await reqPromise(tx.objectStore('slots').getAll());
  const map = {};
  for (const r of rows) map[r.slotId] = r;
  return map;
}

export async function saveSlotState(state) {
  const db = await openDB();
  const tx = db.transaction('slots', 'readwrite');
  tx.objectStore('slots').put(state);
  await txDone(tx);
}

export async function getAllCustomSlots() {
  const db = await openDB();
  const tx = db.transaction('customSlots', 'readonly');
  const items = await reqPromise(tx.objectStore('customSlots').getAll());
  return items.sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveCustomSlot(slot) {
  const db = await openDB();
  const tx = db.transaction('customSlots', 'readwrite');
  tx.objectStore('customSlots').put(slot);
  await txDone(tx);
}

export async function deleteCustomSlot(slotId) {
  const db = await openDB();
  const tx = db.transaction(['customSlots', 'slots', 'photos'], 'readwrite');
  tx.objectStore('customSlots').delete(slotId);
  tx.objectStore('slots').delete(slotId);
  const idx = tx.objectStore('photos').index('slotId');
  const keys = await reqPromise(idx.getAllKeys(slotId));
  for (const k of keys) tx.objectStore('photos').delete(k);
  await txDone(tx);
}

export async function getKV(key, fallback = null) {
  const db = await openDB();
  const tx = db.transaction('kv', 'readonly');
  const row = await reqPromise(tx.objectStore('kv').get(key));
  return row ? row.value : fallback;
}

export async function setKV(key, value) {
  const db = await openDB();
  const tx = db.transaction('kv', 'readwrite');
  tx.objectStore('kv').put({ key, value });
  await txDone(tx);
}

export async function clearAllData() {
  const db = await openDB();
  const tx = db.transaction(['photos', 'slots', 'customSlots', 'kv'], 'readwrite');
  tx.objectStore('photos').clear();
  tx.objectStore('slots').clear();
  tx.objectStore('customSlots').clear();
  tx.objectStore('kv').clear();
  await txDone(tx);
}
