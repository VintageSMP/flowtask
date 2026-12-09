jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
import { isSafeUrl } from '@/lib/links';

describe('isSafeUrl', () => {
  it.each(['https://example.com/privacy', 'http://example.com'])('allows %s', (u) => expect(isSafeUrl(u)).toBe(true));
  it.each(['', 'javascript:alert(1)', 'tel:123', 'intent://x#Intent;end', 'file:///etc/passwd', 'not a url', 'sms:123'])('blocks %j', (u) => expect(isSafeUrl(u)).toBe(false));
});
