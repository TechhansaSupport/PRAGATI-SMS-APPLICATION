import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { getCurrentStoreApi } from '@/src/api/auth';
import { extractApiErrorMessage } from '@/src/api/client';
import { getAssetStatsApi, getItemsApi } from '@/src/api/items';
import { DashboardStats } from '@/src/components/DashboardStats';
import { registerTenantCacheResetListener, useAuthStore } from '@/src/store/authStore';
import type { AssetStats, InventoryItem } from '@/src/types/item';

export default function HomeDashboardScreen() {
  const {
    role,
    slug,
    store,
    user,
    setFrontdeskAccessOpen,
  } = useAuthStore();

  const [liveStoreName, setLiveStoreName] = useState<string | null>(null);
  const [liveStoreCode, setLiveStoreCode] = useState<string | null>(null);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [assetStats, setAssetStats] = useState<AssetStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Clear local tenant-specific state when logout or account switch triggers
  useEffect(() => {
    return registerTenantCacheResetListener(() => {
      setLiveStoreName(null);
      setLiveStoreCode(null);
      setItems([]);
      setAssetStats(null);
      setStatusError(null);
    });
  }, []);

  const loadDashboardData = useCallback(async () => {
    setLoading(true);
    setStatusError(null);
    try {
      const [storeRes, itemsRes, statsRes] = await Promise.all([
        getCurrentStoreApi(),
        getItemsApi(1, 100),
        getAssetStatsApi().catch(() => null),
      ]);

      if (storeRes.success && storeRes.data) {
        setLiveStoreName(storeRes.data.name);
        setLiveStoreCode(storeRes.data.code);
        if (typeof storeRes.data.frontdeskAccessOpen === 'boolean') {
          await setFrontdeskAccessOpen(storeRes.data.frontdeskAccessOpen);
        }
      }
      setItems(itemsRes.data || []);
      if (statsRes) {
        setAssetStats(statsRes);
      }
    } catch (err) {
      setStatusError(extractApiErrorMessage(err, 'Unable to refresh store dashboard.'));
    } finally {
      setLoading(false);
    }
  }, [setFrontdeskAccessOpen]);

  useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData]);

  const displayName =
    role === 'frontdesk' ? user?.name || 'Frontdesk Staff' : store?.username || 'Store Admin';

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={loadDashboardData} />}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.headerCard}>
        <View style={styles.headerRow}>
          <View style={styles.logoWrap}>
            <Image
              source={require('@/assets/images/logo.png')}
              style={styles.logo}
              resizeMode="contain"
            />
          </View>
          <View style={styles.headerMeta}>
            <Text style={styles.storeTitle}>{liveStoreName || store?.name || 'Verified Store'}</Text>
            <Text style={styles.slugBadge}>
              @{slug || store?.slug} • {liveStoreCode || store?.code || 'SMS'}
            </Text>
          </View>
        </View>

        <View style={styles.userRow}>
          <View style={styles.rolePill}>
            <MaterialIcons
              name={role === 'frontdesk' ? 'support-agent' : 'admin-panel-settings'}
              size={15}
              color="#A86D14"
            />
            <Text style={styles.roleText}>
              {role === 'frontdesk' ? 'Frontdesk Staff' : 'Store Admin'}
            </Text>
          </View>
          <Text style={styles.userName}>{displayName}</Text>
        </View>
      </View>

      {statusError ? (
        <View style={styles.errorBox}>
          <MaterialIcons name="error-outline" size={18} color="#B91C1C" />
          <Text style={styles.errorText}>{statusError}</Text>
        </View>
      ) : null}

      <DashboardStats items={items} assetStats={assetStats} loading={loading} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAF4E8',
  },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 24,
  },
  headerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#EADCC5',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  logoWrap: {
    width: 54,
    height: 54,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: {
    width: 54,
    height: 54,
  },
  headerMeta: {
    flex: 1,
  },
  storeTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#14213D',
  },
  slugBadge: {
    fontSize: 12.5,
    color: '#9A6515',
    fontWeight: '600',
    marginTop: 2,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1E7D6',
  },
  rolePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FBF3E2',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#EAD5AC',
  },
  roleText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#A86D14',
  },
  userName: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#2B241B',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    padding: 12,
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    color: '#B91C1C',
    fontWeight: '500',
  },
});
