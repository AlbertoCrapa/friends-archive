// Renders every PNG icon and iOS splash screen from app/icon.svg. Run after
// changing the mark:
//   node scripts/render-icons.mjs
// Apple icons are full-bleed squares (iOS applies its own mask; transparent
// corners would show as black), so the plate's corner radius is dropped there.
// The same square doubles as Android's maskable icon: the rings reach 23.75
// from the centre, inside the 25.6 safe circle.
import { mkdirSync, readFileSync } from 'node:fs';
import sharp from 'sharp';
import { SPLASH_SCREENS } from '../lib/splash.mjs';

const svg = readFileSync('app/icon.svg', 'utf8');
const square = svg.replace(/ rx="[\d.]+"/g, '');
const render = (src, size) =>
  sharp(Buffer.from(src), { density: (72 * size) / 64 }).resize(size, size).png().toBuffer();

const out = [
  [svg, 192, 'public/icon-192.png'],
  [svg, 512, 'public/icon-512.png'],
  [square, 512, 'public/icon-maskable-512.png'],
  [square, 180, 'app/apple-icon.png'],
  [square, 180, 'public/apple-touch-icon.png'],
];

for (const [src, size, file] of out) {
  await sharp(await render(src, size)).toFile(file);
  console.log(file);
}

// iOS splash: a small icon with a soft shadow and the name under it, in the
// two tones of the header lockup, on the app's background colour. SF Pro is
// what iOS itself would set it in (it has to be installed where this runs).
// The icon is rendered on its own and laid on top: librsvg mangles its filter
// when the icon is nested inside the splash SVG.
const splash = (w, h, s, x, y) => {
  const font = Math.round(w * 0.048);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
  <defs><filter id="lift" x="-50%" y="-50%" width="200%" height="200%">
    <feGaussianBlur stdDeviation="${s * 0.08}"/>
  </filter></defs>
  <rect width="${w}" height="${h}" fill="#0b0b0f"/>
  <rect x="${x}" y="${y + s * 0.04}" width="${s}" height="${s}" rx="${s * 0.22}" fill="#000" opacity=".6" filter="url(#lift)"/>
  <text x="${w / 2}" y="${y + s + font * 2.1}" text-anchor="middle" xml:space="preserve" font-family="SF Pro Display" font-weight="600" font-size="${font}" letter-spacing="${-font * 0.01}"><tspan fill="#f5f5f5">Friends</tspan><tspan fill="#8e8e96"> Archive</tspan></text>
</svg>`;
};

mkdirSync('public/splash', { recursive: true });
for (const { width, height, file } of SPLASH_SCREENS) {
  const s = Math.round(width * 0.2);
  const left = Math.round((width - s) / 2);
  const top = Math.round(height * 0.46 - s / 2);
  await sharp(Buffer.from(splash(width, height, s, left, top)))
    .composite([{ input: await render(svg, s), left, top }])
    .png()
    .toFile(`public${file}`);
  console.log(`public${file}`);
}
