import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { checkPromoCode, type PromoEntry, PROMO_CODES, PROMO_ROUNDS } from '@/features/billing/promo';
import { dataStorage } from '@/lib/storage';

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MS = 5 * 60 * 1000;

export type RedeemResult =
  | { ok: true }
  | { ok: false; reason: 'invalid' }
  | { ok: false; reason: 'locked'; retryAt: number }
  | { ok: false; reason: 'already' };

interface PromoState {
  /** Set once a valid code was redeemed on this device. Only the code's hash id is kept, never the code. */
  redeemed: { id: string; at: string } | null;
  failedAttempts: number;
  lockedUntil: number;
  redeem: (input: string, opts?: { now?: number; codes?: readonly PromoEntry[]; rounds?: number }) => RedeemResult;
  reset: () => void;
}

export const usePromoStore = create<PromoState>()(
  persist(
    (set, get) => ({
      redeemed: null,
      failedAttempts: 0,
      lockedUntil: 0,
      redeem: (input, opts = {}) => {
        const now = opts.now ?? Date.now();
        const { redeemed, lockedUntil, failedAttempts } = get();
        if (redeemed) return { ok: false, reason: 'already' };
        if (now < lockedUntil) return { ok: false, reason: 'locked', retryAt: lockedUntil };
        const result = checkPromoCode(input, opts.codes ?? PROMO_CODES, opts.rounds ?? PROMO_ROUNDS);
        if (result.ok) {
          set({ redeemed: { id: result.hash.slice(0, 12), at: new Date(now).toISOString() }, failedAttempts: 0, lockedUntil: 0 });
          return { ok: true };
        }
        const attempts = failedAttempts + 1;
        if (attempts >= MAX_FAILED_ATTEMPTS) {
          set({ failedAttempts: 0, lockedUntil: now + LOCKOUT_MS });
        } else {
          set({ failedAttempts: attempts });
        }
        return { ok: false, reason: 'invalid' };
      },
      reset: () => set({ redeemed: null, failedAttempts: 0, lockedUntil: 0 }),
    }),
    {
      name: 'flowtask.promo.v1',
      version: 1,
      storage: createJSONStorage(() => dataStorage),
      partialize: (s) => ({ redeemed: s.redeemed, failedAttempts: s.failedAttempts, lockedUntil: s.lockedUntil }),
    },
  ),
);
