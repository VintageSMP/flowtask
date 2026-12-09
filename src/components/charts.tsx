import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, G, Line, LinearGradient as SvgGradient, Path, Stop } from 'react-native-svg';

import { smoothPath } from '@/lib/path';
import { hexToRgba, useTheme } from '@/theme';

import { AppText, tap } from './ui';

export interface BarDatum {
  label: string;
  value: number;
  /** Shown in the readout when selected, e.g. "Mon 9 Mar". */
  detail?: string;
}

function niceMax(v: number): number {
  if (v <= 4) return 4;
  const pow = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

function Bar({ ratio, selected, index, dimmed }: { ratio: number; selected: boolean; index: number; dimmed: boolean }) {
  const { c } = useTheme();
  const h = useSharedValue(0);
  useEffect(() => {
    h.set(withDelay(Math.min(index, 20) * 18, withTiming(ratio, { duration: 600, easing: Easing.out(Easing.cubic) })));
  }, [ratio, index, h]);
  const style = useAnimatedStyle(() => ({ height: `${Math.max(h.value * 100, h.value > 0 ? 3 : 0)}%` }));
  return (
    <View style={styles.barTrack}>
      <Animated.View style={[styles.barFill, style, { opacity: dimmed ? 0.45 : 1 }]}>
        <LinearGradient colors={selected ? [c.accentGradient[0], c.accentGradient[1]] : [hexToRgba(c.accent, 0.9), hexToRgba(c.accentGradient[1], 0.7)]} style={StyleSheet.absoluteFill} />
      </Animated.View>
    </View>
  );
}

/** Interactive bar chart: tap a bar to read its exact value. */
export function BarChart({
  data,
  height = 160,
  unit = '',
  labelEvery = 1,
  formatValue,
}: {
  data: BarDatum[];
  height?: number;
  unit?: string;
  /** Show every Nth x-axis label so dense ranges (30 days) stay readable. */
  labelEvery?: number;
  formatValue?: (v: number) => string;
}) {
  const { c } = useTheme();
  const [selected, setSelected] = useState<number | null>(null);
  const max = useMemo(() => niceMax(Math.max(0, ...data.map((d) => d.value))), [data]);
  const fmt = formatValue ?? ((v: number) => String(v));
  const sel = selected !== null ? data[selected] : null;
  const total = data.reduce((s, d) => s + d.value, 0);

  return (
    <View accessible accessibilityLabel={`Bar chart. Total ${fmt(total)} ${unit}. ${data.map((d) => `${d.detail ?? d.label}: ${fmt(d.value)}`).join(', ')}`}>
      <View style={styles.readout}>
        <AppText variant="heading">{sel ? `${fmt(sel.value)}${unit}` : `${fmt(total)}${unit}`}</AppText>
        <AppText variant="caption" color="tertiary">{sel ? (sel.detail ?? sel.label) : 'Total · tap a bar for details'}</AppText>
      </View>
      <View style={{ height, flexDirection: 'row', alignItems: 'stretch' }}>
        <View style={styles.axis}>
          {[max, max / 2, 0].map((t, i) => (
            <AppText key={i} variant="caption" color="tertiary">{Number.isInteger(t) ? t : t.toFixed(1)}</AppText>
          ))}
        </View>
        <View style={{ flex: 1 }}>
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            {[0, 0.5, 1].map((p) => (
              <View key={p} style={{ position: 'absolute', left: 0, right: 0, top: `${p * 100}%`, height: StyleSheet.hairlineWidth, backgroundColor: c.border }} />
            ))}
          </View>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'stretch', gap: data.length > 20 ? 2 : 6 }}>
            {data.map((d, i) => (
              <Pressable
                key={`${d.label}-${i}`}
                style={{ flex: 1 }}
                accessibilityRole="button"
                accessibilityLabel={`${d.detail ?? d.label}: ${fmt(d.value)}${unit}`}
                onPress={() => {
                  tap('select');
                  setSelected((cur) => (cur === i ? null : i));
                }}
              >
                <Bar ratio={d.value / max} selected={selected === i} dimmed={selected !== null && selected !== i} index={i} />
              </Pressable>
            ))}
          </View>
        </View>
      </View>
      <View style={{ flexDirection: 'row', marginLeft: 28, marginTop: 6, gap: data.length > 20 ? 2 : 6 }}>
        {data.map((d, i) => (
          <View key={`${d.label}-${i}`} style={{ flex: 1, alignItems: 'center' }}>
            {i % labelEvery === 0 ? <AppText variant="caption" color={selected === i ? 'accent' : 'tertiary'} numberOfLines={1} style={{ fontSize: 10 }}>{d.label}</AppText> : null}
          </View>
        ))}
      </View>
    </View>
  );
}

