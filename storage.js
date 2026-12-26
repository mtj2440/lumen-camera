// storage.js: fotos en IndexedDB, solo en este dispositivo.
let db;

function open() {
  return db ??= new Promise((ok, fail) => {
    const req = indexedDB.open('lumen', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('photos', { keyPath: 'id' });
    req.onsuccess = () => ok(req.result);
    req.onerror = () => { db = null; fail(req.error); };
  });
}

async function run(mode, action) {
  const tx = (await open()).transaction('photos', mode);
  const req = action(tx.objectStore('photos'));
  return new Promise((ok, fail) => {
    tx.oncomplete = () => ok(req.result);
    tx.onabort = tx.onerror = () => fail(tx.error);
  });
}

export const savePhoto = photo => run('readwrite', s => s.put(photo));
export const deletePhoto = id => run('readwrite', s => s.delete(id));
export const listPhotos = async () => (await run('readonly', s => s.getAll())).sort((a, b) => b.id - a.id);
