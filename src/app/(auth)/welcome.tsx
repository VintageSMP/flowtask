import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TextField } from '@/components/forms';
import { RestoreBackupCard } from '@/components/RestoreBackupCard';
import { AppText, Button, Chip, GlassCard } from '@/components/ui';
import { validateEmail, validatePassword } from '@/features/auth/validation';
import { isSupabaseConfigured } from '@/lib/env';
import { useAuthStore } from '@/store/authStore';
import { radius, space, useTheme } from '@/theme';

type Mode = 'signIn' | 'signUp';

export default function Welcome() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { signIn, signUp, resetPassword, continueAsGuest } = useAuthStore();
  const [mode, setMode] = useState<Mode>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ email?: string | null; password?: string | null; form?: string | null }>({});
  const [info, setInfo] = useState<string | null>(null);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const switchMode = (m: Mode) => {
    setMode(m);
    setErrors({});
    setInfo(null);
  };

  const submit = async () => {
    if (busy) return;
    const emailErr = validateEmail(email);
    const pwErr = validatePassword(password, mode);
    setInfo(null);
    if (emailErr || pwErr) {
      setErrors({ email: emailErr, password: pwErr });
      return;
    }
    setErrors({});
    setBusy(true);
    const res = mode === 'signIn' ? await signIn(email, password) : await signUp(email, password);
    setBusy(false);
    if (!res.ok) setErrors({ form: res.message });
    else if (res.needsConfirmation) {
      setInfo('Account created. Check your inbox and confirm your email, then sign in.');
      setMode('signIn');
      setPassword('');
    }
    // On success the auth listener flips the guard and the app opens by itself.
  };

  const forgot = async () => {
    const emailErr = validateEmail(email);
    if (emailErr) {
      setErrors({ email: emailErr });
      return;
    }
    setBusy(true);
    const res = await resetPassword(email);
    setBusy(false);
    if (res.ok) setInfo(res.message ?? 'Reset link sent.');
    else setErrors({ form: res.message });
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <LinearGradient colors={c.bgGradient} style={{ position: 'absolute', inset: 0 }} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: space.xl, paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.xl }}
        >
          <Animated.View entering={FadeInDown.duration(500)} style={{ alignItems: 'center', marginBottom: space.xxl }}>
            <LinearGradient colors={c.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 76, height: 76, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: space.lg }}>
              <Ionicons name="infinite" size={40} color="#fff" />
            </LinearGradient>
            <AppText variant="display">FlowTask</AppText>
            <AppText color="secondary" align="center" style={{ marginTop: 6 }}>Plan your day. Finish what matters.</AppText>
          </Animated.View>

          {isSupabaseConfigured ? (
            <Animated.View entering={FadeInDown.delay(120).duration(500)}>
              <GlassCard strong padding={space.xl} style={{ borderRadius: radius.xl }}>
                <View style={{ flexDirection: 'row', marginBottom: space.lg }}>
                  <Chip label="Sign in" selected={mode === 'signIn'} onPress={() => switchMode('signIn')} />
                  <Chip label="Create account" selected={mode === 'signUp'} onPress={() => switchMode('signUp')} />
                </View>
                <TextField
                  label="Email"
                  icon="mail-outline"
                  value={email}
                  onChangeText={setEmail}
                  error={errors.email}
                  autoCapitalize="none"
                  autoComplete="email"
                  keyboardType="email-address"
                  textContentType="emailAddress"
                  returnKeyType="next"
                  onSubmitEditing={() => passwordRef.current?.focus()}
                  placeholder="you@example.com"
                />
                <TextField
                  ref={passwordRef}
                  label="Password"
                  icon="lock-closed-outline"
                  value={password}
                  onChangeText={setPassword}
                  error={errors.password}
                  secureTextEntry
                  autoCapitalize="none"
                  autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
                  textContentType={mode === 'signIn' ? 'password' : 'newPassword'}
                  returnKeyType="go"
                  onSubmitEditing={submit}
                  placeholder={mode === 'signUp' ? 'At least 8 characters' : 'Your password'}
                />
                {errors.form ? <AppText color="danger" variant="caption" style={{ marginBottom: space.md }} accessibilityLiveRegion="polite">{errors.form}</AppText> : null}
                {info ? <AppText color="success" variant="caption" style={{ marginBottom: space.md }} accessibilityLiveRegion="polite">{info}</AppText> : null}
                <Button title={mode === 'signIn' ? 'Sign in' : 'Create account'} onPress={submit} loading={busy} />
                {mode === 'signIn' ? <Button title="Forgot password?" kind="ghost" small onPress={forgot} disabled={busy} style={{ marginTop: space.sm }} /> : null}
              </GlassCard>
              <Button title="Continue without an account" kind="ghost" onPress={continueAsGuest} style={{ marginTop: space.lg }} />
              <AppText variant="caption" color="tertiary" align="center" style={{ marginTop: 4 }}>
                Your tasks stay on this device. You can sign in later and they will sync.
              </AppText>
              <RestoreBackupCard style={{ marginTop: space.xl }} />
            </Animated.View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
