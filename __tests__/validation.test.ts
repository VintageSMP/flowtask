import { validateEmail, validatePassword } from '@/features/auth/validation';

describe('validateEmail', () => {
  it.each(['a@b.co', 'first.last+tag@sub.example.com', ' padded@example.com '])('accepts %s', (v) => {
    expect(validateEmail(v)).toBeNull();
  });
  it.each(['', '   ', 'plain', 'a@b', '@example.com', 'a b@example.com', 'a@@b.com'])('rejects %j', (v) => {
    expect(validateEmail(v)).not.toBeNull();
  });
});

describe('validatePassword', () => {
  it('enforces strength only when signing up', () => {
    expect(validatePassword('short1', 'signUp')).toMatch(/at least 8/);
    expect(validatePassword('allletters', 'signUp')).toMatch(/letter and one number/);
    expect(validatePassword('12345678', 'signUp')).toMatch(/letter and one number/);
    expect(validatePassword('longenough1', 'signUp')).toBeNull();
    expect(validatePassword('old', 'signIn')).toBeNull();
  });
  it('requires something for both modes', () => {
    expect(validatePassword('', 'signIn')).not.toBeNull();
    expect(validatePassword('', 'signUp')).not.toBeNull();
  });
});
