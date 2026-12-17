import { del, get, set } from 'idb-keyval'
import type { PersistStorage, StorageValue } from 'zustand/middleware'

/** Zustand persist storage on IndexedDB. Values are stored by structured clone, so Dates survive. */
export function idbStorage<S>(): PersistStorage<S> {
  return {
    getItem: async (name) => ((await get(name)) as StorageValue<S> | undefined) ?? null,
    setItem: (name, value) => set(name, value),
    removeItem: (name) => del(name),
  }
}
