import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type ScrollViewProps,
  type StyleProp,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown, useAnimatedProps, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient as SvgGradient, RadialGradient, Stop } from 'react-native-svg';
import { create } from 'zustand';

import { hexToRgba, radius, space, type as typeScale, useTheme } from '@/theme';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];

export function tap(kind: 'light' | 'medium' | 'success' | 'select' = 'light') {
  if (Platform.OS === 'web') return;
  try {
    if (kind === 'success') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    else if (kind === 'select') void Haptics.selectionAsync();
    else void Haptics.impactAsync(kind === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
  } catch {
    /* haptics are a nicety, never an error */
  }
}

// ------------------------------------------------------------------ text
type Variant = keyof typeof typeScale;
interface AppTextProps extends TextProps {
  variant?: Variant;
  color?: 'text' | 'secondary' | 'tertiary' | 'accent' | 'danger' | 'success' | 'warning' | 'onAccent';
  align?: TextStyle['textAlign'];
}

export function AppText({ variant = 'body', color = 'text', align, style, ...rest }: AppTextProps) {
  const { c } = useTheme();
  const map = {
    text: c.text,
    secondary: c.textSecondary,
    tertiary: c.textTertiary,
    accent: c.accent,
    danger: c.danger,
    success: c.success,
    warning: c.warning,
    onAccent: c.onAccent,
  };
  return <Text {...rest} style={[typeScale[variant], { color: map[color], textAlign: align }, style]} />;
}

// ---------------------------------------------------------------- screen
export function Screen({
  children,
  scroll = true,
  padded = true,
  contentStyle,
  refreshControl,
  bottomInset = 0,
  ...rest
}: {
  children: React.ReactNode;
  scroll?: boolean;
  padded?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  /** Extra space at the bottom, e.g. for a floating tab bar. */
  bottomInset?: number;
  refreshControl?: ScrollViewProps['refreshControl'];
} & Pick<ScrollViewProps, 'keyboardShouldPersistTaps'>) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <LinearGradient colors={c.bgGradient} style={StyleSheet.absoluteFill} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} />
      <GlowOrb />
      {scroll ? (
        <ScrollView
          {...rest}
          refreshControl={refreshControl}
          contentContainerStyle={[
            { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + bottomInset + space.xxl, paddingHorizontal: padded ? space.lg : 0 },
            contentStyle,
          ]}
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1, paddingTop: insets.top + space.md, paddingHorizontal: padded ? space.lg : 0 }, contentStyle]}>{children}</View>
      )}
    </View>
  );
}

function GlowOrb() {
  const { c } = useTheme();
  const color = c.accentGradient[1];
  const peak = c.scheme === 'dark' ? 0.5 : 0.2;
  return (
    <View pointerEvents="none" style={styles.orbWrap}>
      <Svg width="100%" height="100%" viewBox="0 0 100 100">
        <Defs>
          <RadialGradient id="orb" cx="50" cy="50" r="50" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={color} stopOpacity={peak} />
            <Stop offset="0.55" stopColor={color} stopOpacity={peak * 0.35} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx="50" cy="50" r="50" fill="url(#orb)" />
      </Svg>
    </View>
  );
}

// ------------------------------------------------------------------ card
export function GlassCard({
  children,
  style,
  onPress,
  padding = space.lg,
  strong = false,
  ...rest
}: {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  padding?: number;
  strong?: boolean;
} & Omit<PressableProps, 'style' | 'children' | 'onPress'>) {
  const { c } = useTheme();
  const inner = (
    <View
      style={[
        styles.card,
        { backgroundColor: strong ? c.surfaceStrong : c.surface, borderColor: c.border, padding, shadowColor: c.shadow },
        style,
      ]}
    >
      {/* Real blur on iOS; Android blur is costly and inconsistent, so it uses the translucent fill only. */}
      {Platform.OS === 'ios' ? <BlurView intensity={24} tint={c.blurTint} style={[StyleSheet.absoluteFill, { borderRadius: radius.lg }]} /> : null}
      {children}
    </View>
  );
  if (!onPress) return inner;
  return (
    <ScalePressable onPress={onPress} {...rest}>
      {inner}
    </ScalePressable>
  );
}

