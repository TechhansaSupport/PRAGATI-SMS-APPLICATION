import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRouter } from 'expo-router';
import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuthStore } from '@/src/store/authStore';
import { useNotificationStore } from '@/src/store/notificationStore';

export function NotificationBell() {
  const router = useRouter();
  const role = useAuthStore((s) => s.role);
  const token = useAuthStore((s) => s.token);
  const unreadCount = useNotificationStore((s) => s.unreadCount);
  const fetchNotifications = useNotificationStore((s) => s.fetchNotifications);

  const isAdmin = role === 'store_admin';

  useEffect(() => {
    if (!token || !isAdmin) return;

    void fetchNotifications({ silent: true });
    const interval = setInterval(() => {
      void fetchNotifications({ silent: true });
    }, 20000);

    return () => clearInterval(interval);
  }, [token, isAdmin, fetchNotifications]);

  if (!isAdmin) return null;

  const badgeLabel = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <Pressable
      onPress={() => router.push('/notifications')}
      hitSlop={10}
      accessibilityLabel="Open notifications"
      style={({ pressed }) => [styles.triggerBtn, pressed && { opacity: 0.75 }]}
    >
      <View style={styles.bellCircle}>
        <MaterialIcons
          name={unreadCount > 0 ? 'notifications-active' : 'notifications-none'}
          size={20}
          color="#A86D14"
        />
        {unreadCount > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badgeLabel}</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  triggerBtn: {
    marginRight: 10,
  },
  bellCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FBF3E2',
    borderWidth: 1.5,
    borderColor: '#D6A245',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -5,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#DC2626',
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
  },
});
