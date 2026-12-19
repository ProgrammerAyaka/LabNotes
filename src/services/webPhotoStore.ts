import { Platform } from 'react-native';

const DB_NAME = 'labnotes_web_media_v1';
const DB_VERSION = 1;
const STORE_NAME = 'photos';

export const IDB_PHOTO_URI_PREFIX = 'idb://labnotes-photos/';

export interface StoredWebPhotoRecord {
  filename: string;
  blob: Blob;
  mimeType: string;
  size: number;
  createdAt: number;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
const objectUrlCache = new Map<string, string>();

export function isWebIdbPhotoUri(uri?: string | null): boolean {
  return Boolean(uri && uri.startsWith(IDB_PHOTO_URI_PREFIX));
}

export function makeWebIdbPhotoUri(filename: string): string {
  return `${IDB_PHOTO_URI_PREFIX}${filename}`;
}

export function extractWebIdbFilename(uri: string): string | null {
  if (!isWebIdbPhotoUri(uri)) return null;
  const name = uri.slice(IDB_PHOTO_URI_PREFIX.length).trim();
  return name || null;
}

function getDb(): Promise<IDBDatabase | null> {
  if (Platform.OS !== 'web' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'filename' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        console.warn('[LabNotes] IndexedDB open failed:', req.error);
        resolve(null);
      };
    } catch (err) {
      console.warn('[LabNotes] IndexedDB unavailable:', err);
      resolve(null);
    }
  });

  return dbPromise;
}

export async function putWebPhoto(
  filename: string,
  blob: Blob
): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  const record: StoredWebPhotoRecord = {
    filename,
    blob,
    mimeType: blob.type || 'image/jpeg',
    size: blob.size,
    createdAt: Date.now(),
  };

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => {
        // Refresh cached ObjectURL if overwriting an existing filename
        const uri = makeWebIdbPhotoUri(filename);
        const oldUrl = objectUrlCache.get(uri);
        if (oldUrl && typeof URL !== 'undefined') {
          URL.revokeObjectURL(oldUrl);
          objectUrlCache.delete(uri);
        }
        resolve(true);
      };
      tx.onerror = () => {
        console.warn('[LabNotes] IndexedDB put photo failed:', tx.error);
        resolve(false);
      };
    } catch (err) {
      console.warn('[LabNotes] IndexedDB put exception:', err);
      resolve(false);
    }
  });
}

export async function getWebPhotoRecord(
  filename: string
): Promise<StoredWebPhotoRecord | null> {
  const db = await getDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(filename);
      req.onsuccess = () => {
        resolve((req.result as StoredWebPhotoRecord | undefined) ?? null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getWebPhotoBlob(uri: string): Promise<Blob | null> {
  const filename = extractWebIdbFilename(uri);
  if (!filename) return null;
  const rec = await getWebPhotoRecord(filename);
  return rec?.blob ?? null;
}

export function getCachedWebPhotoUrl(uri: string): string | null {
  return objectUrlCache.get(uri) ?? null;
}

export async function resolveWebPhotoUrl(uri: string): Promise<string | null> {
  if (!isWebIdbPhotoUri(uri)) return uri || null;
  const cached = objectUrlCache.get(uri);
  if (cached) return cached;

  const blob = await getWebPhotoBlob(uri);
  if (!blob || typeof URL === 'undefined') return null;

  const objectUrl = URL.createObjectURL(blob);
  objectUrlCache.set(uri, objectUrl);
  return objectUrl;
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read blob'));
    reader.readAsDataURL(blob);
  });
}

export async function readWebPhotoBase64(
  uri: string
): Promise<{ base64: string; mimeType: string } | null> {
  const blob = await getWebPhotoBlob(uri);
  if (!blob) return null;
  const base64 = await blobToBase64(blob);
  return {
    base64,
    mimeType: blob.type || 'image/jpeg',
  };
}

export async function deleteWebPhoto(filename: string): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  const uri = makeWebIdbPhotoUri(filename);
  const oldUrl = objectUrlCache.get(uri);
  if (oldUrl && typeof URL !== 'undefined') {
    URL.revokeObjectURL(oldUrl);
    objectUrlCache.delete(uri);
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(filename);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function listWebPhotos(): Promise<
  Array<{ filename: string; size: number; mimeType: string }>
> {
  const db = await getDb();
  if (!db) return [];

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = Array.isArray(req.result)
          ? (req.result as StoredWebPhotoRecord[])
          : [];
        resolve(
          items.map((item) => ({
            filename: item.filename,
            size: typeof item.size === 'number' ? item.size : item.blob?.size ?? 0,
            mimeType: item.mimeType || 'image/jpeg',
          }))
        );
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}
