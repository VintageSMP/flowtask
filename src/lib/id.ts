import * as Crypto from 'expo-crypto';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fallbackUuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/**
 * RFC 4122 v4 id. Client-generated so records can be created offline and synced later.
 * The platform generator's result is validated: an id that is not a real UUID would
 * collide or be rejected by the database, so we never hand one out.
 */
export function newId(): string {
  try {
    const id: unknown = Crypto.randomUUID();
    if (typeof id === 'string' && UUID_RE.test(id)) return id;
  } catch {
    // fall through
  }
  return fallbackUuid();
}
