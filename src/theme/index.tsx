import React, { createContext, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';

import { canUse, type EntitlementState } from '@/features/billing/entitlements';
import type { Priority, ThemeMode } from '@/types';

export interface Accent {
  id: string;
  name: string;
  /** Gradient stops, light to deep. */
  gradient: [string, string];
  /** Main solid colour for the current scheme is derived from this. */
  base: string;
  premium: boolean;
}

export const ACCENTS: Accent[] = [
  { id: 'violet', name: 'Violet', base: '#8B5CF6', gradient: ['#A78BFA', '#6D28D9'], premium: false },
  { id: 'aurora', name: 'Aurora', base: '#2DD4BF', gradient: ['#5EEAD4', '#7C3AED'], premium: true },
  { id: 'ember', name: 'Ember', base: '#FB7185', gradient: ['#FDA4AF', '#EA580C'], premium: true },
  { id: 'ocean', name: 'Ocean', base: '#38BDF8', gradient: ['#7DD3FC', '#2563EB'], premium: true },
  { id: 'mono', name: 'Mono', base: '#A1A1AA', gradient: ['#E4E4E7', '#52525B'], premium: true },
];

export function resolveAccent(id: string, ent: EntitlementState): Accent {
  const found = ACCENTS.find((a) => a.id === id) ?? ACCENTS[0];
  // A premium theme chosen while Pro (e.g. an expired subscription) falls back gracefully.
  return found.premium && !canUse('premiumThemes', ent) ? ACCENTS[0] : found;
}

export interface Palette {
  scheme: 'dark' | 'light';
  bg: string;
  /** Subtle gradient behind screens: [top, bottom]. */
  bgGradient: [string, string];
  surface: string;
  surfaceStrong: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  accent: string;
  accentGradient: [string, string];
  /** Text colour on top of the accent gradient. */
  onAccent: string;
  accentSoft: string;
  success: string;
  warning: string;
  danger: string;
  overlay: string;
  blurTint: 'dark' | 'light';
  priority: Record<Priority, string>;
  shadow: string;
}

export function buildPalette(scheme: 'dark' | 'light', accent: Accent): Palette {
  const dark = scheme === 'dark';
  return {
    scheme,
    bg: dark ? '#07040F' : '#F5F3FB',
    bgGradient: dark ? ['#12082B', '#07040F'] : ['#EDE9FE', '#F5F3FB'],
    surface: dark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.78)',
    surfaceStrong: dark ? 'rgba(255,255,255,0.10)' : '#FFFFFF',
    border: dark ? 'rgba(255,255,255,0.10)' : 'rgba(76,29,149,0.10)',
    borderStrong: dark ? 'rgba(255,255,255,0.18)' : 'rgba(76,29,149,0.20)',
    text: dark ? '#F8F7FC' : '#14102A',
    textSecondary: dark ? 'rgba(248,247,252,0.68)' : 'rgba(20,16,42,0.66)',
    textTertiary: dark ? 'rgba(248,247,252,0.42)' : 'rgba(20,16,42,0.42)',
    accent: accent.base,
    accentGradient: accent.gradient,
    onAccent: '#FFFFFF',
    accentSoft: hexToRgba(accent.base, dark ? 0.18 : 0.14),
    success: dark ? '#34D399' : '#059669',
    warning: dark ? '#FBBF24' : '#D97706',
    danger: dark ? '#F87171' : '#DC2626',
    overlay: dark ? 'rgba(0,0,0,0.6)' : 'rgba(20,16,42,0.35)',
    blurTint: dark ? 'dark' : 'light',
    priority: dark
      ? { low: '#94A3B8', medium: '#60A5FA', high: '#FBBF24', urgent: '#F87171' }
      : { low: '#64748B', medium: '#2563EB', high: '#D97706', urgent: '#DC2626' },
    shadow: dark ? '#000000' : '#4C1D95',
  };
}

export function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

export function resolveScheme(mode: ThemeMode, system: 'dark' | 'light' | null | undefined): 'dark' | 'light' {
  if (mode === 'system') return system === 'light' ? 'light' : 'dark';
  return mode;
}

export const radius = { sm: 10, md: 14, lg: 20, xl: 28, pill: 999 } as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const font = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
} as const;

export const type = {
  display: { fontFamily: font.bold, fontSize: 32, lineHeight: 38, letterSpacing: -0.8 },
  title: { fontFamily: font.bold, fontSize: 24, lineHeight: 30, letterSpacing: -0.5 },
  heading: { fontFamily: font.semibold, fontSize: 18, lineHeight: 24, letterSpacing: -0.2 },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 21 },
  bodyStrong: { fontFamily: font.semibold, fontSize: 15, lineHeight: 21 },
  caption: { fontFamily: font.medium, fontSize: 12, lineHeight: 16, letterSpacing: 0.2 },
  label: { fontFamily: font.semibold, fontSize: 11, lineHeight: 14, letterSpacing: 0.8 },
} as const;

interface ThemeValue {
  c: Palette;
  accent: Accent;
}

const ThemeContext = createContext<ThemeValue>({ c: buildPalette('dark', ACCENTS[0]), accent: ACCENTS[0] });

export function ThemeProvider({
  mode,
  accentId,
  entitlement,
  children,
}: {
  mode: ThemeMode;
  accentId: string;
  entitlement: EntitlementState;
  children: React.ReactNode;
}) {
  const system = useColorScheme();
  const scheme = resolveScheme(mode, system);
  const value = useMemo(() => {
    const accent = resolveAccent(accentId, entitlement);
    return { c: buildPalette(scheme, accent), accent };
  }, [scheme, accentId, entitlement]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  return useContext(ThemeContext);
}

/** Space screens leave at the bottom so content clears the floating tab bar. */
export const TAB_INSET = 104;
