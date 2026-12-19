import type { CookingSession } from "./cookingSession";

export const cookingStorageKey = "k-stolu:cooking:v1";

export function saveCooking(session: CookingSession | null) {
  const value = JSON.stringify(session);
  localStorage.setItem(cookingStorageKey, value);
  return value;
}

async function withIndexedDbLock<T>(key: string, write: () => T): Promise<T> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(key, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("writes");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    // The readwrite transaction serializes the synchronous storage update
    // with writes in other tabs when Web Locks are unavailable.
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction("writes", "readwrite");
      transaction.onabort = () => reject(transaction.error);
      transaction.objectStore("writes").count().onsuccess = () => {
        try {
          resolve(write());
        } catch (error) {
          reject(error);
        }
      };
    });
  } finally {
    database.close();
  }
}

export async function withStorageLock<T>(
  key: string,
  write: (locked: boolean) => T,
) {
  let entered = false;
  const onLock = () => {
    entered = true;
    return write(true);
  };
  try {
    return navigator.locks
      ? await navigator.locks.request(key, onLock)
      : await withIndexedDbLock(key, onLock);
  } catch (error) {
    if (entered) throw error;
    return write(false);
  }
}