/** Trend line with area fill. Drag a finger across it to scrub through values. */
export function TrendChart({
  data,
  secondary,
  height = 160,
  unit = '',
}: {
  data: BarDatum[];
  /** Optional second series (e.g. moving average), same length as data. */
  secondary?: number[];
  height?: number;
  unit?: string;
}) {
  const { c } = useTheme();
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const padX = 8;
  const padTop = 12;
  const padBottom = 8;
  const max = niceMax(Math.max(0, ...data.map((d) => d.value), ...(secondary ?? [0])));

  const pts = useMemo(() => {
    if (width === 0 || data.length === 0) return [];
    const innerW = width - padX * 2;
    const innerH = height - padTop - padBottom;
    return data.map((d, i) => ({
      x: padX + (data.length === 1 ? innerW / 2 : (i / (data.length - 1)) * innerW),
      y: padTop + innerH - (d.value / max) * innerH,
    }));
  }, [data, width, height, max]);

  const secPts = useMemo(() => {
    if (!secondary || width === 0 || data.length === 0) return [];
    const innerW = width - padX * 2;
    const innerH = height - padTop - padBottom;
    return secondary.map((v, i) => ({
      x: padX + (data.length === 1 ? innerW / 2 : (i / (data.length - 1)) * innerW),
      y: padTop + innerH - (v / max) * innerH,
    }));
  }, [secondary, data.length, width, height, max]);

  const line = smoothPath(pts);
  const area = pts.length > 1 ? `${line} L${pts[pts.length - 1].x},${height - padBottom} L${pts[0].x},${height - padBottom} Z` : '';
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const indexAt = (x: number) => {
    if (data.length <= 1 || width === 0) return 0;
    const t = (x - padX) / (width - padX * 2);
    return Math.max(0, Math.min(data.length - 1, Math.round(t * (data.length - 1))));
  };
  const sel = active !== null ? data[active] : null;
  const last = data[data.length - 1];

  return (
    <View accessible accessibilityLabel={`Trend chart. ${data.map((d) => `${d.detail ?? d.label}: ${d.value}`).join(', ')}`}>
      <View style={styles.readout}>
        <AppText variant="heading">{sel ? `${sel.value}${unit}` : last ? `${last.value}${unit}` : '–'}</AppText>
        <AppText variant="caption" color="tertiary">{sel ? (sel.detail ?? sel.label) : 'Latest · drag to explore'}</AppText>
      </View>
      <View
        onLayout={onLayout}
        style={{ height }}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={(e) => setActive(indexAt(e.nativeEvent.locationX))}
        onResponderMove={(e) => setActive(indexAt(e.nativeEvent.locationX))}
        onResponderRelease={() => setActive(null)}
        onResponderTerminate={() => setActive(null)}
      >
        {width > 0 ? (
          <Svg width={width} height={height}>
            <Defs>
              <SvgGradient id="area" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={c.accent} stopOpacity={0.35} />
                <Stop offset="1" stopColor={c.accent} stopOpacity={0} />
              </SvgGradient>
              <SvgGradient id="stroke" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor={c.accentGradient[0]} />
                <Stop offset="1" stopColor={c.accentGradient[1]} />
              </SvgGradient>
            </Defs>
            {[0, 0.5, 1].map((p) => (
              <Line key={p} x1={0} x2={width} y1={padTop + (height - padTop - padBottom) * p} y2={padTop + (height - padTop - padBottom) * p} stroke={c.border} strokeWidth={StyleSheet.hairlineWidth} />
            ))}
            {area ? <Path d={area} fill="url(#area)" /> : null}
            {secPts.length > 1 ? <Path d={smoothPath(secPts)} stroke={c.textTertiary} strokeWidth={1.5} strokeDasharray="4 4" fill="none" /> : null}
            {line ? <Path d={line} stroke="url(#stroke)" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none" /> : null}
            {active !== null && pts[active] ? (
              <G>
                <Line x1={pts[active].x} x2={pts[active].x} y1={padTop} y2={height - padBottom} stroke={c.borderStrong} strokeWidth={1} />
                <Circle cx={pts[active].x} cy={pts[active].y} r={7} fill={c.bg} stroke={c.accent} strokeWidth={3} />
              </G>
            ) : pts.length > 0 ? (
              <Circle cx={pts[pts.length - 1].x} cy={pts[pts.length - 1].y} r={5} fill={c.accent} />
            ) : null}
          </Svg>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: padX, marginTop: 4 }}>
        <AppText variant="caption" color="tertiary">{data[0]?.label}</AppText>
        <AppText variant="caption" color="tertiary">{last?.label}</AppText>
      </View>
    </View>
  );
}

export interface SliceDatum {
  label: string;
  value: number;
  color: string;
}

/** Donut with a legend; tap a legend row to highlight that slice. */
export function DonutChart({ data, size = 140 }: { data: SliceDatum[]; size?: number }) {
  const { c } = useTheme();
  const [sel, setSel] = useState<number | null>(null);
  const total = data.reduce((s, d) => s + d.value, 0);
  const stroke = 18;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  let offset = 0;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <Svg width={size} height={size}>
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.border} strokeWidth={stroke} fill="none" />
          {total > 0
            ? data.map((d, i) => {
                const len = (d.value / total) * circ;
                const seg = (
                  <Circle
                    key={i}
                    cx={size / 2}
                    cy={size / 2}
                    r={r}
                    stroke={d.color}
                    strokeWidth={sel === i ? stroke + 4 : stroke}
                    strokeOpacity={sel === null || sel === i ? 1 : 0.35}
                    fill="none"
                    strokeDasharray={`${Math.max(0, len - 2)} ${circ - Math.max(0, len - 2)}`}
                    strokeDashoffset={-offset}
                    rotation={-90}
                    origin={`${size / 2}, ${size / 2}`}
                  />
                );
                offset += len;
                return seg;
              })
            : null}
        </Svg>
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <AppText variant="title">{sel !== null ? data[sel].value : total}</AppText>
            <AppText variant="caption" color="tertiary" numberOfLines={1} style={{ maxWidth: size - 50 }}>{sel !== null ? data[sel].label : 'done'}</AppText>
          </View>
        </View>
      </View>
      <View style={{ flex: 1, marginLeft: 16 }}>
        {data.map((d, i) => (
          <Pressable
            key={i}
            accessibilityRole="button"
            accessibilityLabel={`${d.label}: ${d.value}`}
            onPress={() => {
              tap('select');
              setSel((cur) => (cur === i ? null : i));
            }}
            style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 5 }}
          >
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: d.color, marginRight: 8 }} />
            <AppText variant="caption" style={{ flex: 1 }} numberOfLines={1}>{d.label}</AppText>
            <AppText variant="caption" color="secondary">{d.value}</AppText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** 24 cells showing when completions happen; brighter = more. */
