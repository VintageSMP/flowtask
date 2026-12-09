/**
 * Regenerates every icon / splash image from one vector mark.
 *   node scripts/generate-assets.js
 * Needs Playwright + Chromium (preinstalled in the build container). The generated PNGs are committed,
 * so normal development never needs to run this.
 */
const { chromium } = require('playwright');
const path = require('path');

const OUT = path.join(__dirname, '..', 'assets', 'images');

const defs = `
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#DDD6FE"/><stop offset="0.45" stop-color="#A78BFA"/><stop offset="1" stop-color="#6D28D9"/>
    </linearGradient>
    <linearGradient id="g2" x1="1" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#C4B5FD"/><stop offset="1" stop-color="#5B21B6"/>
    </linearGradient>
    <radialGradient id="bg" cx="0.3" cy="0.2" r="1.1">
      <stop offset="0" stop-color="#3B1A7A"/><stop offset="0.55" stop-color="#150A31"/><stop offset="1" stop-color="#05030B"/>
    </radialGradient>
    <filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="18"/></filter>
  </defs>`;

// The mark, drawn in a 1024 box and centred on (512,512).
const mark = (opts = {}) => {
  const fill = opts.mono ? '#FFFFFF' : 'url(#g)';
  const fill2 = opts.mono ? '#FFFFFF' : 'url(#g2)';
  const glow = opts.mono || opts.noGlow ? '' : `
    <g filter="url(#glow)" opacity="0.55">
      <path d="M318 528 L452 662 L714 372" stroke="#8B5CF6" stroke-width="92" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    </g>`;
  return `${glow}
    <path d="M318 528 L452 662 L714 372" stroke="${fill}" stroke-width="88" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    <path d="M812 512 A300 300 0 1 1 640 240" stroke="${fill2}" stroke-width="34" stroke-linecap="round" fill="none" opacity="${opts.mono ? 1 : 0.9}"/>
    <circle cx="640" cy="240" r="30" fill="${fill}"/>`;
};

const svg = (inner, bg = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${defs}${bg}${inner}</svg>`;

const scaled = (inner, s) => `<g transform="translate(512 512) scale(${s}) translate(-512 -512)">${inner}</g>`;

const jobs = [
  // Full-bleed store icon (no transparency; iOS rounds the corners itself).
  { file: 'icon.png', size: 1024, transparent: false, svg: svg(scaled(mark(), 1), '<rect width="1024" height="1024" fill="url(#bg)"/>') },
  // Android adaptive icon: the OS masks to a circle/squircle, so keep the mark inside the central 66%.
  { file: 'android-icon-foreground.png', size: 1024, transparent: true, svg: svg(scaled(mark(), 0.62)) },
  { file: 'android-icon-background.png', size: 1024, transparent: false, svg: svg('', '<rect width="1024" height="1024" fill="url(#bg)"/>') },
  { file: 'android-icon-monochrome.png', size: 1024, transparent: true, svg: svg(scaled(mark({ mono: true }), 0.62)) },
  // Splash: mark only, transparent (the splash plugin supplies the background colour).
  { file: 'splash-icon.png', size: 1024, transparent: true, svg: svg(scaled(mark(), 0.9)) },
  // Android status-bar icon: white silhouette on transparent.
  { file: 'notification-icon.png', size: 96, transparent: true, svg: svg(scaled(mark({ mono: true }), 1)) },
  { file: 'favicon.png', size: 48, transparent: false, svg: svg(scaled(mark({ noGlow: true }), 1), '<rect width="1024" height="1024" rx="220" fill="url(#bg)"/>') },
];

(async () => {
  const browser = await chromium.launch();
  for (const j of jobs) {
    const page = await browser.newPage({ viewport: { width: j.size, height: j.size }, deviceScaleFactor: 1 });
    const markup = j.svg.replace('width="1024" height="1024"', `width="${j.size}" height="${j.size}"`);
    await page.setContent(`<html><body style="margin:0;background:transparent">${markup}</body></html>`);
    await page.screenshot({ path: path.join(OUT, j.file), omitBackground: j.transparent, clip: { x: 0, y: 0, width: j.size, height: j.size } });
    await page.close();
    console.log('wrote', j.file, `${j.size}x${j.size}`);
  }
  await browser.close();
})();