export function ScalePressable({ children, style, onPressIn, onPressOut, ...rest }: PressableProps & { style?: StyleProp<ViewStyle> }) {
  const scale = useSharedValue(1);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Pressable
      {...rest}
      onPressIn={(e) => {
        scale.set(withTiming(0.97, { duration: 90 }));
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.set(withSpring(1, { damping: 14, stiffness: 260 }));
        onPressOut?.(e);
      }}
    >
      <Animated.View style={[a, style]}>{children as React.ReactNode}</Animated.View>
    </Pressable>
  );
}

// ---------------------------------------------------------------- button
type ButtonKind = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  title,
  onPress,
  kind = 'primary',
  icon,
  loading = false,
  disabled = false,
  style,
  small = false,
  accessibilityLabel,
}: {
  title: string;
  onPress: () => void;
  kind?: ButtonKind;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
  accessibilityLabel?: string;
}) {
  const { c } = useTheme();
  const inactive = disabled || loading;
  const fg = kind === 'primary' ? c.onAccent : kind === 'danger' ? c.danger : c.text;
  const content = (
    <View style={[styles.btnInner, { height: small ? 40 : 52 }]}>
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Ionicons name={icon} size={small ? 16 : 18} color={fg} style={{ marginRight: 8 }} /> : null}
      {!loading ? <AppText variant="bodyStrong" style={{ color: fg }}>{title}</AppText> : null}
    </View>
  );
  return (
    <ScalePressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={() => {
        tap('light');
        onPress();
      }}
      style={[{ opacity: disabled ? 0.45 : 1, borderRadius: radius.md }, style]}
    >
      {kind === 'primary' ? (
        <LinearGradient colors={c.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.btn, { shadowColor: c.accent }]}>
          {content}
        </LinearGradient>
      ) : (
        <View
          style={[
            styles.btn,
            {
              backgroundColor: kind === 'ghost' ? 'transparent' : kind === 'danger' ? hexToRgba(c.danger, 0.12) : c.surfaceStrong,
              borderWidth: kind === 'ghost' ? 0 : 1,
              borderColor: kind === 'danger' ? hexToRgba(c.danger, 0.4) : c.border,
            },
          ]}
        >
          {content}
        </View>
      )}
    </ScalePressable>
  );
}

export function IconButton({
  icon,
  onPress,
  label,
  size = 22,
  color,
  filled = false,
}: {
  icon: IconName;
  onPress: () => void;
  label: string;
  size?: number;
  color?: string;
  filled?: boolean;
}) {
  const { c } = useTheme();
  return (
    <ScalePressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={() => {
        tap('select');
        onPress();
      }}
      style={[styles.iconBtn, { backgroundColor: filled ? c.surfaceStrong : 'transparent', borderColor: filled ? c.border : 'transparent' }]}
    >
      <Ionicons name={icon} size={size} color={color ?? c.text} />
    </ScalePressable>
  );
}

// ------------------------------------------------------------------ chips
export function Chip({
  label,
  selected = false,
  onPress,
  icon,
  color,
  locked = false,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName;
  color?: string;
  locked?: boolean;
}) {
  const { c } = useTheme();
  const tint = color ?? c.accent;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={locked ? `${label}, requires Pro` : label}
      disabled={!onPress}
      onPress={() => {
        tap('select');
        onPress?.();
      }}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? hexToRgba(tint, 0.2) : c.surface,
          borderColor: selected ? hexToRgba(tint, 0.7) : c.border,
        },
      ]}
    >
      {icon ? <Ionicons name={icon} size={14} color={selected ? tint : c.textSecondary} style={{ marginRight: 6 }} /> : null}
      <AppText variant="caption" style={{ color: selected ? tint : c.textSecondary }}>{label}</AppText>
      {locked ? <Ionicons name="lock-closed" size={11} color={c.textTertiary} style={{ marginLeft: 6 }} /> : null}
    </Pressable>
  );
}

