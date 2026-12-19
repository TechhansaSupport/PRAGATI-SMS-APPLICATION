import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
}

export interface PushRegistrationResult {
  granted: boolean;
  token: string | null;
  reason?: 'web' | 'denied' | 'simulator';
}

export async function ensureAndroidChannelAsync(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'Store Alerts',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#C58B2A',
  });
}

export async function checkNotificationPermissionGrantedAsync(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const settings = await Notifications.getPermissionsAsync();
    return settings.status === 'granted';
  } catch {
    return false;
  }
}

export async function requestAndRegisterPushTokenAsync(): Promise<PushRegistrationResult> {
  if (Platform.OS === 'web') {
    return { granted: false, token: null, reason: 'web' };
  }

  await ensureAndroidChannelAsync();

  const existing = await Notifications.getPermissionsAsync();
  let finalStatus = existing.status;

  if (finalStatus !== 'granted') {
    const requested = await Notifications.requestPermissionsAsync();
    finalStatus = requested.status;
  }

  if (finalStatus !== 'granted') {
    return { granted: false, token: null, reason: 'denied' };
  }

  if (!Device.isDevice) {
    return { granted: true, token: null, reason: 'simulator' };
  }

  try {
    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    const tokenRes = projectId
      ? await Notifications.getExpoPushTokenAsync({ projectId })
      : await Notifications.getExpoPushTokenAsync();
    return { granted: true, token: tokenRes.data };
  } catch {
    // Graceful fallback in Expo Go / environments without EAS projectId
    return { granted: true, token: null };
  }
}

export async function triggerLocalPhoneNotificationAsync(params: {
  title: string;
  body: string;
  data?: Record<string, unknown>;
}): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const granted = await checkNotificationPermissionGrantedAsync();
    if (!granted) return;
    await ensureAndroidChannelAsync();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: params.title,
        body: params.body,
        data: params.data || {},
        sound: 'default',
      },
      trigger: null,
    });
  } catch {
    // Never crash UI on local notification errors
  }
}
