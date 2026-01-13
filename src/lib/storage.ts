import { get, set, del, clear } from 'idb-keyval'

export const storage = {
  async get<T>(key: string, fallback: T): Promise<T> {
    try {
      const v = await get(key)
      return (v as T) ?? fallback
    } catch {
      return fallback
    }
  },
  async set<T>(key: string, value: T): Promise<void> {
    try {
      await set(key, value as unknown as any)
    } catch {
      // ignore
    }
  },
  async remove(key: string): Promise<void> {
    try {
      await del(key)
    } catch {
      // ignore
    }
  },
  async clearAll(): Promise<void> {
    try {
      await clear()
    } catch {
      // ignore
    }
  },
}


