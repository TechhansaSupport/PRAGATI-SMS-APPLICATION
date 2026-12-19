import { apiClient } from '@/src/api/client';
import type {
  GetNotificationsResponse,
  StoreNotification,
} from '@/src/types/notification';

export async function getNotificationsApi(limit = 50): Promise<GetNotificationsResponse> {
  const response = await apiClient.get<GetNotificationsResponse>('/notifications', {
    params: { limit },
  });
  return response.data;
}

export async function markNotificationReadApi(id: string): Promise<{
  success: boolean;
  unreadCount: number;
  data: StoreNotification;
}> {
  const response = await apiClient.patch<{
    success: boolean;
    unreadCount: number;
    data: StoreNotification;
  }>(`/notifications/${id}/read`);
  return response.data;
}

export async function markAllNotificationsReadApi(): Promise<{
  success: boolean;
  unreadCount: number;
}> {
  const response = await apiClient.patch<{ success: boolean; unreadCount: number }>(
    '/notifications/read-all'
  );
  return response.data;
}

export async function updateNotificationPreferencesApi(params: {
  pushEnabled?: boolean;
  expoPushToken?: string;
  removeToken?: string;
}): Promise<{
  success: boolean;
  pushEnabled: boolean;
  tokenCount: number;
}> {
  const response = await apiClient.put<{
    success: boolean;
    pushEnabled: boolean;
    tokenCount: number;
  }>('/notifications/preferences', params);
  return response.data;
}
