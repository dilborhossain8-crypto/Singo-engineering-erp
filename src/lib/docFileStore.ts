// Browser IndexedDB storage for uploaded Documents Store files (PDF, images, Office docs)
// Keeps Firestore records lightweight (<1KB) while enabling instant in-app preview & download.

const DB_NAME = 'singo_erp_documents_vault_v1';
const STORE_NAME = 'files';
const DB_VERSION = 1;

export interface StoredLocalDocFile {
  key: string;
  name: string;
  type: string;
  size: number;
  blob: Blob;
  savedAt: number;
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open document vault DB.'));
  });
}

export async function saveLocalDocFile(key: string, file: File): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const payload: StoredLocalDocFile = {
      key,
      name: file.name,
      type: file.type || 'application/octet-stream',
      size: file.size,
      blob: file,
      savedAt: Date.now(),
    };
    store.put(payload);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to save file locally.'));
    };
  });
}

export async function getLocalDocFile(key: string): Promise<StoredLocalDocFile | null> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(key);
    req.onsuccess = () => {
      db.close();
      resolve((req.result as StoredLocalDocFile | undefined) || null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error || new Error('Failed to load local file.'));
    };
  });
}

export async function deleteLocalDocFile(key: string): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Ignore local cleanup failures if file was uploaded on another device
  }
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function deriveFinancialYear(isoDate?: string): string {
  const dt = isoDate ? new Date(`${isoDate}T00:00:00`) : new Date();
  if (Number.isNaN(dt.getTime())) {
    const now = new Date();
    const y = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    return `FY ${y}-${String((y + 1) % 100).padStart(2, '0')}`;
  }
  const startYear = dt.getMonth() >= 3 ? dt.getFullYear() : dt.getFullYear() - 1;
  return `FY ${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

export const FINANCIAL_YEAR_OPTIONS = [
  'FY 2026-27',
  'FY 2025-26',
  'FY 2024-25',
  'FY 2023-24',
  'FY 2022-23',
] as const;

export interface ExpiryAlertInfo {
  daysLeft: number | null;
  level: 'none' | 'valid' | 'watch' | 'soon' | 'critical' | 'expired';
  label: string;
}

export function computeExpiryAlert(expiryDate?: string, alertDaysBefore = 60): ExpiryAlertInfo {
  if (!expiryDate) {
    return { daysLeft: null, level: 'none', label: 'No Expiry' };
  }
  const target = new Date(`${expiryDate}T00:00:00`);
  if (Number.isNaN(target.getTime())) {
    return { daysLeft: null, level: 'none', label: 'No Expiry' };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  const lead = Math.max(15, alertDaysBefore || 60);

  if (diffDays < 0) {
    return { daysLeft: diffDays, level: 'expired', label: `Expired ${Math.abs(diffDays)}d ago` };
  }
  if (diffDays === 0) {
    return { daysLeft: 0, level: 'critical', label: 'Expires Today' };
  }
  if (diffDays <= 15) {
    return { daysLeft: diffDays, level: 'critical', label: `Expires in ${diffDays}d` };
  }
  if (diffDays <= 30) {
    return { daysLeft: diffDays, level: 'soon', label: `Expires in ${diffDays}d` };
  }
  if (diffDays <= lead) {
    return { daysLeft: diffDays, level: 'watch', label: `Due in ${diffDays}d` };
  }
  return { daysLeft: diffDays, level: 'valid', label: `Valid (${diffDays}d left)` };
}
