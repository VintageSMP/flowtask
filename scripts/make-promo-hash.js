#!/usr/bin/env node
// Prints a PROMO_CODES entry for a code, using Node's crypto (same algorithm as src/features/billing/promo.ts).
// Usage: node scripts/make-promo-hash.js "<code>"
const crypto = require('crypto');
const ROUNDS = 5000;
const code = (process.argv[2] || '').replace(/\s+/g, '');
if (!code) { console.error('Usage: node scripts/make-promo-hash.js "<code>"'); process.exit(1); }
const salt = crypto.randomBytes(8).toString('hex');
let d = crypto.createHash('sha256').update(`${salt}:${code}`).digest();
for (let i = 1; i < ROUNDS; i++) d = crypto.createHash('sha256').update(Buffer.concat([d, Buffer.from(salt)])).digest();
console.log(`  {\n    salt: '${salt}',\n    hash: '${d.toString('hex')}',\n    grant: 'lifetime',\n  },`);
