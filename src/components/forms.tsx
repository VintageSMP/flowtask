import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerAndroid, type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import React, { forwardRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { radius, space, type as typeScale, useTheme } from '@/theme';

import { AppText, Button, Sheet, tap } from './ui';

export const TextField = forwardRef<
  React.ComponentRef<typeof TextInput>,
  TextInputProps & { label?: string; error?: string | null; icon?: React.ComponentProps<typeof Ionicons>['name'] }
>(function TextField({ label, error, icon, style, multiline, ...rest }, ref) {
  const { c } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ marginBottom: space.md }}>
      {label ? <AppText variant="label" color="tertiary" style={{ marginBottom: 6, textTransform: 'uppercase' }}>{label}</AppText> : null}
      <View
        style={[
          styles.field,
          {
            backgroundColor: c.surface,
            borderColor: error ? c.danger : focused ? c.accent : c.border,
            minHeight: multiline ? 96 : 50,
            alignItems: multiline ? 'flex-start' : 'center',
          },
        ]}
      >
        {icon ? <Ionicons name={icon} size={18} color={c.textTertiary} style={{ marginRight: 10, marginTop: multiline ? 14 : 0 }} /> : null}
        <TextInput
          ref={ref}
          {...rest}
          multiline={multiline}
          accessibilityLabel={label ?? rest.placeholder}
          placeholderTextColor={c.textTertiary}
          selectionColor={c.accent}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          style={[typeScale.body, { flex: 1, color: c.text, paddingVertical: multiline ? 12 : 0, textAlignVertical: multiline ? 'top' : 'center' }, style]}
        />
      </View>
      {error ? <AppText variant="caption" color="danger" style={{ marginTop: 4 }}>{error}</AppText> : null}
    </View>
  );
});

/** A tappable row that opens the native date or time picker (Android dialog / iOS sheet). */
export function DateTimeField({
  label,
  value,
  mode,
  onChange,
  placeholder = 'Not set',
  format,
  clearable = true,
  icon,
}: {
  label: string;
  value: Date | null;
  mode: 'date' | 'time';
  onChange: (d: Date | null) => void;
  placeholder?: string;
  format: (d: Date) => string;
  clearable?: boolean;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
}) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Date>(value ?? new Date());

  const launch = () => {
    tap('select');
    const base = value ?? new Date();
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: base,
        mode,
        is24Hour: true,
        onChange: (e: DateTimePickerEvent, d?: Date) => {
          if (e.type === 'set' && d) {
            // Combine: the date dialog must not wipe the time of day, nor the time dialog the date.
            const merged = new Date(base);
            if (mode === 'date') merged.setFullYear(d.getFullYear(), d.getMonth(), d.getDate());
            else merged.setHours(d.getHours(), d.getMinutes(), 0, 0);
            onChange(merged);
          }
        },
      });
    } else {
      setDraft(base);
      setOpen(true);
    }
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ? format(value) : placeholder}`}
        onPress={launch}
        style={[styles.row, { backgroundColor: c.surface, borderColor: c.border }]}
      >
        {icon ? <Ionicons name={icon} size={18} color={c.textSecondary} style={{ marginRight: 10 }} /> : null}
        <AppText color="secondary" style={{ flex: 1 }}>{label}</AppText>
        <AppText color={value ? 'text' : 'tertiary'} variant="bodyStrong">{value ? format(value) : placeholder}</AppText>
        {value && clearable ? (
          <Pressable hitSlop={10} accessibilityLabel={`Clear ${label}`} accessibilityRole="button" onPress={() => onChange(null)} style={{ marginLeft: 10 }}>
            <Ionicons name="close-circle" size={18} color={c.textTertiary} />
          </Pressable>
        ) : null}
      </Pressable>
      {Platform.OS === 'ios' ? (
        <Sheet visible={open} onClose={() => setOpen(false)} title={label}>
          <DateTimePicker
            value={draft}
            mode={mode}
            display="spinner"
            themeVariant={c.scheme}
            onChange={(_e, d) => d && setDraft(d)}
            style={{ alignSelf: 'center' }}
          />
          <Button
            title="Done"
            onPress={() => {
              onChange(draft);
              setOpen(false);
            }}
          />
        </Sheet>
      ) : null}
    </>
  );
}

export function Stepper({ value, onChange, min, max, step, format }: { value: number; onChange: (n: number) => void; min: number; max: number; step: number; format: (n: number) => string }) {
  const { c } = useTheme();
  const btn = (icon: 'remove' | 'add', delta: number, label: string) => {
    const disabled = (delta < 0 && value <= min) || (delta > 0 && value >= max);
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        disabled={disabled}
        onPress={() => {
          tap('select');
          onChange(Math.min(max, Math.max(min, value + delta)));
        }}
        style={[styles.stepBtn, { backgroundColor: c.surfaceStrong, borderColor: c.border, opacity: disabled ? 0.35 : 1 }]}
      >
        <Ionicons name={icon} size={18} color={c.text} />
      </Pressable>
    );
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {btn('remove', -step, 'Decrease')}
      <AppText variant="bodyStrong" style={{ minWidth: 72, textAlign: 'center' }}>{format(value)}</AppText>
      {btn('add', step, 'Increase')}
    </View>
  );
}

export function SettingRow({
  icon,
  title,
  subtitle,
  right,
  onPress,
  danger = false,
}: {
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  onPress?: () => void;
  danger?: boolean;
}) {
  const { c } = useTheme();
  const content = (
    <View style={styles.settingRow}>
      {icon ? (
        <View style={[styles.settingIcon, { backgroundColor: danger ? 'rgba(248,113,113,0.14)' : c.accentSoft }]}>
          <Ionicons name={icon} size={18} color={danger ? c.danger : c.accent} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <AppText variant="bodyStrong" color={danger ? 'danger' : 'text'}>{title}</AppText>
        {subtitle ? <AppText variant="caption" color="tertiary" style={{ marginTop: 2 }}>{subtitle}</AppText> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color={c.textTertiary} /> : null)}
    </View>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={() => { tap('select'); onPress(); }}>{content}</Pressable>
  ) : (
    content
  );
}

const styles = StyleSheet.create({
  field: { flexDirection: 'row', borderRadius: radius.md, borderWidth: 1, paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', height: 50, borderRadius: radius.md, borderWidth: 1, paddingHorizontal: 14, marginBottom: space.sm },
  stepBtn: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  settingRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  settingIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
});
