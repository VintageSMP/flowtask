/**
 * Build-time configuration. Expo inlines EXPO_PUBLIC_* variables when bundling, so they
 * must be referenced statically (no dynamic `process.env[name]` lookups).
 *
 * Nothing secret belongs here: these values ship inside the app binary.
 */
export const env = {
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
  supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
  privacyUrl: process.env.EXPO_PUBLIC_PRIVACY_URL ?? '',
  termsUrl: process.env.EXPO_PUBLIC_TERMS_URL ?? '',
  /** Honoured in development builds only. See billing/entitlements. */
  devForcePro: process.env.EXPO_PUBLIC_DEV_FORCE_PRO === 'true',
  revenueCatIosKey: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY ?? '',
  revenueCatAndroidKey: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? '',
};

export const isSupabaseConfigured = Boolean(env.supabaseUrl && env.supabaseAnonKey);
