import { create } from 'zustand';

import {
  getNotificationsApi,
  markAllNotificationsReadApi,
  markNotificationReadApi,
  updateNotificationPreferencesApi,
} from '@/src/api/notifications';
import { registerTenantCacheResetListener, useAuthStore } from '@/src/store/authStore';
import type { StoreNotification } from '@/src/types/notification';
import { triggerLocalPhoneNotificationAsync } from '@/src/utils/pushNotifications';

interface NotificationState {
  notifications: StoreNotification[];
  unreadCount: number;
  pushEnabled: boolean;
  expoPushToken: string | null;
  hasFetchedOnce: boolean;
  loading: boolean;
  knownIds: Record<string, true>;

  setExpoPushToken: (token: string | null) => void;
  fetchNotifications: (options?: { silent?: boolean }) => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  togglePushPreference: (params: {
    pushEnabled: boolean;
    expoPushToken?: string | null;
  }) => Promise<boolean>;
  reset: () => void;
}

export const useNotificationStore = create<NotificationState>((set, get) => ({
  notifications: [],
  unreadCount: 0,
  pushEnabled: true,
  expoPushToken: null,
  hasFetchedOnce: false,
  loading: false,
  knownIds: {},

  setExpoPushToken: (expoPushToken) => set({ expoPushToken }),

  fetchNotifications: async (options) => {
    const auth = useAuthStore.getState();
    if (!auth.token || auth.role !== 'store_admin') return;

    if (!options?.silent) {
      set({ loading: true });
    }

    try {
      const res = await getNotificationsApi(50);
      const list = res.data || [];
      const prevState = get();

      // Trigger a local device alert for newly arrived unpushed notifications while app is active
      if (prevState.hasFetchedOnce && res.pushEnabled) {
        const newlyArrived = list.filter(
          (item) => !item.read && !item.pushed && !prevState.knownIds[item._id]
        );
        for (const item of newlyArrived.slice(0, 3)) {
          void triggerLocalPhoneNotificationAsync({
            title: item.title,
            body: item.message,
            data: { notificationId: item._id, type: item.type, referenceId: item.referenceId },
          });
        }
      }

      const nextKnown: Record<string, true> = {};
      list.forEach((n) => {
        nextKnown[n._id] = true;
      });

      set({
        notifications: list,
        unreadCount: res.unreadCount ?? 0,
        pushEnabled: res.pushEnabled,
        hasFetchedOnce: true,
        knownIds: nextKnown,
      });
    } catch {
      // Errors handled globally by axios interceptor
    } finally {
      if (!options?.silent) {
        set({ loading: false });
      }
    }
  },

  markAsRead: async (id) => {
    const res = await markNotificationReadApi(id);
    set((state) => ({
      unreadCount: res.unreadCount,
      notifications: state.notifications.map((n) =>
        n._id === id ? { ...n, read: true } : n
      ),
    }));
  },

  markAllAsRead: async () => {
    await markAllNotificationsReadApi();
    set((state) => ({
      unreadCount: 0,
      notifications: state.notifications.map((n) => ({ ...n, read: true })),
    }));
  },

  togglePushPreference: async ({ pushEnabled, expoPushToken }) => {
    const res = await updateNotificationPreferencesApi({
      pushEnabled,
      expoPushToken: expoPushToken ?? undefined,
    });
    set({
      pushEnabled: res.pushEnabled,
      ...(expoPushToken ? { expoPushToken } : {}),
    });
    return res.pushEnabled;
  },

  reset: () => {
    set({
      notifications: [],
      unreadCount: 0,
      pushEnabled: true,
      hasFetchedOnce: false,
      loading: false,
      knownIds: {},
    });
  },
}));

registerTenantCacheResetListener(() => {
  useNotificationStore.getState().reset();
});
