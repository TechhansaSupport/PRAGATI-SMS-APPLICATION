
import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider,
} from '@react-navigation/native';
import { useFonts } from 'expo-font';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { AppState, useColorScheme, type AppStateStatus } from 'react-native';
import 'react-native-reanimated';

import { getSessionStatusApi } from '@/src/api/auth';
import { useAuthStore } from '@/src/store/authStore';
import { useNotificationStore } from '@/src/store/notificationStore';
import { requestAndRegisterPushTokenAsync } from '@/src/utils/pushNotifications';

export {
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  initialRouteName: '(auth)',
};

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });
  const isHydrated = useAuthStore((state) => state.isHydrated);
  const hydrate = useAuthStore((state) => state.hydrate);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded && isHydrated) {
      void SplashScreen.hideAsync();
    }
  }, [loaded, isHydrated]);

  if (!loaded || !isHydrated) {
    return null;
  }

  return <RootLayoutNav />;
}

function RootLayoutNav() {
  const colorScheme = useColorScheme();
  const router = useRouter();
  const segments = useSegments();
  const token = useAuthStore((state) => state.token);
  const role = useAuthStore((state) => state.role);
  const isHydrated = useAuthStore((state) => state.isHydrated);

  // Redirect based on authenticated session state
  useEffect(() => {
    if (!isHydrated) return;
    const inAuthGroup = segments[0] === '(auth)';

    if (!token && !inAuthGroup) {
      router.replace('/(auth)/login');
    } else if (token && inAuthGroup) {
      router.replace('/(tabs)');
    }
  }, [token, isHydrated, segments, router]);

  // Verify live session validity when app launches or returns to foreground
  useEffect(() => {
    if (!token) return;

    const verifyActiveSession = () => {
      void getSessionStatusApi().catch(() => {
        // Response interceptor handles 401/403 session invalidation & notice
      });
    };

    verifyActiveSession();

    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active' && useAuthStore.getState().token) {
        verifyActiveSession();
        if (useAuthStore.getState().role === 'store_admin') {
          void useNotificationStore.getState().fetchNotifications({ silent: true });
        }
      }
    });

    return () => sub.remove();
  }, [token]);

  // Register Admin Expo push token when Store Admin signs in
  useEffect(() => {
    if (!token || role !== 'store_admin') return;
    let active = true;
    const syncPushRegistration = async () => {
      await useNotificationStore.getState().fetchNotifications({ silent: true });
      if (!active) return;
      const enabled = useNotificationStore.getState().pushEnabled;
      if (!enabled) return;
      const reg = await requestAndRegisterPushTokenAsync();
      if (!active || !reg.granted || !reg.token) return;
      await useNotificationStore.getState().togglePushPreference({
        pushEnabled: true,
        expoPushToken: reg.token,
      });
    };
    void syncPushRegistration();
    return () => {
      active = false;
    };
  }, [token, role]);

  return (
    <ThemeProvider
      value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}
    >
      <Stack>
        <Stack.Screen
          name="(auth)"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="(tabs)"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="notifications"
          options={{
            title: 'Notifications',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerTintColor: '#14213D',
            headerTitleStyle: { fontWeight: '800' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="settings"
          options={{
            title: 'Settings',
            headerStyle: { backgroundColor: '#FFFFFF' },
            headerTintColor: '#14213D',
            headerTitleStyle: { fontWeight: '800' },
            headerShadowVisible: false,
          }}
        />
        <Stack.Screen
          name="modal"
          options={{ presentation: 'modal' }}
        />
      </Stack>
    </ThemeProvider>
  );
}
