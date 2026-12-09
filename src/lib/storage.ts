import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { StateStorage } from 'zustand/middleware';

/**
 * AsyncStorage wrapper that coalesces rapid writes (e.g. ticking through subtasks) into
 * one disk write per key, and can be flushed when the app goes to the background so
 * nothing is lost.
 */
export function createDebouncedStorage(delayMs = 250): StateStorage & { flush: () => Promise<void> } {
  const pending = new Map<string, string>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  const write = async (name: string) => {
    const value = pending.get(name);
    pending.delete(name);
    const timer = timers.get(name);
    if (timer) clearTimeout(timer);
    timers.delete(name);
    if (value !== undefined) {
      try {
        await AsyncStorage.setItem(name, value);
      } catch (e) {
        console.warn(`[storage] failed to persist ${name}`, e);
      }
    }
  };

  return {
    getItem: async (name) => {
      if (pending.has(name)) return pending.get(name) ?? null;
      return AsyncStorage.getItem(name);
    },
    setItem: (name, value) => {
      pending.set(name, value);
      if (!timers.has(name)) timers.set(name, setTimeout(() => void write(name), delayMs));
    },
    removeItem: async (name) => {
      pending.delete(name);
      const t = timers.get(name);
      if (t) clearTimeout(t);
      timers.delete(name);
      await AsyncStorage.removeItem(name);
    },
    flush: async () => {
      await Promise.all([...pending.keys()].map((k) => write(k)));
    },
  };
}

/** Shared by the data stores so a single flush covers them all. */
export const dataStorage = createDebouncedStorage();

/**
 * Supabase session storage. A session token is bigger than SecureStore's ~2 KB per-item
 * guidance, so the value is split across numbered chunks. On web (no secure enclave)
 * it falls back to AsyncStorage/localStorage.
 */
const CHUNK = 1800;
const safeKey = (k: string) => k.replace(/[^A-Za-z0-9._-]/g, '_');

export const secureSessionStorage = {
  async getItem(key: string): Promise<string | null> {
    if (Platform.OS === 'web') return AsyncStorage.getItem(key);
    const base = safeKey(key);
    const countRaw = await SecureStore.getItemAsync(`${base}.n`);
    if (countRaw === null) return null;
    const count = Number(countRaw);
    if (!Number.isInteger(count) || count < 0 || count > 64) return null;
    let out = '';
    for (let i = 0; i < count; i++) {
      const part = await SecureStore.getItemAsync(`${base}.${i}`);
      if (part === null) return null; // incomplete -> treat as signed out rather than hand back a corrupt token
      out += part;
    }
    return out;
  },
  async setItem(key: string, value: string): Promise<void> {
    if (Platform.OS === 'web') return AsyncStorage.setItem(key, value);
    const base = safeKey(key);
    await this.removeItem(key);
    const parts: string[] = [];
    for (let i = 0; i < value.length; i += CHUNK) parts.push(value.slice(i, i + CHUNK));
    for (let i = 0; i < parts.length; i++) await SecureStore.setItemAsync(`${base}.${i}`, parts[i]);
    await SecureStore.setItemAsync(`${base}.n`, String(parts.length));
  },
  async removeItem(key: string): Promise<void> {
    if (Platform.OS === 'web') return AsyncStorage.removeItem(key);
    const base = safeKey(key);
    const countRaw = await SecureStore.getItemAsync(`${base}.n`);
    const count = countRaw === null ? 0 : Math.min(64, Number(countRaw) || 0);
    for (let i = 0; i < count; i++) await SecureStore.deleteItemAsync(`${base}.${i}`);
    await SecureStore.deleteItemAsync(`${base}.n`);
  },
};
