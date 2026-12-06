const STORE = 'credentials';
const RECORD = 'admin';

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('ckzs-admin-login', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function accessRecord(mode, operation) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = operation(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export async function readRememberedLogin() {
  const record = await accessRecord('readonly', store => store.get(RECORD));
  if (!record) return null;
  const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: record.iv }, record.key, record.ciphertext);
  return JSON.parse(new TextDecoder().decode(bytes));
}

export async function rememberLogin(credentials) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = new TextEncoder().encode(JSON.stringify(credentials));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
  await accessRecord('readwrite', store => store.put({ key, iv, ciphertext }, RECORD));
}

export function forgetLogin() {
  return accessRecord('readwrite', store => store.delete(RECORD));
}