export function ProBadge() {
  const { c } = useTheme();
  return (
    <LinearGradient colors={c.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.proBadge}>
      <Text style={{ color: '#fff', fontSize: 10, fontWeight: '700', letterSpacing: 0.6 }}>PRO</Text>
    </LinearGradient>
  );
}

// ---------------------------------------------------------------- inputs
export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.sectionHeader}>
      <AppText variant="label" color="tertiary" style={{ textTransform: 'uppercase' }}>{title}</AppText>
      {action ? (
        <Pressable onPress={onAction} hitSlop={10} accessibilityRole="button">
          <AppText variant="caption" color="accent">{action}</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

export function EmptyState({ icon, title, message, action }: { icon: IconName; title: string; message: string; action?: React.ReactNode }) {
  const { c } = useTheme();
  return (
    <Animated.View entering={FadeIn.duration(300)} style={styles.empty}>
      <View style={[styles.emptyIcon, { backgroundColor: c.accentSoft }]}>
        <Ionicons name={icon} size={28} color={c.accent} />
      </View>
      <AppText variant="heading" align="center">{title}</AppText>
      <AppText color="secondary" align="center" style={{ marginTop: 6, maxWidth: 300 }}>{message}</AppText>
      {action ? <View style={{ marginTop: space.lg }}>{action}</View> : null}
    </Animated.View>
  );
}

export function Divider() {
  const { c } = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.border }} />;
}

// -------------------------------------------------------------- checkbox
export function Checkbox({ checked, onToggle, color, label }: { checked: boolean; onToggle: () => void; color?: string; label: string }) {
  const { c } = useTheme();
  const tint = color ?? c.accent;
  const scale = useSharedValue(1);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      hitSlop={10}
      onPress={() => {
        tap(checked ? 'light' : 'success');
        scale.set(withSequence(withTiming(0.8, { duration: 80 }), withSpring(1, { damping: 8, stiffness: 300 })));
        onToggle();
      }}
    >
      <Animated.View
        style={[
          styles.checkbox,
          { borderColor: checked ? tint : c.borderStrong, backgroundColor: checked ? tint : 'transparent' },
          a,
        ]}
      >
        {checked ? <Ionicons name="checkmark" size={16} color="#fff" /> : null}
      </Animated.View>
    </Pressable>
  );
}

