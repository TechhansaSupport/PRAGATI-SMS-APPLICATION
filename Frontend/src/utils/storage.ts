import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const MEMORY_FALLBACK = new Map<string, string>();

export const STORAGE_KEYS = {
  AUTH_TOKEN: 'sms_auth_token',
  AUTH_SESSION: 'sms_auth_session',
  REMEMBERED_SLUG: 'sms_remembered_slug',
  REMEMBERED_USERNAME: 'sms_remembered_username',
} as const;

export async function getSecureItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      return typeof window !== 'undefined' && window.localStorage
        ? window.localStorage.getItem(key)
        : MEMORY_FALLBACK.get(key) ?? null;
    } catch {
      return MEMORY_FALLBACK.get(key) ?? null;
    }
  }
  return SecureStore.getItemAsync(key);
}

export async function setSecureItem(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, value);
        return;
      }
    } catch {
      // Fallback to memory on restricted web contexts
    }
    MEMORY_FALLBACK.set(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

export async function deleteSecureItem(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage errors
    }
    MEMORY_FALLBACK.delete(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}
