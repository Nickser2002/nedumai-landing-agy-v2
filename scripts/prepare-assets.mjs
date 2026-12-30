import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const MEDIA_SRC = '/Users/nikitacvetkov/Desktop/Проекты/Недумай/landing-v2-media';
const FONTS_OUT = path.join(ROOT, 'src/fonts');
const MEDIA_OUT = path.join(ROOT, 'public/media');

async function copyFonts() {
  await fs.mkdir(FONTS_OUT, { recursive: true });
  const fontFiles = [
    ['@fontsource/onest/files/onest-cyrillic-400-normal.woff2', 'onest-cyrillic-400.woff2'],
    ['@fontsource/onest/files/onest-latin-400-normal.woff2', 'onest-latin-400.woff2'],
    ['@fontsource/onest/files/onest-cyrillic-500-normal.woff2', 'onest-cyrillic-500.woff2'],
    ['@fontsource/onest/files/onest-latin-500-normal.woff2', 'onest-latin-500.woff2'],
    ['@fontsource/onest/files/onest-cyrillic-600-normal.woff2', 'onest-cyrillic-600.woff2'],
    ['@fontsource/onest/files/onest-latin-600-normal.woff2', 'onest-latin-600.woff2'],
    ['@fontsource/golos-text/files/golos-text-cyrillic-400-normal.woff2', 'golos-text-cyrillic-400.woff2'],
    ['@fontsource/golos-text/files/golos-text-latin-400-normal.woff2', 'golos-text-latin-400.woff2'],
    ['@fontsource/golos-text/files/golos-text-cyrillic-500-normal.woff2', 'golos-text-cyrillic-500.woff2'],
    ['@fontsource/golos-text/files/golos-text-latin-500-normal.woff2', 'golos-text-latin-500.woff2']
  ];

  for (const [relSrc, destName] of fontFiles) {
    const srcPath = path.join(ROOT, 'node_modules', relSrc);
    const destPath = path.join(FONTS_OUT, destName);
    await fs.copyFile(srcPath, destPath);
  }
  console.log('✓ Локальные шрифты .woff2 скопированы в public/fonts');
}

async function prepareMedia() {
  await fs.mkdir(MEDIA_OUT, { recursive: true });

  // 1. Портрет Алексея Зорина (@2x+ 256x256 для 112x112 блока автора + 96x96 для 32x32 мини-аватара ответа)
  const zorinSrc = path.join(MEDIA_SRC, 'alexey-zorin.webp');
  await sharp(zorinSrc)
    .resize(256, 256, { fit: 'cover' })
    .webp({ quality: 88 })
    .toFile(path.join(MEDIA_OUT, 'alexey-zorin.webp'));

  await sharp(zorinSrc)
    .resize(96, 96, { fit: 'cover' })
    .webp({ quality: 88 })
    .toFile(path.join(MEDIA_OUT, 'alexey-zorin-avatar.webp'));

  // 2. Превью таймлапса: PNG -> WebP с сохранением прозрачности углов и @2x (72x128 для 36x64)
  const timelapseSrc = path.join(MEDIA_SRC, 'timelapse-preview.png');
  await sharp(timelapseSrc)
    .webp({ quality: 94, alphaQuality: 100 })
    .toFile(path.join(MEDIA_OUT, 'timelapse-preview.webp'));

  // 3. Персонаж mascot-monk-cat.webp: адаптируем контурные карандашные штрихи в тёплый лунный свет #F4F1EA
  // с чистым альфа-каналом (чтобы на фоне #141A2E не было белого квадрата, а штрихи читались мягко и чётко)
  const mascotSrc = path.join(MEDIA_SRC, 'mascot-monk-cat.webp');
  const { data, info } = await sharp(mascotSrc)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const outBuf = Buffer.alloc(data.length);
  // Лунно-рассветный оттенок штриха (#F4F1EA -> 244, 241, 234)
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];

    // В исходнике контур тёмно-серый на прозрачном или светлом фоне:
    // вычисляем плотность карандашного штриха и сглаживаем альфу
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const darkness = 1 - lum;
    const srcAlpha = a / 255;
    // Если фон прозрачный — берём srcAlpha * darkness; если полупрозрачный серый штрих — усиливаем мягко
    const strokeAlpha = Math.min(1, Math.max(0, srcAlpha * Math.pow(darkness, 0.72) * 1.45));

    outBuf[i] = 244;
    outBuf[i + 1] = 241;
    outBuf[i + 2] = 234;
    outBuf[i + 3] = Math.round(strokeAlpha * 255);
  }

  await sharp(outBuf, {
    raw: { width: info.width, height: info.height, channels: 4 }
  })
    .resize(160, 160, { fit: 'contain' })
    .webp({ quality: 92, alphaQuality: 100 })
    .toFile(path.join(MEDIA_OUT, 'mascot-monk-cat.webp'));

  // 4. Open Graph обложка 1200x630 в палитре предрассветной тишины (строго текст п. 2.2)
  const ogSvg = `
  <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#141A2E"/>
        <stop offset="100%" stop-color="#0D1120"/>
      </linearGradient>
      <radialGradient id="dawn" cx="78%" cy="72%" r="55%">
        <stop offset="0%" stop-color="#E8B27D" stop-opacity="0.28"/>
        <stop offset="45%" stop-color="#E7C3C0" stop-opacity="0.14"/>
        <stop offset="100%" stop-color="#9FB4D8" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="1200" height="630" fill="url(#sky)"/>
    <rect width="1200" height="630" fill="url(#dawn)"/>
    <text x="96" y="120" fill="#A9AEC2" font-family="sans-serif" font-size="24" font-weight="500">Недумай — В MAX и Telegram</text>
    <text x="96" y="280" fill="#F4F1EA" font-family="sans-serif" font-size="64" font-weight="600">Твоя голова не должна</text>
    <text x="96" y="358" fill="#F4F1EA" font-family="sans-serif" font-size="64" font-weight="600">работать 24/7</text>
    <text x="96" y="458" fill="#A9AEC2" font-family="sans-serif" font-size="28" font-weight="400">Челлендж «Недумай» помогает сделать практику внутренней тишины</text>
    <text x="96" y="500" fill="#A9AEC2" font-family="sans-serif" font-size="28" font-weight="400">ежедневной привычкой.</text>
    <circle cx="1010" cy="315" r="118" fill="none" stroke="#9FB4D8" stroke-opacity="0.22" stroke-width="10"/>
    <path d="M1010 197 A118 118 0 0 1 1128 315" fill="none" stroke="#E8B27D" stroke-width="12" stroke-linecap="round"/>
  </svg>`;

  await sharp(Buffer.from(ogSvg))
    .webp({ quality: 90 })
    .toFile(path.join(MEDIA_OUT, 'og-cover.webp'));

  console.log('✓ Все растровые медиа подготовлены в WebP (@2x) в public/media');
}

await copyFonts();
await prepareMedia();
