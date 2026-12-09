import * as WebBrowser from 'expo-web-browser';
import { Linking } from 'react-native';

/** Only ever opens http(s) links, so a bad config value can never launch another app's scheme. */
export function isSafeUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export async function openLink(url: string): Promise<boolean> {
  if (!isSafeUrl(url)) return false;
  try {
    await WebBrowser.openBrowserAsync(url);
    return true;
  } catch {
    try {
      await Linking.openURL(url);
      return true;
    } catch {
      return false;
    }
  }
}
