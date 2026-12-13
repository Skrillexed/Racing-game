import { CustomEngineSoundConfig } from '../types/simulator';

const SOUND_CONFIG_KEY = 'apex-drive-engine-sound-v1';
const SOUND_DB_NAME = 'apex-drive-audio-db';
const SOUND_DB_VERSION = 1;
const SOUND_STORE_NAME = 'sounds';
const ACTIVE_SOUND_KEY = 'active-engine-sound';

export interface StoredEngineSound {
  fileName: string;
  mimeType: string;
  format: 'wav' | 'mp3' | 'ogg';
  buffer: ArrayBuffer;
  baseRpm: number;
  durationSec: number;
  savedAt: number;
}

export function saveEngineSoundConfig(config: CustomEngineSoundConfig | null): void {
  try {
    if (!config) {
      localStorage.removeItem(SOUND_CONFIG_KEY);
    } else {
      localStorage.setItem(SOUND_CONFIG_KEY, JSON.stringify(config));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadEngineSoundConfig(): CustomEngineSoundConfig | null {
  try {
    const raw = localStorage.getItem(SOUND_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CustomEngineSoundConfig>;
    if (!parsed || typeof parsed !== 'object' || !parsed.fileName || !parsed.format) {
      return null;
    }
    return {
      enabled: Boolean(parsed.enabled),
      fileName: parsed.fileName,
      format: parsed.format,
      mimeType: parsed.mimeType || 'audio/mpeg',
      baseRpm: typeof parsed.baseRpm === 'number' && parsed.baseRpm >= 600 ? parsed.baseRpm : 1800,
      durationSec: typeof parsed.durationSec === 'number' ? parsed.durationSec : 0,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

function openSoundDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this browser.'));
      return;
    }
    const req = indexedDB.open(SOUND_DB_NAME, SOUND_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SOUND_STORE_NAME)) {
        db.createObjectStore(SOUND_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open audio database.'));
  });
}

export async function saveEngineSoundToDb(entry: StoredEngineSound): Promise<void> {
  const db = await openSoundDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SOUND_STORE_NAME, 'readwrite');
      tx.objectStore(SOUND_STORE_NAME).put(entry, ACTIVE_SOUND_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save audio file to IndexedDB.'));
    });
  } finally {
    db.close();
  }
}

export async function loadEngineSoundFromDb(): Promise<StoredEngineSound | null> {
  try {
    const db = await openSoundDb();
    try {
      return await new Promise<StoredEngineSound | null>((resolve, reject) => {
        const tx = db.transaction(SOUND_STORE_NAME, 'readonly');
        const req = tx.objectStore(SOUND_STORE_NAME).get(ACTIVE_SOUND_KEY);
        req.onsuccess = () => resolve((req.result as StoredEngineSound | undefined) ?? null);
        req.onerror = () => reject(req.error ?? new Error('Failed to read saved engine audio.'));
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function clearEngineSoundFromDb(): Promise<void> {
  saveEngineSoundConfig(null);
  try {
    const db = await openSoundDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(SOUND_STORE_NAME, 'readwrite');
        tx.objectStore(SOUND_STORE_NAME).delete(ACTIVE_SOUND_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to remove saved audio.'));
      });
    } finally {
      db.close();
    }
  } catch {
    // Ignore cleanup failures
  }
}
