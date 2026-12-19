import { apiClient } from '@/src/api/client';
import type {
  LoginResponse,
  SessionStatusResponse,
  VerifyStoreResponse,
} from '@/src/types/auth';

export function normalizeSlugInput(slug: string): string {
  return slug.trim().toLowerCase();
}

export async function verifyStoreApi(slug: string): Promise<VerifyStoreResponse> {
  const normalizedSlug = normalizeSlugInput(slug);
  const response = await apiClient.post<VerifyStoreResponse>('/auth/verify-store', {
    slug: normalizedSlug,
  });
  return response.data;
}

export async function loginWithSlugApi(params: {
  slug: string;
  username: string;
  password: string;
}): Promise<LoginResponse> {
  const response = await apiClient.post<LoginResponse>('/auth/unified-login', {
    slug: normalizeSlugInput(params.slug),
    username: params.username.trim(),
    password: params.password,
  });
  return response.data;
}

export async function logoutApi(): Promise<void> {
  await apiClient.post('/auth/logout');
}

export async function getSessionStatusApi(): Promise<SessionStatusResponse> {
  const response = await apiClient.get<SessionStatusResponse>('/auth/session-status');
  return response.data;
}

export async function setFrontdeskAccessApi(isOpen: boolean): Promise<{
  success: boolean;
  adminLoggedIn: boolean;
  frontdeskAccessOpen: boolean;
}> {
  const response = await apiClient.put<{
    success: boolean;
    adminLoggedIn: boolean;
    frontdeskAccessOpen: boolean;
  }>('/auth/frontdesk-access', { isOpen });
  return response.data;
}

export async function changePasswordApi(params: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ success: boolean; message: string }> {
  const response = await apiClient.put<{ success: boolean; message: string }>(
    '/auth/change-credentials',
    {
      currentPassword: params.currentPassword,
      newPassword: params.newPassword,
    }
  );
  return response.data;
}

export async function getCurrentStoreApi(): Promise<{
  success: boolean;
  data: {
    storeId: string;
    slug?: string;
    name: string;
    code: string;
    businessType?: string;
    owner?: string;
    status?: string;
    frontdeskAccessOpen?: boolean;
  };
}> {
  const response = await apiClient.get('/store');
  return response.data;
}
