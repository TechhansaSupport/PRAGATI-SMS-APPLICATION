import axios, { AxiosError } from 'axios';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { useAuthStore } from '@/src/store/authStore';

const PRODUCTION_API_URL = 'https://sms.thspragati.com/api';

const SESSION_INVALIDATION_CODES = new Set([
  'TOKEN_INVALID',
  'USER_NOT_FOUND',
  'ADMIN_SESSION_REPLACED',
  'ADMIN_SESSION_REVOKED',
  'TENANT_SUSPENDED',
  'TENANT_EXPIRED',
  'ADMIN_NOT_LOGGED_IN',
  'ADMIN_SESSION_CHANGED',
  'FRONTDESK_ACCESS_CLOSED',
]);

export function resolveApiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }

  if (__DEV__) {
    const hostUri = Constants.expoConfig?.hostUri;
    if (hostUri) {
      const host = hostUri.split(':')[0];
      if (host && host !== '127.0.0.1' && host !== 'localhost') {
        return `http://${host}:8000/api`;
      }
    }
    if (Platform.OS === 'android') {
      return 'http://10.0.2.2:8000/api';
    }
    return 'http://localhost:8000/api';
  }

  return PRODUCTION_API_URL;
}

export const API_BASE_URL = resolveApiBaseUrl();

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const token = useAuthStore.getState().token;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<{ code?: string; message?: string; error?: string }>) => {
    const status = error.response?.status;
    const code = error.response?.data?.code;
    const serverMessage = error.response?.data?.message || error.response?.data?.error;
    const hadAuthHeader = Boolean(error.config?.headers?.Authorization);

    const isChangeCreds = error.config?.url?.includes('/auth/change-credentials');
    const isSessionInvalidationCode = Boolean(code && SESSION_INVALIDATION_CODES.has(code));

    if (
      hadAuthHeader &&
      ((status === 401 && (!isChangeCreds || isSessionInvalidationCode)) ||
        (status === 403 && isSessionInvalidationCode))
    ) {
      const currentToken = useAuthStore.getState().token;
      if (currentToken) {
        await useAuthStore
          .getState()
          .clearSession(serverMessage || 'Your session has ended. Please sign in again.');
      }
    }

    return Promise.reject(error);
  }
);

export function extractApiErrorMessage(err: unknown, fallback: string): string {
  if (axios.isAxiosError<{ message?: string; error?: string; code?: string }>(err)) {
    if (!err.response) {
      if (err.code === 'ECONNABORTED') {
        return 'Request timed out. Please check your connection and try again.';
      }
      return 'Unable to reach server. Please verify your internet connection.';
    }

    const data = err.response.data;
    if (err.response.status === 429) {
      return data?.message || 'Too many attempts. Please wait a few minutes and try again.';
    }
    return data?.message || data?.error || fallback;
  }

  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}
