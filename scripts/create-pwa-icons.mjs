import sharp from 'sharp';

const sizes = [192, 512];
for (const size of sizes) {
  await sharp('public/brand-mark.svg')
    .resize(size, size)
    .png()
    .toFile(`public/pwa-${size}.png`);
}

const maskableMark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect width="100" height="100" fill="#172554"/>
  <g fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="M47 35c-11-7-21-7-29-2v38c9-4 19-3 29 4 10-7 20-8 29-4V33c-8-5-18-5-29 2Z" stroke="#fff" stroke-width="4"/>
    <path d="M47 36v39M26 43c6-2 12-1 17 2m21-2c-5-2-11-1-17 2" stroke="#93c5fd" stroke-width="3"/>
  </g>
</svg>`;

await sharp(Buffer.from(maskableMark))
  .resize(512, 512)
  .png()
  .toFile('public/pwa-maskable-512.png');
