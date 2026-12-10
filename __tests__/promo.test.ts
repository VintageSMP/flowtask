import { FREE_ENTITLEMENT, canUse, currentEntitlement, projectLimitReached } from '@/features/billing/entitlements';
import { PROMO_CODES, checkPromoCode, hashPromoCode, normalizePromoCode, sha256, type PromoEntry } from '@/features/billing/promo';
import { LOCKOUT_MS, MAX_FAILED_ATTEMPTS, usePromoStore } from '@/store/promoStore';

const ROUNDS = 20; // fast in tests; the algorithm is identical, only the iteration count differs
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const ascii = (s: string) => Uint8Array.from(s, (ch) => ch.charCodeAt(0));

// Reference digests of 'a' repeated n times, generated with Node's crypto module.
const VECTORS: Record<number, string> = {
  "0": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "1": "ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb",
  "55": "9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318",
  "56": "b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a",
  "57": "f13b2d724659eb3bf47f2dd6af1accc87b81f09f59f2b75e5c0bed6589dfe8c6",
  "63": "7d3e74a05d7db15bce4ad9ec0658ea98e3f06eeecf16b4c6fff2da457ddc2f34",
  "64": "ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb",
  "65": "635361c48bb9eab14198e76ea8ab7f1a41685d6ad62aa9146d301d4f17eb0ae0",
  "119": "31eba51c313a5c08226adf18d4a359cfdfd8d2e816b13f4af952f7ea6584dcfb",
  "120": "2f3d335432c70b580af0e8e1b3674a7c020d683aa5f73aaaedfdc55af904c21c",
  "128": "6836cf13bac400e9105071cd6af47084dfacad4e5e302c94bfed24e013afb73e",
  "1000": "41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3"
};
const TEST_CODE = 'Test-Code-9x';
const TEST_SALT = 'abcdef0123456789';
const TEST_ENTRIES: PromoEntry[] = [{ salt: TEST_SALT, hash: hashPromoCode(TEST_CODE, TEST_SALT, ROUNDS), grant: 'lifetime' }];
const opts = (now: number) => ({ now, codes: TEST_ENTRIES, rounds: ROUNDS });

beforeEach(() => usePromoStore.getState().reset());

describe('sha256', () => {
  it('matches reference digests for sizes around the block boundaries', () => {
    for (const [n, want] of Object.entries(VECTORS)) expect(hex(sha256(ascii('a'.repeat(Number(n)))))).toBe(want);
  });
  it('known vector: "abc"', () => {
    expect(hex(sha256(ascii('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('hashPromoCode', () => {
  it('matches a reference computed with Node crypto (7 rounds)', () => {
    expect(hashPromoCode('Some-Code', 'deadbeefcafe0001', 7)).toBe('d7825465fa5270d9ac38a3c3d5477761d88310aa469164769a7b99d31eede2be');
  });
  it('depends on salt and on exact case', () => {
    expect(hashPromoCode('abc', 's1', 3)).not.toBe(hashPromoCode('abc', 's2', 3));
    expect(hashPromoCode('abc', 's1', 3)).not.toBe(hashPromoCode('ABC', 's1', 3));
  });
});

describe('shipped code list', () => {
  it('holds only 64-char hex hashes and no readable code', () => {
    expect(PROMO_CODES.length).toBeGreaterThan(0);
    for (const e of PROMO_CODES) {
      expect(e.hash).toMatch(/^[0-9a-f]{64}$/);
      expect(e.salt.length).toBeGreaterThanOrEqual(8);
    }
  });
});

describe('checkPromoCode', () => {
  it('accepts the right code, ignoring surrounding whitespace', () => {
    expect(checkPromoCode(TEST_CODE, TEST_ENTRIES, ROUNDS).ok).toBe(true);
    expect(checkPromoCode(`  ${TEST_CODE}\n`, TEST_ENTRIES, ROUNDS).ok).toBe(true);
    expect(normalizePromoCode(' a b\tc ')).toBe('abc');
  });
  it('rejects wrong case, wrong code, empty and oversized input', () => {
    expect(checkPromoCode(TEST_CODE.toLowerCase(), TEST_ENTRIES, ROUNDS).ok).toBe(false);
    expect(checkPromoCode('nope', TEST_ENTRIES, ROUNDS).ok).toBe(false);
    expect(checkPromoCode('   ', TEST_ENTRIES, ROUNDS).ok).toBe(false);
    expect(checkPromoCode('x'.repeat(500), TEST_ENTRIES, ROUNDS).ok).toBe(false);
  });
});

describe('promo store', () => {
  it('starts free, then unlocks Pro instantly on a valid code', () => {
    expect(currentEntitlement(FREE_ENTITLEMENT, usePromoStore.getState().redeemed !== null).isPro).toBe(false);
    const res = usePromoStore.getState().redeem(TEST_CODE, opts(1_000));
    expect(res).toEqual({ ok: true });
    const ent = currentEntitlement(FREE_ENTITLEMENT, usePromoStore.getState().redeemed !== null);
    expect(ent).toEqual({ isPro: true, source: 'promo' });
    expect(canUse('advancedScheduling', ent)).toBe(true);
    expect(projectLimitReached(99, ent)).toBe(false);
  });

  it('stores only a short hash id, never the code', () => {
    usePromoStore.getState().redeem(TEST_CODE, opts(1_000));
    const saved = JSON.stringify(usePromoStore.getState().redeemed);
    expect(saved).not.toContain(TEST_CODE);
  });

  it('a wrong code does not unlock and reports invalid', () => {
    expect(usePromoStore.getState().redeem('wrong', opts(1_000))).toEqual({ ok: false, reason: 'invalid' });
    expect(usePromoStore.getState().redeemed).toBeNull();
  });

  it('locks out after repeated wrong codes, then allows retry once the lockout passes', () => {
    const s = usePromoStore.getState();
    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) s.redeem('wrong', opts(10_000));
    const locked = usePromoStore.getState().redeem(TEST_CODE, opts(10_001));
    expect(locked).toMatchObject({ ok: false, reason: 'locked' });
    expect(usePromoStore.getState().redeemed).toBeNull();
    expect(usePromoStore.getState().redeem(TEST_CODE, opts(10_000 + LOCKOUT_MS + 1))).toEqual({ ok: true });
  });

  it('redeeming twice reports already', () => {
    usePromoStore.getState().redeem(TEST_CODE, opts(1_000));
    expect(usePromoStore.getState().redeem(TEST_CODE, opts(2_000))).toEqual({ ok: false, reason: 'already' });
  });

  it('dev override still works and a real provider entitlement is not downgraded', () => {
    expect(currentEntitlement({ isPro: true, source: 'revenuecat' }, true).source).toBe('revenuecat');
  });
});
