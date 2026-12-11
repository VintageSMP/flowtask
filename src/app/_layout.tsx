import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, useFonts } from '@expo-google-fonts/inter';
import * as Notifications from 'expo-notifications';
import { Stack, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ToastHost, tap, toast } from '@/components/ui';
import { backupService } from '@/features/backup/instance';
import { startTimerService } from '@/features/timer/service';
import { configureNotifications, startNotificationService } from '@/features/notifications/scheduler';
import { startSyncService } from '@/features/sync/syncService';
import { useEntitlement } from '@/hooks/useData';
import { canEnterApp, useAuthStore } from '@/store/authStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useTaskStore } from '@/store/taskStore';
import { ThemeProvider, useTheme } from '@/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});
configureNotifications();

function Shell() {
  const { c } = useTheme();
  const status = useAuthStore((s) => s.status);
  const guest = useAuthStore((s) => s.guest);
  const allowed = canEnterApp(status, guest);

  return (
    <>
      <StatusBar style={c.scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, animation: 'fade' }}>
        <Stack.Protected guard={!allowed}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Protected guard={allowed}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="settings" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="projects" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="task/[id]" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
          <Stack.Screen name="paywall" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        </Stack.Protected>
      </Stack>
      <ToastHost />
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  const dataReady = useTaskStore((s) => s.hydrated);
  const settingsReady = useSettingsStore((s) => s.hydrated);
  const authStatus = useAuthStore((s) => s.status);
  const themeMode = useSettingsStore((s) => s.settings.themeMode);
  const accentId = useSettingsStore((s) => s.settings.accentId);
  const entitlement = useEntitlement();

  // Never block the app on a font failure: fall back to the system font.
  const ready = (fontsLoaded || !!fontError) && dataReady && settingsReady && authStatus !== 'loading';

  useEffect(() => useAuthStore.getState().init(), []);

  useEffect(() => {
    if (ready) SplashScreen.hide();
  }, [ready]);

  // Background services start once local data is loaded.
  useEffect(() => {
    if (!dataReady || !settingsReady) return;
    const stopSync = startSyncService();
    const stopNotifs = startNotificationService();
    const stopBackup = Platform.OS === 'web' ? () => {} : backupService.start();
    const stopTimer = startTimerService({
      onFinished: (t) => {
        tap('success');
        toast.show(`Time’s up: ${t.title || 'your task'}`);
      },
    });
    return () => {
      stopTimer();
      stopSync();
      stopNotifs();
      stopBackup();
    };
  }, [dataReady, settingsReady]);

  // Tapping a reminder opens that task.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const open = (resp: Notifications.NotificationResponse | null) => {
      const id = resp?.notification.request.content.data?.taskId;
      if (typeof id === 'string') router.push({ pathname: '/task/[id]', params: { id } });
    };
    Notifications.getLastNotificationResponseAsync().then(open).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, []);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider mode={themeMode} accentId={accentId} entitlement={entitlement}>
          <Shell />
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
