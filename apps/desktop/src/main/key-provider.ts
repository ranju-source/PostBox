import { safeStorage } from 'electron';
import type { KeyProvider } from '@postbox/storage';

export const safeStorageKeyProvider: KeyProvider = {
  async isSecure() {
    // Without a keyring, Chromium falls back to a published password but still reports success.
    if (process.platform === 'linux') {
      const backend = safeStorage.getSelectedStorageBackend();
      if (backend === 'basic_text' || backend === 'unknown') return false;
    }
    return safeStorage.isAsyncEncryptionAvailable();
  },
  wrap: (key) => safeStorage.encryptStringAsync(key.toString('base64')),
  async unwrap(wrapped) {
    const { result } = await safeStorage.decryptStringAsync(wrapped);
    return Buffer.from(result, 'base64');
  },
};
