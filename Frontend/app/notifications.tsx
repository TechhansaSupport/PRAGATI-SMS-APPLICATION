import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useAuthStore } from '@/src/store/authStore';
import { useNotificationStore } from '@/src/store/notificationStore';
import type { StoreNotification, StoreNotificationType } from '@/src/types/notification';

type FilterType = 'all' | StoreNotificationType;

export default function NotificationsScreen() {
  const router = useRouter();
  const role = useAuthStore((s) => s.role);
  const {
    notifications,
    unreadCount,
    pushEnabled,
    loading,
    fetchNotifications,
    markAsRead,
    markAllAsRead,
  } = useNotificationStore();

  const [filter, setFilter] = useState<FilterType>('all');
  const [markingAll, setMarkingAll] = useState(false);

  const loadList = useCallback(() => {
    void fetchNotifications();
  }, [fetchNotifications]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const filtered = useMemo(() => {
    if (filter === 'all') return notifications;
    return notifications.filter((n) => n.type === filter);
  }, [notifications, filter]);

  const handleMarkAll = async () => {
    setMarkingAll(true);
    try {
      await markAllAsRead();
    } finally {
      setMarkingAll(false);
    }
  };

  if (role !== 'store_admin') {
    return (
      <View style={styles.centerBox}>
        <MaterialIcons name="notifications-off" size={42} color="#CBBBA2" />
        <Text style={styles.emptyTitle}>Admin Notifications Only</Text>
        <Text style={styles.emptySub}>
          Store activity alerts are delivered to the Store Admin account.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {/* Phone Push Status Strip */}
      <Pressable
        onPress={() => router.push('/settings')}
        style={[
          styles.modeBanner,
          pushEnabled ? styles.modeBannerOn : styles.modeBannerOff,
        ]}
      >
        <MaterialIcons
          name={pushEnabled ? 'notifications-active' : 'notifications-paused'}
          size={17}
          color={pushEnabled ? '#047857' : '#A86D14'}
        />
        <Text
          style={[
            styles.modeBannerText,
            { color: pushEnabled ? '#047857' : '#8C6220' },
          ]}
        >
          {pushEnabled
            ? 'Phone notifications ON • Receiving alerts on device & in-app'
            : 'Phone notifications OFF • Viewing alerts in-app only (Settings)'}
        </Text>
        <MaterialIcons name="chevron-right" size={18} color="#9A8D7B" />
      </Pressable>

      {/* Filter & Mark All Header */}
      <View style={styles.toolbar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {([
            { key: 'all', label: 'All' },
            { key: 'item_added', label: 'Added' },
            { key: 'item_sold', label: 'Sold' },
            { key: 'wastage_added', label: 'Wastage' },
          ] as const).map((tab) => {
            const active = filter === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => setFilter(tab.key)}
                style={[styles.filterChip, active && styles.filterChipActive]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    active && styles.filterChipTextActive,
                  ]}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {unreadCount > 0 ? (
          <Pressable
            onPress={handleMarkAll}
            disabled={markingAll}
            style={styles.markAllBtn}
          >
            {markingAll ? (
              <ActivityIndicator size="small" color="#A86D14" />
            ) : (
              <Text style={styles.markAllText}>Mark all read</Text>
            )}
          </Pressable>
        ) : null}
      </View>

      {/* Notification Feed */}
      <ScrollView
        style={styles.list}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadList} />}
        showsVerticalScrollIndicator={false}
      >
        {loading && notifications.length === 0 ? (
          <View style={styles.emptyCard}>
            <ActivityIndicator size="large" color="#C58B2A" />
            <Text style={styles.emptySub}>Loading notifications...</Text>
          </View>
        ) : filtered.length === 0 ? (
          <View style={styles.emptyCard}>
            <MaterialIcons name="notifications-none" size={44} color="#D4BE98" />
            <Text style={styles.emptyTitle}>No Notifications Yet</Text>
            <Text style={styles.emptySub}>
              Alerts appear here whenever items are added, sold, or logged as wastage.
            </Text>
          </View>
        ) : (
          filtered.map((item) => {
            const meta = getTypeVisuals(item);
            return (
              <Pressable
                key={item._id}
                onPress={() => {
                  if (!item.read) {
                    void markAsRead(item._id);
                  }
                }}
                style={[styles.notifCard, !item.read && styles.notifCardUnread]}
              >
                <View style={[styles.iconBox, { backgroundColor: meta.bg }]}>
                  <MaterialIcons name={meta.icon} size={20} color={meta.color} />
                </View>

                <View style={styles.notifBody}>
                  <View style={styles.notifTitleRow}>
                    <Text style={styles.notifTitle} numberOfLines={1}>
                      {item.title}
                    </Text>
                    {!item.read ? <View style={styles.unreadDot} /> : null}
                  </View>
                  <Text style={styles.notifMessage}>{item.message}</Text>
                  <Text style={styles.notifTime}>
                    {formatTimestamp(item.createdAt)}
                  </Text>
                </View>
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

function getTypeVisuals(item: StoreNotification) {
  if (item.type === 'item_sold') {
    return {
      icon: 'point-of-sale' as const,
      bg: '#ECFDF5',
      color: '#047857',
    };
  }
  if (item.type === 'wastage_added') {
    return {
      icon: 'delete-sweep' as const,
      bg: '#FEF2F2',
      color: '#B91C1C',
    };
  }
  return {
    icon: 'add-box' as const,
    bg: '#FBF3E2',
    color: '#A86D14',
  };
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FAF4E8',
    paddingHorizontal: 14,
    paddingTop: 10,
  },
  centerBox: {
    flex: 1,
    backgroundColor: '#FAF4E8',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 10,
  },
  modeBannerOn: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
  },
  modeBannerOff: {
    backgroundColor: '#FBF3E2',
    borderColor: '#EAD5AC',
  },
  modeBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 10,
  },
  filterRow: {
    gap: 7,
    paddingRight: 8,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5D8C3',
  },
  filterChipActive: {
    backgroundColor: '#C58B2A',
    borderColor: '#C58B2A',
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6F6558',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  markAllBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  markAllText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#A86D14',
  },
  list: {
    flex: 1,
  },
  listContent: {
    gap: 10,
    paddingBottom: 24,
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EADCC5',
    marginTop: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#14213D',
    marginTop: 10,
  },
  emptySub: {
    fontSize: 12.5,
    color: '#6F6558',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
  notifCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 15,
    padding: 13,
    borderWidth: 1,
    borderColor: '#EADCC5',
  },
  notifCardUnread: {
    backgroundColor: '#FFFDF7',
    borderColor: '#D6A245',
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  notifBody: {
    flex: 1,
  },
  notifTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  notifTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
    color: '#14213D',
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#DC2626',
  },
  notifMessage: {
    fontSize: 12.5,
    color: '#4B4338',
    marginTop: 3,
    lineHeight: 18,
  },
  notifTime: {
    fontSize: 11,
    color: '#8C7E6A',
    marginTop: 5,
    fontWeight: '600',
  },
});