// ----------------------------------------------------------- progress ring
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export function ProgressRing({
  percent,
  size = 120,
  stroke = 12,
  label,
  sublabel,
}: {
  percent: number;
  size?: number;
  stroke?: number;
  label?: string;
  sublabel?: string;
}) {
  const { c } = useTheme();
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const progress = useSharedValue(0);
  const clamped = Math.max(0, Math.min(100, percent));
  useEffect(() => {
    progress.set(withTiming(clamped / 100, { duration: 900, easing: Easing.out(Easing.cubic) }));
  }, [clamped, progress]);
  const animatedProps = useAnimatedProps(() => ({ strokeDashoffset: circumference * (1 - progress.value) }));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessible accessibilityRole="progressbar" accessibilityLabel={`${clamped} percent complete`}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Defs>
          <SvgGradient id="ring" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={c.accentGradient[0]} />
            <Stop offset="1" stopColor={c.accentGradient[1]} />
          </SvgGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.border} strokeWidth={stroke} fill="none" />
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke="url(#ring)"
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${circumference} ${circumference}`}
          animatedProps={animatedProps}
          rotation={-90}
          origin={`${size / 2}, ${size / 2}`}
        />
      </Svg>
      <AppText variant="title">{label ?? `${clamped}%`}</AppText>
      {sublabel ? <AppText variant="caption" color="tertiary">{sublabel}</AppText> : null}
    </View>
  );
}

// ---------------------------------------------------------------- sheet
export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title?: string; children: React.ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }]} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
        <View style={{ flex: 1, justifyContent: 'flex-end' }} pointerEvents="box-none">
          <Animated.View
            entering={FadeInDown.duration(220)}
            style={[styles.sheet, { backgroundColor: c.scheme === 'dark' ? '#150C2E' : '#FFFFFF', borderColor: c.borderStrong, paddingBottom: insets.bottom + space.lg, maxHeight: '85%' }]}
          >
            <View style={[styles.grabber, { backgroundColor: c.borderStrong }]} />
            {title ? <AppText variant="heading" style={{ marginBottom: space.md }}>{title}</AppText> : null}
            {children}
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ----------------------------------------------------------------- toast
interface ToastState {
  message: string | null;
  actionLabel?: string;
  onAction?: () => void;
  tone: 'info' | 'error';
  seq: number;
  show: (message: string, opts?: { actionLabel?: string; onAction?: () => void; tone?: 'info' | 'error' }) => void;
  hide: () => void;
}

export const useToast = create<ToastState>((set) => ({
  message: null,
  tone: 'info',
  seq: 0,
  show: (message, opts) => set((s) => ({ message, actionLabel: opts?.actionLabel, onAction: opts?.onAction, tone: opts?.tone ?? 'info', seq: s.seq + 1 })),
  hide: () => set({ message: null, actionLabel: undefined, onAction: undefined }),
}));

export const toast = {
  show: (message: string, opts?: { actionLabel?: string; onAction?: () => void }) => useToast.getState().show(message, opts),
  error: (message: string) => useToast.getState().show(message, { tone: 'error' }),
};

export function ToastHost({ bottomOffset = 0 }: { bottomOffset?: number }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { message, actionLabel, onAction, tone, seq, hide } = useToast();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (message) timer.current = setTimeout(hide, actionLabel ? 6000 : 3500);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [message, seq, actionLabel, hide]);
  if (!message) return null;
  return (
    <Animated.View
      key={seq}
      entering={FadeInDown.duration(200)}
      pointerEvents="box-none"
      style={[styles.toastWrap, { bottom: insets.bottom + bottomOffset + space.md }]}
    >
      <View
        accessibilityLiveRegion="polite"
        style={[styles.toast, { backgroundColor: c.scheme === 'dark' ? '#241648' : '#1E1B33', borderColor: tone === 'error' ? c.danger : c.borderStrong }]}
      >
        <Ionicons name={tone === 'error' ? 'alert-circle' : 'checkmark-circle'} size={18} color={tone === 'error' ? c.danger : c.success} />
        <Text style={[typeScale.body, { color: '#F8F7FC', flex: 1, marginHorizontal: 10 }]} numberOfLines={2}>{message}</Text>
        {actionLabel ? (
          <Pressable
            hitSlop={10}
            accessibilityRole="button"
            onPress={() => {
              onAction?.();
              hide();
            }}
          >
            <Text style={[typeScale.bodyStrong, { color: c.accentGradient[0] }]}>{actionLabel}</Text>
          </Pressable>
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  orbWrap: { position: 'absolute', top: -170, right: -150, width: 460, height: 460 },
  card: {
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth * 2,
    overflow: 'hidden',
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 2,
  },
  btn: { borderRadius: radius.md, overflow: 'hidden', shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 6 } },
  btnInner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth * 2 },
  chip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, height: 34, borderRadius: radius.pill, borderWidth: 1, marginRight: 8 },
  proBadge: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: space.xl, marginBottom: space.sm, paddingHorizontal: 2 },
  empty: { alignItems: 'center', paddingVertical: space.xxl, paddingHorizontal: space.lg },
  emptyIcon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: space.lg },
  checkbox: { width: 24, height: 24, borderRadius: 8, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  sheet: { borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, borderWidth: 1, borderBottomWidth: 0, paddingHorizontal: space.lg, paddingTop: space.sm },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: space.md },
  toastWrap: { position: 'absolute', left: space.lg, right: space.lg, alignItems: 'center' },
  toast: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, borderRadius: radius.md, borderWidth: 1, maxWidth: 520, width: '100%' },
});