export function HourStrip({ hours, format }: { hours: number[]; format: (h: number) => string }) {
  const { c } = useTheme();
  const [sel, setSel] = useState<number | null>(null);
  const max = Math.max(1, ...hours);
  return (
    <View>
      <AppText variant="caption" color="tertiary" style={{ marginBottom: 8 }}>
        {sel !== null ? `${format(sel)}: ${hours[sel]} completed` : 'Tap an hour for details'}
      </AppText>
      <View style={{ flexDirection: 'row', gap: 2 }}>
        {hours.map((v, h) => (
          <Pressable
            key={h}
            accessibilityRole="button"
            accessibilityLabel={`${format(h)}: ${v} completed`}
            onPress={() => {
              tap('select');
              setSel((s) => (s === h ? null : h));
            }}
            style={{ flex: 1, height: 38, borderRadius: 4, backgroundColor: v === 0 ? c.surface : hexToRgba(c.accent, 0.2 + 0.8 * (v / max)), borderWidth: sel === h ? 1.5 : 0, borderColor: c.text }}
          />
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
        {[0, 6, 12, 18, 23].map((h) => (
          <AppText key={h} variant="caption" color="tertiary" style={{ fontSize: 10 }}>{format(h)}</AppText>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  barTrack: { flex: 1, justifyContent: 'flex-end', alignItems: 'stretch' },
  barFill: { borderRadius: 6, overflow: 'hidden', width: '100%' },
  readout: { marginBottom: 12 },
  axis: { width: 28, justifyContent: 'space-between', paddingBottom: 0 },
});
