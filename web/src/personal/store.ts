/** Persistencia local en IndexedDB: los recuerdos nunca salen del navegador. */
import type { PersonalConfig } from './types';

const DB = 'gesture-lab';
const STORE = 'personal';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => {
      db.close();
      resolve(req ? req.result : undefined);
    };
    t.onerror = () => {
      db.close();
      reject(t.error);
    };
  });
}

export interface StoredPersonal {
  config: Omit<PersonalConfig, 'photos'>;
  photos: Blob[];
}

export async function loadStored(): Promise<StoredPersonal | null> {
  if (!('indexedDB' in window)) return null;
  try {
    const v = await tx<StoredPersonal | undefined>('readonly', (s) => s.get('content'));
    return v ?? null;
  } catch {
    return null;
  }
}

export async function saveStored(data: StoredPersonal): Promise<void> {
  await tx('readwrite', (s) => s.put(data, 'content'));
}

export async function clearStored(): Promise<void> {
  await tx('readwrite', (s) => s.delete('content'));
}
