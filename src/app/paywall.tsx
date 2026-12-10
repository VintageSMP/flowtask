import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TextField } from '@/components/forms';
import { AppText, Button, GlassCard, IconButton, toast } from '@/components/ui';
import { FEATURE_LABELS, PRICING, billing, type Feature } from '@/features/billing/entitlements';
import { useEntitlement } from '@/hooks/useData';
import { env } from '@/lib/env';
import { openLink } from '@/lib/links';
import { usePromoStore } from '@/store/promoStore';
import { space, useTheme } from '@/theme';

const ORDER: Feature[] = ['advancedScheduling', 'advancedAnalytics', 'unlimitedProjects', 'premiumThemes', 'productivityInsights'];

/**
 * Pro offer screen. Purchases are NOT implemented: until a RevenueCat provider is connected
 * (see README) the purchase buttons say so plainly. The only way to unlock Pro here is a
 * valid promo code (features/billing/promo.ts); the list of codes is never shown in the app.
 */
export default function Paywall() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const entitlement = useEntitlement();
  const [plan, setPlan] = useState<'yearly' | 'monthly'>('yearly');
  const available = billing.isConfigured;
  const redeem = usePromoStore((st) => st.redeem);
  const [codeOpen, setCodeOpen] = useState(false);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const submitCode = () => {
    if (checking || !code.trim()) return;
    setChecking(true);
    setCodeError(null);
    // Let the spinner paint first: hashing takes a moment on slower phones.
    setTimeout(() => {
      const res = redeem(code);
      setChecking(false);
      if (res.ok) {
        setCode('');
        setCodeOpen(false);
        toast.show('FlowTask Pro unlocked. Enjoy!');
      } else if (res.reason === 'locked') {
        const mins = Math.max(1, Math.ceil((res.retryAt - Date.now()) / 60000));
        setCodeError(`Too many attempts. Try again in ${mins} min.`);
      } else if (res.reason === 'already') {
        setCodeError('Pro is already unlocked on this device.');
      } else {
        setCodeError("That code isn't valid.");
      }
    }, 30);
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.scheme === 'dark' ? '#0C0619' : '#F5F3FB' }}>
      <LinearGradient colors={[c.accentGradient[1] + '55', 'transparent']} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 320 }} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingTop: Math.max(insets.top, 16) + space.sm, paddingBottom: insets.bottom + space.xxl }} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
          <IconButton icon="close" label="Close" filled onPress={() => router.back()} />
        </View>

        <View style={{ alignItems: 'center', marginTop: space.sm }}>
          <LinearGradient colors={c.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 68, height: 68, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="diamond" size={32} color="#fff" />
          </LinearGradient>
          <AppText variant="display" style={{ marginTop: space.lg }}>FlowTask Pro</AppText>
          <AppText color="secondary" align="center" style={{ marginTop: 6, maxWidth: 320 }}>Everything in Free, plus the tools for people who plan seriously.</AppText>
        </View>

        <GlassCard style={{ marginTop: space.xl }} padding={space.lg}>
          {ORDER.map((f, i) => (
            <View key={f} style={{ flexDirection: 'row', paddingVertical: 10, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: c.border }}>
              <Ionicons name="checkmark-circle" size={20} color={c.accent} style={{ marginRight: 12, marginTop: 1 }} />
              <View style={{ flex: 1 }}>
                <AppText variant="bodyStrong">{FEATURE_LABELS[f].title}</AppText>
                <AppText variant="caption" color="secondary" style={{ marginTop: 2 }}>{FEATURE_LABELS[f].description}</AppText>
              </View>
            </View>
          ))}
        </GlassCard>

        {entitlement.isPro ? (
          <>
            <AppText color="success" align="center" style={{ marginTop: space.xl }}>
              {entitlement.source === 'promo' ? 'FlowTask Pro is active on this device.' : 'Pro features are unlocked in this development build.'}
            </AppText>
            <Button title="Done" onPress={() => router.back()} style={{ marginTop: space.lg }} />
          </>
        ) : (
          <>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: space.lg }}>
          {(['yearly', 'monthly'] as const).map((id) => {
            const p = PRICING[id];
            const selected = plan === id;
            return (
              <Pressable
                key={id}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={`${p.label} ${p.price} ${p.period}`}
                onPress={() => setPlan(id)}
                style={{ flex: 1, borderRadius: 18, padding: space.lg, borderWidth: 2, borderColor: selected ? c.accent : c.border, backgroundColor: selected ? c.accentSoft : c.surface }}
              >
                {id === 'yearly' ? <AppText variant="label" color="accent">SAVE {PRICING.yearly.savingPercent}%</AppText> : <AppText variant="label" color="tertiary"> </AppText>}
                <AppText variant="title" style={{ marginTop: 4 }}>{p.price}</AppText>
                <AppText variant="caption" color="secondary">{p.period}</AppText>
              </Pressable>
            );
          })}
        </View>

        {available ? (
          <Button title={`Continue with ${PRICING[plan].label}`} onPress={() => billing.purchase(PRICING[plan].id).catch(() => {})} style={{ marginTop: space.lg }} />
        ) : (
          <>
            <Button title="Not available yet" disabled onPress={() => {}} style={{ marginTop: space.lg }} />
            <AppText variant="caption" color="tertiary" align="center" style={{ marginTop: space.sm }}>
              Subscriptions are not available in this version of FlowTask yet. You have not been charged and nothing was purchased.
            </AppText>
          </>
        )}
        <Button title="Restore purchases" kind="ghost" small disabled={!available} onPress={() => billing.restore().catch(() => {})} style={{ marginTop: space.sm }} />

          </>
        )}

        {!entitlement.isPro ? (
          <View style={{ marginTop: space.md }}>
            {codeOpen ? (
              <GlassCard padding={space.lg}>
                <TextField
                  label="Promo code"
                  icon="pricetag-outline"
                  value={code}
                  onChangeText={(t) => { setCode(t); setCodeError(null); }}
                  placeholder="Enter your code"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="off"
                  spellCheck={false}
                  returnKeyType="done"
                  onSubmitEditing={submitCode}
                  error={codeError}
                />
                <Button title={checking ? 'Checking…' : 'Redeem'} onPress={submitCode} disabled={checking || !code.trim()} />
              </GlassCard>
            ) : (
              <Button title="Have a promo code?" kind="ghost" small onPress={() => setCodeOpen(true)} />
            )}
          </View>
        ) : null}

        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 20, marginTop: space.md }}>
          {env.termsUrl ? <Pressable accessibilityRole="link" onPress={() => openLink(env.termsUrl)}><AppText variant="caption" color="tertiary">Terms</AppText></Pressable> : null}
          {env.privacyUrl ? <Pressable accessibilityRole="link" onPress={() => openLink(env.privacyUrl)}><AppText variant="caption" color="tertiary">Privacy</AppText></Pressable> : null}
        </View>
      </ScrollView>
    </View>
  );
}
