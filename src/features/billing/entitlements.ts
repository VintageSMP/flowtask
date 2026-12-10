import { env } from '@/lib/env';

/**
 * Freemium model.
 *
 * No purchase is implemented in this build. `BillingProvider` is the seam where RevenueCat
 * plugs in later (see README -> "Adding RevenueCat"). Until then every user is on the free
 * plan, apart from a redeemed promo code (features/billing/promo.ts) and the DEV-ONLY override
 * below, which is compiled out of production builds (`__DEV__` is false there). Neither is a purchase.
 */

export type Feature =
  | 'advancedScheduling'
  | 'advancedAnalytics'
  | 'unlimitedProjects'
  | 'premiumThemes'
  | 'productivityInsights';

export const FEATURE_LABELS: Record<Feature, { title: string; description: string }> = {
  advancedScheduling: {
    title: 'Advanced scheduling',
    description: 'Plan up to 14 working days ahead with buffers between tasks and deadline protection.',
  },
  advancedAnalytics: {
    title: 'Advanced analytics',
    description: '90 day history, project and priority breakdowns, and your most productive hours.',
  },
  unlimitedProjects: { title: 'Unlimited projects', description: 'Organise everything without the 3 project limit.' },
  premiumThemes: { title: 'Premium themes', description: 'Aurora, Ember, Ocean and Mono accent themes.' },
  productivityInsights: { title: 'Productivity insights', description: 'Personal, plain-language tips based on how you work.' },
};

export const FREE_LIMITS = {
  maxProjects: 3,
  analyticsDays: 30,
} as const;

/** Display prices. Replace with localized `product.priceString` from RevenueCat once connected. */
export const PRICING = {
  monthly: { id: 'flowtask_pro_monthly', label: 'Monthly', price: '€3.99', period: 'per month' },
  yearly: { id: 'flowtask_pro_yearly', label: 'Yearly', price: '€29.99', period: 'per year', savingPercent: 37 },
} as const;

export interface EntitlementState {
  isPro: boolean;
  source: 'none' | 'dev-override' | 'revenuecat' | 'promo';
}

export const FREE_ENTITLEMENT: EntitlementState = { isPro: false, source: 'none' };
export const PROMO_ENTITLEMENT: EntitlementState = { isPro: true, source: 'promo' };

/** The contract the RevenueCat integration will fulfil. */
export interface BillingProvider {
  readonly isConfigured: boolean;
  /** Identify the user (their Supabase id) so purchases follow the account across devices. */
  configure(appUserId: string | null): Promise<void>;
  getEntitlement(): Promise<EntitlementState>;
  /** Start a purchase for a package from the current offering. */
  purchase(packageId: string): Promise<EntitlementState>;
  restore(): Promise<EntitlementState>;
}

/** Honest placeholder: reports the free plan and refuses to purchase. */
export const notConfiguredBilling: BillingProvider = {
  isConfigured: false,
  async configure() {},
  async getEntitlement() {
    return FREE_ENTITLEMENT;
  },
  async purchase() {
    throw new Error('Purchases are not available in this build.');
  },
  async restore() {
    throw new Error('Purchases are not available in this build.');
  },
};

export const billing: BillingProvider = notConfiguredBilling;

declare const __DEV__: boolean;

/** Resolves the effective entitlement. Pure so it can be unit-tested. */
export function resolveEntitlement(provider: EntitlementState, opts: { dev: boolean; forcePro: boolean }): EntitlementState {
  if (opts.dev && opts.forcePro) return { isPro: true, source: 'dev-override' };
  return provider;
}

export function currentEntitlement(provider: EntitlementState = FREE_ENTITLEMENT, promoRedeemed = false): EntitlementState {
  const base = provider.isPro ? provider : promoRedeemed ? PROMO_ENTITLEMENT : provider;
  return resolveEntitlement(base, { dev: typeof __DEV__ !== 'undefined' && __DEV__, forcePro: env.devForcePro });
}

export function canUse(feature: Feature, ent: EntitlementState): boolean {
  void feature; // every current feature is Pro-only; kept explicit so free features can be added per feature
  return ent.isPro;
}

export function projectLimitReached(activeProjectCount: number, ent: EntitlementState): boolean {
  return !ent.isPro && activeProjectCount >= FREE_LIMITS.maxProjects;
}

export function allowedAnalyticsDays(requested: number, ent: EntitlementState): number {
  return ent.isPro ? requested : Math.min(requested, FREE_LIMITS.analyticsDays);
}
