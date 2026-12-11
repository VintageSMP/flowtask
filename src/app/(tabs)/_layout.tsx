import { BlurView } from 'expo-blur';
import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import React from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { TAB_BAR_HEIGHT, TimerBar } from '@/components/TimerBar';
import { AppText, tap, type IconName } from '@/components/ui';
import { radius, useTheme } from '@/theme';


const TABS: Record<string, { label: string; icon: IconName; iconActive: IconName }> = {
  index: { label: 'Home', icon: 'home-outline', iconActive: 'home' },
  tasks: { label: 'Tasks', icon: 'checkmark-circle-outline', iconActive: 'checkmark-circle' },
  planner: { label: 'Planner', icon: 'sparkles-outline', iconActive: 'sparkles' },
  calendar: { label: 'Calendar', icon: 'calendar-outline', iconActive: 'calendar' },
  analytics: { label: 'Insights', icon: 'stats-chart-outline', iconActive: 'stats-chart' },
};

function GlassTabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      <View style={[styles.bar, { borderColor: c.borderStrong, backgroundColor: Platform.OS === 'ios' ? (c.scheme === 'dark' ? 'rgba(20,12,44,0.88)' : 'rgba(255,255,255,0.92)') : (c.scheme === 'dark' ? 'rgba(20,12,44,0.97)' : 'rgba(255,255,255,0.98)'), shadowColor: c.shadow }]}>
        {Platform.OS === 'ios' ? <BlurView intensity={40} tint={c.blurTint} style={StyleSheet.absoluteFill} /> : null}
        {state.routes.map((route, index) => {
          const meta = TABS[route.name];
          if (!meta) return null;
          const focused = state.index === index;
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={meta.label}
              style={styles.item}
              onPress={() => {
                const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!focused && !e.defaultPrevented) {
                  tap('select');
                  navigateToTab(route.key);
                }
              }}
            >
              <View style={[styles.pill, focused && { backgroundColor: c.accentSoft }]}>
                <Ionicons name={focused ? meta.iconActive : meta.icon} size={22} color={focused ? c.accent : c.textTertiary} />
              </View>
              <AppText variant="caption" style={{ color: focused ? c.accent : c.textTertiary, fontSize: 10, marginTop: 2 }}>{meta.label}</AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  return (
    <>
      <Tabs tabBar={(p) => <GlassTabBar {...p} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: 'transparent' } }}>
        <Tabs.Screen name="index" />
        <Tabs.Screen name="tasks" />
        <Tabs.Screen name="planner" />
        <Tabs.Screen name="calendar" />
        <Tabs.Screen name="analytics" />
      </Tabs>
      <TimerBar />
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 14 },
  bar: {
    flexDirection: 'row',
    height: TAB_BAR_HEIGHT,
    borderRadius: radius.xl,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    paddingHorizontal: 6,
    shadowOpacity: 0.35,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pill: { width: 48, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
});
