const DB_NAME = 'nest-ziwa-offline';
const STORE = 'pendingMutations';

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function enqueueOfflineMutation(path, options = {}) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).add({
      path,
      method: options.method || 'POST',
      body: options.body || null,
      headers: options.headers || {},
      status: 'PENDING',
      createdAt: new Date().toISOString()
    });
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

export async function pendingOfflineMutations() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function removeOfflineMutation(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

export async function syncOfflineMutations(apiUrl, token) {
  const pending = await pendingOfflineMutations();
  const results = [];
  for (const item of pending) {
    try {
      const response = await fetch(`${apiUrl}${item.path}`, {
        method: item.method,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...item.headers },
        body: item.body
      });
      if (response.status === 409) {
        results.push({ id: item.id, status: 'CONFLICT', item });
        continue;
      }
      if (!response.ok) {
        results.push({ id: item.id, status: 'FAILED', item });
        continue;
      }
      await removeOfflineMutation(item.id);
      results.push({ id: item.id, status: 'SYNCED', item });
    } catch {
      results.push({ id: item.id, status: 'FAILED', item });
    }
  }
  return results;
}
