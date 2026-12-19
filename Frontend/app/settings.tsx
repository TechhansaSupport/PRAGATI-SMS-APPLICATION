import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { changePasswordApi } from '@/src/api/auth';
import { extractApiErrorMessage } from '@/src/api/client';
import { useAuthStore } from '@/src/store/authStore';
import { useNotificationStore } from '@/src/store/notificationStore';
import { requestAndRegisterPushTokenAsync } from '@/src/utils/pushNotifications';

export default function SettingsScreen() {
  const router = useRouter();
  const { role, slug, store, user } = useAuthStore();
  const { pushEnabled, togglePushPreference } = useNotificationStore();

  const isAdmin = role === 'store_admin';
  const displayName =
    role === 'frontdesk'
      ? user?.name || 'Frontdesk Staff'
      : store?.username || 'Store Admin';

  const [togglingPush, setTogglingPush] = useState(false);
  const [notifFeedback, setNotifFeedback] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);

  const handleToggleNotification = async (nextValue: boolean) => {
    setNotifFeedback(null);
    setTogglingPush(true);
    try {
      if (nextValue) {
        const reg = await requestAndRegisterPushTokenAsync();
        await togglePushPreference({
          pushEnabled: true,
          expoPushToken: reg.token,
        });
      } else {
        await togglePushPreference({ pushEnabled: false });
      }
    } catch (err) {
      setNotifFeedback(
        extractApiErrorMessage(err, 'Failed to update notification settings.')
      );
    } finally {
      setTogglingPush(false);
    }
  };

  const handleUpdatePassword = async () => {
    setPwError(null);
    setPwSuccess(null);

    if (!currentPassword) {
      setPwError('Please enter your current password.');
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      setPwError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('New password and confirm password do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setPwError('New password must be different from your current password.');
      return;
    }

    setSavingPassword(true);
    try {
      const res = await changePasswordApi({
        currentPassword,
        newPassword,
      });
      setPwSuccess(res.message || 'Password updated successfully!');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPwError(
        extractApiErrorMessage(
          err,
          'Failed to update password. Please verify your current password.'
        )
      );
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Store & Account Summary Card */}
        <View style={styles.card}>
          <View style={styles.accountRow}>
            <View style={styles.avatarCircle}>
              <MaterialIcons
                name={isAdmin ? 'admin-panel-settings' : 'support-agent'}
                size={22}
                color="#FFFFFF"
              />
            </View>
            <View style={styles.accountMeta}>
              <Text style={styles.storeName}>{store?.name || 'Verified Store'}</Text>
              <Text style={styles.accountSub}>
                {isAdmin ? 'Store Admin' : 'Frontdesk Staff'} • @{slug || store?.slug}
              </Text>
            </View>
          </View>
        </View>

        {/* Notification Preferences Card (Admin) */}
        {isAdmin ? (
          <View style={styles.card}>
            <View style={styles.sectionHeader}>
              <MaterialIcons name="notifications-active" size={19} color="#C58B2A" />
              <Text style={styles.sectionTitle}>Notification</Text>
            </View>

            <View style={styles.notifRow}>
              <View style={styles.notifCopy}>
                <Text style={styles.notifTitle}>Phone Push Notifications</Text>
                <Text style={styles.notifSubtitle}>
                  {pushEnabled
                    ? 'ON — Alerts are sent to your phone and shown in-app for items added, sales, and wastage.'
                    : 'OFF — Phone alerts are muted. Notifications are visible only inside the app.'}
                </Text>
              </View>
              {togglingPush ? (
                <ActivityIndicator size="small" color="#C58B2A" />
              ) : (
                <Switch
                  value={pushEnabled}
                  onValueChange={handleToggleNotification}
                  trackColor={{ false: '#E2D8C7', true: '#D9A13B' }}
                  thumbColor="#FFFFFF"
                />
              )}
            </View>

            {notifFeedback ? (
              <View style={styles.infoBanner}>
                <MaterialIcons name="info-outline" size={17} color="#A86D14" />
                <Text style={styles.infoBannerText}>{notifFeedback}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Security / Change Password Card */}
        <View style={styles.card}>
          <View style={styles.sectionHeader}>
            <MaterialIcons name="security" size={19} color="#C58B2A" />
            <Text style={styles.sectionTitle}>
              {isAdmin ? 'Change Admin Password' : 'Account Security'}
            </Text>
          </View>

          {!isAdmin ? (
            <View style={styles.infoBanner}>
              <MaterialIcons name="info-outline" size={18} color="#A86D14" />
              <Text style={styles.infoBannerText}>
                Frontdesk account passwords are managed by your Store Admin.
              </Text>
            </View>
          ) : (
            <>
              {pwError ? (
                <View style={styles.pwErrorBanner}>
                  <MaterialIcons name="error-outline" size={17} color="#B91C1C" />
                  <Text style={styles.pwErrorText}>{pwError}</Text>
                </View>
              ) : null}

              {pwSuccess ? (
                <View style={styles.pwSuccessBanner}>
                  <MaterialIcons name="check-circle-outline" size={17} color="#047857" />
                  <Text style={styles.pwSuccessText}>{pwSuccess}</Text>
                </View>
              ) : null}

              {/* Read-Only Username */}
              <Text style={styles.fieldLabel}>Username (Fixed)</Text>
              <View style={styles.lockedInputBox}>
                <MaterialIcons name="person" size={18} color="#9A8D7B" />
                <Text style={styles.lockedValue} numberOfLines={1}>
                  {displayName}
                </Text>
                <MaterialIcons name="lock" size={15} color="#9A8D7B" />
              </View>
              <Text style={styles.fieldHint}>
                Username cannot be changed. Enter your current password to create a new one.
              </Text>

              {/* Current Password */}
              <Text style={styles.fieldLabel}>Current Password *</Text>
              <View style={styles.pwInputBox}>
                <MaterialIcons name="vpn-key" size={18} color="#C58B2A" />
                <TextInput
                  value={currentPassword}
                  onChangeText={(t) => {
                    setCurrentPassword(t);
                    setPwError(null);
                    setPwSuccess(null);
                  }}
                  placeholder="Enter current password"
                  placeholderTextColor="#9D9282"
                  secureTextEntry={!showCurrent}
                  autoCapitalize="none"
                  editable={!savingPassword}
                  style={styles.pwInput}
                />
                <Pressable onPress={() => setShowCurrent((p) => !p)} hitSlop={8}>
                  <MaterialIcons
                    name={showCurrent ? 'visibility' : 'visibility-off'}
                    size={19}
                    color="#8C8070"
                  />
                </Pressable>
              </View>

              {/* New Password */}
              <Text style={styles.fieldLabel}>New Password *</Text>
              <View style={styles.pwInputBox}>
                <MaterialIcons name="lock-reset" size={18} color="#C58B2A" />
                <TextInput
                  value={newPassword}
                  onChangeText={(t) => {
                    setNewPassword(t);
                    setPwError(null);
                    setPwSuccess(null);
                  }}
                  placeholder="Enter new password (min 6 chars)"
                  placeholderTextColor="#9D9282"
                  secureTextEntry={!showNew}
                  autoCapitalize="none"
                  editable={!savingPassword}
                  style={styles.pwInput}
                />
                <Pressable onPress={() => setShowNew((p) => !p)} hitSlop={8}>
                  <MaterialIcons
                    name={showNew ? 'visibility' : 'visibility-off'}
                    size={19}
                    color="#8C8070"
                  />
                </Pressable>
              </View>

              {/* Confirm New Password */}
              <Text style={styles.fieldLabel}>Confirm New Password *</Text>
              <View style={styles.pwInputBox}>
                <MaterialIcons name="lock-outline" size={18} color="#C58B2A" />
                <TextInput
                  value={confirmPassword}
                  onChangeText={(t) => {
                    setConfirmPassword(t);
                    setPwError(null);
                    setPwSuccess(null);
                  }}
                  placeholder="Re-enter new password"
                  placeholderTextColor="#9D9282"
                  secureTextEntry={!showConfirm}
                  autoCapitalize="none"
                  editable={!savingPassword}
                  style={styles.pwInput}
                />
                <Pressable onPress={() => setShowConfirm((p) => !p)} hitSlop={8}>
                  <MaterialIcons
                    name={showConfirm ? 'visibility' : 'visibility-off'}
                    size={19}
                    color="#8C8070"
                  />
                </Pressable>
              </View>

              <View style={styles.actionsRow}>
                <Pressable
                  onPress={() => router.back()}
                  disabled={savingPassword}
                  style={styles.backBtn}
                >
                  <Text style={styles.backBtnText}>Back</Text>
                </Pressable>

                <Pressable
                  onPress={handleUpdatePassword}
                  disabled={savingPassword}
                  style={[styles.saveWrap, savingPassword && { opacity: 0.72 }]}
                >
                  <LinearGradient
                    colors={['#D59B38', '#BA7B1C']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={styles.saveBtn}
                  >
                    {savingPassword ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.saveBtnText}>Update Password</Text>
                    )}
                  </LinearGradient>
                </Pressable>
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FAF4E8',
  },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 28,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#EADCC5',
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#C58B2A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountMeta: {
    flex: 1,
  },
  storeName: {
    fontSize: 16,
    fontWeight: '800',
    color: '#14213D',
  },
  accountSub: {
    fontSize: 12.5,
    color: '#6F6558',
    marginTop: 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 10,
    marginBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F2E8D7',
  },
  sectionTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#14213D',
  },
  notifRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  notifCopy: {
    flex: 1,
  },
  notifTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#14213D',
  },
  notifSubtitle: {
    fontSize: 12,
    color: '#6F6558',
    marginTop: 3,
    lineHeight: 17,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FBF3E2',
    borderWidth: 1,
    borderColor: '#EAD5AC',
    borderRadius: 12,
    padding: 12,
  },
  infoBannerText: {
    flex: 1,
    fontSize: 13,
    color: '#5B4D3C',
    lineHeight: 18,
  },
  pwErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 11,
    padding: 10,
    marginBottom: 10,
  },
  pwErrorText: {
    flex: 1,
    fontSize: 12.5,
    color: '#B91C1C',
    fontWeight: '600',
  },
  pwSuccessBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 11,
    padding: 10,
    marginBottom: 10,
  },
  pwSuccessText: {
    flex: 1,
    fontSize: 12.5,
    color: '#047857',
    fontWeight: '600',
  },
  fieldLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#3E3427',
    marginBottom: 5,
    marginTop: 6,
  },
  fieldHint: {
    fontSize: 11.5,
    color: '#7A6E5D',
    marginBottom: 8,
  },
  lockedInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F6F1E7',
    borderWidth: 1,
    borderColor: '#E5D8C3',
    borderRadius: 11,
    paddingHorizontal: 12,
    height: 46,
    marginBottom: 4,
  },
  lockedValue: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: '#5B5144',
  },
  pwInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFDF9',
    borderWidth: 1.2,
    borderColor: '#E5D8C3',
    borderRadius: 11,
    paddingHorizontal: 12,
    height: 48,
    marginBottom: 6,
  },
  pwInput: {
    flex: 1,
    fontSize: 14,
    color: '#2B241B',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
  },
  backBtn: {
    paddingHorizontal: 18,
    height: 46,
    borderRadius: 12,
    borderWidth: 1.2,
    borderColor: '#D7C8B0',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFDF9',
  },
  backBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#5B5144',
  },
  saveWrap: {
    flex: 1,
    borderRadius: 12,
    overflow: 'hidden',
  },
  saveBtn: {
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
