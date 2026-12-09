import type { Session, User } from '@supabase/supabase-js';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { isSupabaseConfigured } from '@/lib/env';
import { dataStorage } from '@/lib/storage';
import { supabase } from '@/lib/supabase';

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

export interface AuthResult {
  ok: boolean;
  /** Friendly, user-facing message when ok is false (or extra info when true). */
  message?: string;
  /** Sign-up succeeded but the project requires e-mail confirmation first. */
  needsConfirmation?: boolean;
}

interface AuthState {
  status: AuthStatus;
  session: Session | null;
  user: User | null;
  /** The user chose to use the app without an account. Persisted. */
  guest: boolean;
  init: () => () => void;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signUp: (email: string, password: string) => Promise<AuthResult>;
  resetPassword: (email: string) => Promise<AuthResult>;
  signOut: () => Promise<AuthResult>;
  deleteAccount: () => Promise<AuthResult>;
  continueAsGuest: () => void;
}

/** Turn Supabase/network errors into messages a person can act on, without leaking internals. */
export function friendlyAuthError(error: { message?: string; status?: number; code?: string } | null | undefined): string {
  const msg = (error?.message ?? '').toLowerCase();
  const code = (error?.code ?? '').toLowerCase();
  if (msg.includes('invalid login credentials') || code === 'invalid_credentials') return 'That email or password is not correct.';
  if (msg.includes('email not confirmed') || code === 'email_not_confirmed') return 'Please confirm your email first. Check your inbox for the link.';
  if (msg.includes('already registered') || code === 'user_already_exists') return 'An account with this email already exists. Try signing in.';
  if (msg.includes('password') && (msg.includes('least') || msg.includes('weak') || code === 'weak_password')) return 'Choose a stronger password (at least 8 characters).';
  if (msg.includes('rate limit') || error?.status === 429 || code === 'over_email_send_rate_limit') return 'Too many attempts. Please wait a minute and try again.';
  if (msg.includes('network') || msg.includes('failed to fetch') || msg.includes('timeout')) return 'No connection. Check your internet and try again.';
  if (msg.includes('invalid') && msg.includes('email')) return 'Please enter a valid email address.';
  return 'Something went wrong. Please try again.';
}

const NOT_CONFIGURED: AuthResult = { ok: false, message: 'Cloud sync is not set up in this build.' };

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      status: 'loading',
      session: null,
      user: null,
      guest: false,

      init: () => {
        if (!supabase) {
          set({ status: 'signedOut' });
          return () => {};
        }
        let cancelled = false;
        supabase.auth
          .getSession()
          .then(({ data }) => {
            if (cancelled) return;
            set({ session: data.session, user: data.session?.user ?? null, status: data.session ? 'signedIn' : 'signedOut' });
          })
          .catch(() => {
            if (!cancelled) set({ status: 'signedOut' });
          });
        const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
          set({ session, user: session?.user ?? null, status: session ? 'signedIn' : 'signedOut' });
          if (session) set({ guest: false });
        });
        return () => {
          cancelled = true;
          sub.subscription.unsubscribe();
        };
      },

      signIn: async (email, password) => {
        if (!supabase) return NOT_CONFIGURED;
        try {
          const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
          return error ? { ok: false, message: friendlyAuthError(error) } : { ok: true };
        } catch (e) {
          return { ok: false, message: friendlyAuthError(e as Error) };
        }
      },

      signUp: async (email, password) => {
        if (!supabase) return NOT_CONFIGURED;
        try {
          const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
          if (error) return { ok: false, message: friendlyAuthError(error) };
          // With "Confirm email" enabled no session is returned until the link is opened.
          // Supabase also returns an empty identities list for an already-registered address.
          if (data.user && data.user.identities && data.user.identities.length === 0) {
            return { ok: false, message: friendlyAuthError({ code: 'user_already_exists' }) };
          }
          return { ok: true, needsConfirmation: !data.session };
        } catch (e) {
          return { ok: false, message: friendlyAuthError(e as Error) };
        }
      },

      resetPassword: async (email) => {
        if (!supabase) return NOT_CONFIGURED;
        try {
          const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
          return error ? { ok: false, message: friendlyAuthError(error) } : { ok: true, message: 'If an account exists for that email, a reset link is on its way.' };
        } catch (e) {
          return { ok: false, message: friendlyAuthError(e as Error) };
        }
      },

      signOut: async () => {
        if (!supabase) {
          set({ guest: false });
          return { ok: true };
        }
        try {
          const { error } = await supabase.auth.signOut();
          set({ guest: false });
          return error ? { ok: false, message: friendlyAuthError(error) } : { ok: true };
        } catch (e) {
          return { ok: false, message: friendlyAuthError(e as Error) };
        }
      },

      // Server-side function `delete_my_account()` (supabase/schema.sql) removes the auth user,
      // which cascades to all of their rows. Required by App Store review for apps with sign-up.
      deleteAccount: async () => {
        if (!supabase || get().status !== 'signedIn') return NOT_CONFIGURED;
        try {
          const { error } = await supabase.rpc('delete_my_account');
          if (error) return { ok: false, message: 'Could not delete your account right now. Please try again.' };
          await supabase.auth.signOut().catch(() => {});
          set({ guest: false });
          return { ok: true };
        } catch (e) {
          return { ok: false, message: friendlyAuthError(e as Error) };
        }
      },

      continueAsGuest: () => set({ guest: true }),
    }),
    {
      name: 'flowtask.auth.v1',
      version: 1,
      storage: createJSONStorage(() => dataStorage),
      partialize: (s) => ({ guest: s.guest }),
    },
  ),
);

/** True when the main app should be reachable: signed in, chose guest mode, or cloud is not configured at all. */
export function canEnterApp(status: AuthStatus, guest: boolean): boolean {
  return status === 'signedIn' || guest || !isSupabaseConfigured;
}
