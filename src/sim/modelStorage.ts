import { CustomVehicleConfig } from '../types/simulator';

const CONFIG_KEY = 'apex-drive-custom-vehicle-v1';
const DB_NAME = 'apex-drive-models-db';
const DB_VERSION = 1;
const STORE_NAME = 'bundles';
const ACTIVE_BUNDLE_KEY = 'active-vehicle-bundle';

export interface StoredModelFile {
  name: string;
  type: string;
  buffer: ArrayBuffer;
}

export interface StoredModelBundle {
  primaryFileName: string;
  files: StoredModelFile[];
  savedAt: number;
}

export function saveCustomVehicleConfig(config: CustomVehicleConfig | null): void {
  try {
    if (!config) {
      localStorage.removeItem(CONFIG_KEY);
    } else {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadCustomVehicleConfig(): CustomVehicleConfig | null {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CustomVehicleConfig>;
    if (!parsed || typeof parsed !== 'object' || !parsed.modelName || !parsed.format) {
      return null;
    }
    return {
      enabled: Boolean(parsed.enabled),
      modelName: parsed.modelName,
      format: parsed.format,
      transform: {
        position: Array.isArray(parsed.transform?.position) && parsed.transform.position.length === 3
          ? [Number(parsed.transform.position[0]) || 0, Number(parsed.transform.position[1]) || 0, Number(parsed.transform.position[2]) || 0]
          : [0, 0, 0],
        rotationDeg: Array.isArray(parsed.transform?.rotationDeg) && parsed.transform.rotationDeg.length === 3
          ? [Number(parsed.transform.rotationDeg[0]) || 0, Number(parsed.transform.rotationDeg[1]) || 0, Number(parsed.transform.rotationDeg[2]) || 0]
          : [0, 0, 0],
        scale: typeof parsed.transform?.scale === 'number' && parsed.transform.scale > 0
          ? parsed.transform.scale
          : 1,
      },
      wheels: {
        fl: parsed.wheels?.fl ?? null,
        fr: parsed.wheels?.fr ?? null,
        rl: parsed.wheels?.rl ?? null,
        rr: parsed.wheels?.rr ?? null,
      },
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

function openModelsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function filesToStoredBundle(
  primaryFileName: string,
  files: File[]
): Promise<StoredModelBundle> {
  const entries: StoredModelFile[] = await Promise.all(
    files.map(async (f) => ({
      name: f.name,
      type: f.type || 'application/octet-stream',
      buffer: await f.arrayBuffer(),
    }))
  );
  return {
    primaryFileName,
    files: entries,
    savedAt: Date.now(),
  };
}

export async function saveImportedModelBundle(bundle: StoredModelBundle): Promise<void> {
  try {
    const db = await openModelsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(bundle, ACTIVE_BUNDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to store 3D model bundle'));
    });
    db.close();
  } catch (err) {
    console.warn('Could not persist model binary bundle to IndexedDB:', err);
  }
}

export async function loadImportedModelBundle(): Promise<StoredModelBundle | null> {
  try {
    const db = await openModelsDb();
    const bundle = await new Promise<StoredModelBundle | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(ACTIVE_BUNDLE_KEY);
      req.onsuccess = () => resolve((req.result as StoredModelBundle | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('Failed to read stored model'));
    });
    db.close();
    return bundle;
  } catch {
    return null;
  }
}

export async function clearImportedModelBundle(): Promise<void> {
  saveCustomVehicleConfig(null);
  try {
    const db = await openModelsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(ACTIVE_BUNDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear stored model'));
    });
    db.close();
  } catch {
    // Ignore cleanup errors
  }
}
