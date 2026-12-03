/**
 * User-scoped localStorage helper.
 *
 * Every feature store and the SQL-engine persistence layer call `getUserKey(baseKey)`
 * to produce a key like `querycraft:guest:sandbox`.
 */

/** Prefix for all QueryCraft localStorage keys. */
export function getUserStoragePrefix(): string {
  return 'querycraft:guest:';
}

/** Build a user-scoped localStorage key from a base name. */
export function getUserKey(baseKey: string): string {
  return `${getUserStoragePrefix()}${baseKey}`;
}

/** All base key names used across the app, centralised in one place. */
export const STORAGE_BASE_KEYS = {
  sandbox: 'sandbox',
  algebra: 'algebra',
  trc: 'trc',
  er: 'er',
  normalizer: 'normalizer',
  normalizerStudio: 'normalizer-studio',
  generator: 'generator',
  session: 'session',
  engineState: 'engine-state',
  activeDatabase: 'active-database',
  activeUser: 'active-user',
} as const;

/**
 * Zustand-compatible StateStorage that prefixes keys with the QueryCraft namespace.
 *
 * Zustand's `createJSONStorage` wraps a `StateStorage` (which deals with raw
 * strings) into a full `PersistStorage` (which wraps values in `StorageValue`).
 */
export const userScopedStateStorage = {
  getItem(name: string): string | null {
    if (typeof window === 'undefined') return null;
    try {
      return localStorage.getItem(getUserKey(name));
    } catch {
      return null;
    }
  },

  setItem(name: string, value: string): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(getUserKey(name), value);
    } catch {
      // localStorage unavailable or quota exceeded
    }
  },

  removeItem(name: string): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.removeItem(getUserKey(name));
    } catch {
      // localStorage unavailable
    }
  },
};
