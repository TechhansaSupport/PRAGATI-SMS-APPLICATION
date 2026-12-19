import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { logoutApi, setFrontdeskAccessApi } from '@/src/api/auth';
import { extractApiErrorMessage } from '@/src/api/client';
import { useAuthStore } from '@/src/store/authStore';

export function ProfileMenu() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { role, slug, store, user, setFrontdeskAccessOpen, clearSession } =
    useAuthStore();

  const [open, setOpen] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);

  const isAdmin = role === 'store_admin';
  const displayName =
    role === 'frontdesk'
      ? user?.name || 'Frontdesk Staff'
      : store?.username || 'Store Admin';

  const handleCloseMenu = () => {
    setOpen(false);
    setMenuError(null);
  };

  const handleOpenSettings = () => {
    handleCloseMenu();
    router.push('/settings');
  };

  const handleToggleFrontdesk = async (nextValue: boolean) => {
    if (!isAdmin) return;
    setToggling(true);
    setMenuError(null);
    try {
      const res = await setFrontdeskAccessApi(nextValue);
      await setFrontdeskAccessOpen(res.frontdeskAccessOpen);
    } catch (err) {
      setMenuError(
        extractApiErrorMessage(err, 'Failed to update frontdesk access.')
      );
    } finally {
      setToggling(false);
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logoutApi();
    } catch {
      // Clear local session even if remote token expired
    } finally {
      setLoggingOut(false);
      handleCloseMenu();
      await clearSession(null);
    }
  };

  const topOffset = Math.max(insets.top, 8) + (Platform.OS === 'web' ? 50 : 48);

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        hitSlop={10}
        accessibilityLabel="Open profile menu"
        style={({ pressed }) => [styles.triggerBtn, pressed && { opacity: 0.75 }]}
      >
        <View style={styles.avatarCircle}>
          <MaterialIcons name="person" size={20} color="#A86D14" />
        </View>
      </Pressable>

      {/* Top-Right Profile Popover — tapping anywhere outside closes it */}
      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={handleCloseMenu}
      >
        <View style={styles.overlayRoot}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={handleCloseMenu}
            accessibilityLabel="Close profile menu"
          />

          <View style={[styles.menuCard, { top: topOffset }]}>
            {/* User Header */}
            <View style={styles.userHeader}>
              <View style={styles.menuAvatar}>
                <MaterialIcons
                  name={isAdmin ? 'admin-panel-settings' : 'support-agent'}
                  size={20}
                  color="#FFFFFF"
                />
              </View>
              <View style={styles.userMeta}>
                <Text style={styles.userName} numberOfLines={1}>
                  {displayName}
                </Text>
                <Text style={styles.userSub} numberOfLines={1}>
                  {isAdmin ? 'Store Admin' : 'Frontdesk'} • @{slug || store?.slug}
                </Text>
              </View>
            </View>

            {menuError ? (
              <Text style={styles.errorText}>{menuError}</Text>
            ) : null}

            <View style={styles.divider} />

            {/* 1. Frontdesk Access */}
            <View style={styles.menuItemRow}>
              <View style={styles.menuItemLeft}>
                <MaterialIcons name="lock-open" size={18} color="#A86D14" />
                <View style={styles.menuItemCopy}>
                  <Text style={styles.menuItemTitle}>Frontdesk Access</Text>
                  <Text style={styles.menuItemSub}>
                    {isAdmin
                      ? store?.frontdeskAccessOpen
                        ? 'Enabled'
                        : 'Closed'
                      : 'Active session'}
                  </Text>
                </View>
              </View>
              {isAdmin ? (
                toggling ? (
                  <ActivityIndicator size="small" color="#C58B2A" />
                ) : (
                  <Switch
                    value={Boolean(store?.frontdeskAccessOpen)}
                    onValueChange={handleToggleFrontdesk}
                    trackColor={{ false: '#E2D8C7', true: '#D9A13B' }}
                    thumbColor="#FFFFFF"
                  />
                )
              ) : (
                <MaterialIcons name="check-circle" size={18} color="#047857" />
              )}
            </View>

            {/* 2. Settings */}
            <Pressable
              onPress={handleOpenSettings}
              style={({ pressed }) => [
                styles.menuActionRow,
                pressed && styles.menuRowPressed,
              ]}
            >
              <View style={styles.menuItemLeft}>
                <MaterialIcons name="settings" size={18} color="#14213D" />
                <Text style={styles.menuItemTitle}>Settings</Text>
              </View>
              <MaterialIcons name="chevron-right" size={18} color="#9A8D7B" />
            </Pressable>

            <View style={styles.divider} />

            {/* 3. Logout */}
            <Pressable
              onPress={handleLogout}
              disabled={loggingOut}
              style={({ pressed }) => [
                styles.menuActionRow,
                pressed && styles.menuRowPressed,
              ]}
            >
              <View style={styles.menuItemLeft}>
                {loggingOut ? (
                  <ActivityIndicator size="small" color="#B91C1C" />
                ) : (
                  <MaterialIcons name="logout" size={18} color="#B91C1C" />
                )}
                <Text style={styles.logoutTitle}>
                  {isAdmin ? 'Logout (Closes Frontdesk)' : 'Logout'}
                </Text>
              </View>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  triggerBtn: {
    marginRight: 14,
  },
  avatarCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FBF3E2',
    borderWidth: 1.5,
    borderColor: '#D6A245',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlayRoot: {
    flex: 1,
    backgroundColor: 'rgba(20, 33, 61, 0.18)',
  },
  menuCard: {
    position: 'absolute',
    right: 14,
    width: 268,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#EADCC5',
    shadowColor: '#5B3F12',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 18,
    elevation: 12,
  },
  userHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 10,
  },
  menuAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#C58B2A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  userMeta: {
    flex: 1,
  },
  userName: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#14213D',
  },
  userSub: {
    fontSize: 11.5,
    color: '#6F6558',
    marginTop: 1,
  },
  errorText: {
    fontSize: 11.5,
    color: '#B91C1C',
    fontWeight: '600',
    marginBottom: 6,
  },
  divider: {
    height: 1,
    backgroundColor: '#F2E8D7',
    marginVertical: 6,
  },
  menuItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    paddingHorizontal: 4,
    gap: 8,
  },
  menuActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    paddingHorizontal: 4,
    borderRadius: 10,
  },
  menuRowPressed: {
    backgroundColor: '#FBF5E8',
  },
  menuItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  menuItemCopy: {
    flex: 1,
  },
  menuItemTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#14213D',
  },
  menuItemSub: {
    fontSize: 11,
    color: '#6F6558',
  },
  logoutTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#B91C1C',
  },
});
