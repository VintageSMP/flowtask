import {
  FREE_ENTITLEMENT,
  FREE_LIMITS,
  PRICING,
  allowedAnalyticsDays,
  canUse,
  notConfiguredBilling,
  projectLimitReached,
  resolveEntitlement,
} from '@/features/billing/entitlements';

const PRO = { isPro: true, source: 'revenuecat' as const };

describe('entitlements', () => {
  it('free users cannot use Pro features, Pro users can', () => {
    expect(canUse('advancedScheduling', FREE_ENTITLEMENT)).toBe(false);
    expect(canUse('premiumThemes', FREE_ENTITLEMENT)).toBe(false);
    expect(canUse('advancedScheduling', PRO)).toBe(true);
  });

  it('limits free users to 3 projects', () => {
    expect(projectLimitReached(2, FREE_ENTITLEMENT)).toBe(false);
    expect(projectLimitReached(FREE_LIMITS.maxProjects, FREE_ENTITLEMENT)).toBe(true);
    expect(projectLimitReached(50, PRO)).toBe(false);
  });

  it('free analytics covers daily, weekly and monthly (30 days); 90 days is Pro', () => {
    expect(allowedAnalyticsDays(7, FREE_ENTITLEMENT)).toBe(7);
    expect(allowedAnalyticsDays(30, FREE_ENTITLEMENT)).toBe(30);
    expect(allowedAnalyticsDays(90, FREE_ENTITLEMENT)).toBe(30);
    expect(allowedAnalyticsDays(90, PRO)).toBe(90);
  });

  it('the dev override works only in dev builds', () => {
    expect(resolveEntitlement(FREE_ENTITLEMENT, { dev: true, forcePro: true }).isPro).toBe(true);
    expect(resolveEntitlement(FREE_ENTITLEMENT, { dev: false, forcePro: true }).isPro).toBe(false); // production build
    expect(resolveEntitlement(FREE_ENTITLEMENT, { dev: true, forcePro: false }).isPro).toBe(false);
  });

  it('the placeholder billing provider never grants Pro and refuses purchases', async () => {
    expect(notConfiguredBilling.isConfigured).toBe(false);
    expect((await notConfiguredBilling.getEntitlement()).isPro).toBe(false);
    await expect(notConfiguredBilling.purchase('x')).rejects.toThrow(/not available/i);
    await expect(notConfiguredBilling.restore()).rejects.toThrow(/not available/i);
  });

  it('uses the agreed prices', () => {
    expect(PRICING.monthly.price).toBe('€3.99');
    expect(PRICING.yearly.price).toBe('€29.99');
    // 12 x 3.99 = 47.88; 29.99 is ~37% cheaper.
    expect(Math.round((1 - 29.99 / (3.99 * 12)) * 100)).toBe(PRICING.yearly.savingPercent);
  });
});
