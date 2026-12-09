const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmail(email: string): string | null {
  const v = email.trim();
  if (!v) return 'Enter your email address.';
  if (!EMAIL_RE.test(v)) return 'That does not look like a valid email address.';
  return null;
}

export const MIN_PASSWORD = 8;

export function validatePassword(password: string, mode: 'signIn' | 'signUp'): string | null {
  if (!password) return 'Enter your password.';
  // Do not lecture people signing in with an older, shorter password: the server decides.
  if (mode === 'signUp') {
    if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
    if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) return 'Include at least one letter and one number.';
  }
  return null;
}
