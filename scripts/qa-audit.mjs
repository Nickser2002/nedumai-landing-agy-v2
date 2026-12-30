import http from 'node:http';
import zlib from 'node:zlib';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import lighthouse from 'lighthouse';
import desktopConfig from 'lighthouse/core/config/desktop-config.js';

const DIST_DIR = path.resolve('dist');
const SHOTS_DIR = '/Users/nikitacvetkov/.gemini/antigravity/brain/cbab1713-ee74-413d-bb77-26330addb939/qa-shots';
const BASE_PREFIX = '/nedumai-landing-agy-v2';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.json': 'application/json'
};

const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.svg', '.json']);

function startServer(port = 4188) {
  const server = http.createServer(async (req, res) => {
    try {
      let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      if (urlPath === BASE_PREFIX) {
        res.writeHead(301, { Location: `${BASE_PREFIX}/` });
        res.end();
        return;
      }
      if (urlPath.startsWith(BASE_PREFIX)) {
        urlPath = urlPath.slice(BASE_PREFIX.length) || '/';
      }
      if (urlPath === '/') urlPath = '/index.html';

      const filePath = path.join(DIST_DIR, urlPath);
      if (!filePath.startsWith(DIST_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      const raw = await fsp.readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      const acceptEncoding = req.headers['accept-encoding'] || '';
      const headers = {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable'
      };

      if (COMPRESSIBLE.has(ext) && acceptEncoding.includes('gzip')) {
        headers['Content-Encoding'] = 'gzip';
        res.writeHead(200, headers);
        res.end(zlib.gzipSync(raw));
      } else {
        res.writeHead(200, headers);
        res.end(raw);
      }
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

function findChromePath() {
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium'
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

async function runPlaywrightAudit(url, executablePath) {
  await fsp.mkdir(SHOTS_DIR, { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {})
  });

  const report = {
    middleDotPresent: null,
    brokenRequests: [],
    viewports: {},
    interactions: {}
  };

  try {
    const viewports = [
      { name: '1440', width: 1440, height: 900 },
      { name: '768', width: 768, height: 1024 },
      { name: '390', width: 390, height: 844 }
    ];

    for (const vp of viewports) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: 2
      });
      const page = await context.newPage();

      page.on('response', (res) => {
        if (res.status() >= 400) {
          report.brokenRequests.push({ viewport: vp.name, url: res.url(), status: res.status() });
        }
      });

      await page.goto(url, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);

      if (report.middleDotPresent === null) {
        report.middleDotPresent = await page.evaluate(() =>
          document.documentElement.innerHTML.includes('\u00B7')
        );
      }

      const overflowBefore = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth
      }));

      // Мгновенно проходим всю высоту страницы для активации всех IntersectionObserver [data-reveal]
      await page.evaluate(async () => {
        const maxScroll = document.documentElement.scrollHeight;
        for (let y = 0; y <= maxScroll + 400; y += 300) {
          window.scrollTo({ top: y, behavior: 'instant' });
          await new Promise((r) => setTimeout(r, 40));
        }
        window.scrollTo({ top: 0, behavior: 'instant' });
      });

      await page.waitForTimeout(950);

      const domAudit = await page.evaluate(() => {
        const scrollWidth = document.documentElement.scrollWidth;
        const innerWidth = window.innerWidth;

        const fontSizesMap = new Map();
        const borderViolations = [];
        const spacingViolations = [];
        const allowedScale = new Set([0, 8, 16, 24, 32, 48, 64, 96, 120, 128]);
        const allowedCompact = new Set([0, 4, 8, 12, 16, 24, 32]);

        const allEls = Array.from(document.querySelectorAll('body *'));
        for (const el of allEls) {
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) {
            continue;
          }
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;

          const inMockup = Boolean(el.closest('[data-app-mockup]'));

          const borders = [
            parseFloat(style.borderTopWidth) || 0,
            parseFloat(style.borderRightWidth) || 0,
            parseFloat(style.borderBottomWidth) || 0,
            parseFloat(style.borderLeftWidth) || 0
          ];
          if (borders.some((b) => b > 0)) {
            borderViolations.push({
              tag: el.tagName.toLowerCase(),
              className: el.className,
              borders
            });
          }

          if (inMockup) continue;

          const hasDirectText = Array.from(el.childNodes).some(
            (n) => n.nodeType === Node.TEXT_NODE && n.nodeValue.trim().length > 0
          );
          if (hasDirectText) {
            const fs = style.fontSize;
            if (!fontSizesMap.has(fs)) {
              fontSizesMap.set(fs, []);
            }
            const sample = el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).split(' ')[0] : '');
            if (fontSizesMap.get(fs).length < 4) {
              fontSizesMap.get(fs).push(sample);
            }
          }

          const checkTargets = el.matches(
            'section, footer, .container, .grid-12, .state-card, .practice-step-card, .route-stage-card, .author-card, .dialogue-msg, .review-card, .faq-trigger, .faq-answer, .btn, .header-cta, .hero-mascot-bar, .states-cards-col, .practice-flow, .practice-steps-list, .route-grid, .faq-list-col'
          );
          if (checkTargets) {
            const isCompactBtn = el.matches('.header-cta');
            const setToUse = isCompactBtn ? allowedCompact : allowedScale;
            const pads = [
              ['paddingTop', Math.round(parseFloat(style.paddingTop) || 0)],
              ['paddingRight', Math.round(parseFloat(style.paddingRight) || 0)],
              ['paddingBottom', Math.round(parseFloat(style.paddingBottom) || 0)],
              ['paddingLeft', Math.round(parseFloat(style.paddingLeft) || 0)]
            ];
            for (const [prop, val] of pads) {
              if (el.matches('.hero-section') && prop === 'paddingTop') continue;
              if (!setToUse.has(val)) {
                spacingViolations.push({ el: el.className || el.tagName, prop, val });
              }
            }

            for (const gapProp of ['rowGap', 'columnGap']) {
              const raw = style[gapProp];
              if (raw && raw !== 'normal') {
                const val = Math.round(parseFloat(raw) || 0);
                if (!setToUse.has(val)) {
                  spacingViolations.push({ el: el.className || el.tagName, prop: gapProp, val });
                }
              }
            }
          }
        }

        const fontSizes = {};
        for (const [k, v] of fontSizesMap.entries()) fontSizes[k] = v;

        return {
          scrollWidth,
          innerWidth,
          noHorizontalScroll: scrollWidth <= innerWidth,
          uniqueFontSizeCount: fontSizesMap.size,
          fontSizes,
          borderViolations,
          spacingViolations
        };
      });

      report.viewports[vp.name] = {
        overflowBefore,
        ...domAudit
      };

      // 1. Полный обзорный лист fullPage
      await page.screenshot({
        path: path.join(SHOTS_DIR, `full-${vp.name}.png`),
        fullPage: true
      });

      if (vp.name === '1440' || vp.name === '390') {
        // 2. Проверка и скриншот фиксированной стеклянной шапки поверх светлой секции
        await page.evaluate(() => {
          const states = document.querySelector('.states-section');
          window.scrollTo({ top: states.offsetTop + 48, behavior: 'instant' });
        });
        await page.waitForTimeout(400);
        report.viewports[vp.name].headerThemeOverLight = await page
          .locator('.site-header')
          .getAttribute('data-header-theme');
        await page.screenshot({
          path: path.join(SHOTS_DIR, `${vp.name}-header-over-light.png`),
          fullPage: false
        });

        // 3. Чистые скриншоты каждой секции (фиксируем шапку только на первом экране, чтобы она не перекрывала середину кадров секций 02..08)
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
        await page.waitForTimeout(200);
        await page.locator('.hero-section').screenshot({
          path: path.join(SHOTS_DIR, `${vp.name}-01-hero.png`)
        });

        await page.evaluate(() => {
          document.querySelector('.site-header').style.position = 'absolute';
        });

        const sections = [
          ['02-states', '.states-section'],
          ['03-practice', '.practice-section'],
          ['04-author', '.author-section'],
          ['05-reviews', '.reviews-section'],
          ['06-faq', '.faq-section'],
          ['07-final-cta', '.final-cta-section'],
          ['08-footer', '.site-footer']
        ];

        for (const [label, selector] of sections) {
          await page.locator(selector).screenshot({
            path: path.join(SHOTS_DIR, `${vp.name}-${label}.png`)
          });
        }

        await page.evaluate(() => {
          document.querySelector('.site-header').style.position = '';
        });
      }

      await context.close();
    }

    // Проверка интерактивности
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'networkidle' });

    const maxHrefs = await page.evaluate(() =>
      Array.from(document.querySelectorAll('a'))
        .filter((a) => a.textContent.includes('MAX') || a.textContent.includes('Попробовать бесплатно'))
        .map((a) => ({ text: a.textContent.trim(), href: a.getAttribute('href'), target: a.getAttribute('target') }))
    );

    await page.evaluate(() => {
      const el = document.querySelector('#practice');
      window.scrollTo({ top: el.offsetTop, behavior: 'instant' });
    });
    await page.waitForTimeout(250);
    const stepsCheck = [];
    for (const step of ['2', '3', '4', '1']) {
      await page.click(`[data-step-trigger="${step}"]`);
      await page.waitForTimeout(250);
      const visible = await page.locator(`[data-step-panel="${step}"]`).isVisible();
      stepsCheck.push({ step, visible });
      if (step !== '1') {
        await page.locator('.practice-stage-col').screenshot({
          path: path.join(SHOTS_DIR, `1440-mockup-step-${step}.png`)
        });
      }
    }

    // Точная проверка отсутствия прыжка скролла при клике на Telegram-заглушку
    const tgBtn = page.locator('#practice a[data-toast="telegram"]');
    await tgBtn.scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    const scrollBeforeTg = await page.evaluate(() => window.scrollY);
    await tgBtn.click();
    await page.waitForTimeout(200);
    const scrollAfterTg = await page.evaluate(() => window.scrollY);
    const tgToastText = await page.locator('#toast-notice').textContent();

    // Проверка ссылки подвала — toast
    const legalBtn = page.locator('footer a[data-toast="legal"]').first();
    await legalBtn.scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    const scrollBeforeLegal = await page.evaluate(() => window.scrollY);
    await legalBtn.click();
    await page.waitForTimeout(200);
    const scrollAfterLegal = await page.evaluate(() => window.scrollY);
    const legalToastText = await page.locator('#toast-notice').textContent();

    // Якорное меню
    await page.click('.header-nav a[href="#faq"]');
    await page.waitForTimeout(700);
    const faqScrolledY = await page.evaluate(() => window.scrollY);

    // Аккордеон FAQ с клавиатуры
    const faq2Before = await page.locator('#faq-btn-2').getAttribute('aria-expanded');
    await page.locator('#faq-btn-2').focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    const faq2After = await page.locator('#faq-btn-2').getAttribute('aria-expanded');

    // Мобильное меню на 390px
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => {
      document.getElementById('toast-notice').classList.remove('is-visible');
      document.getElementById('toast-notice').hidden = true;
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
    await page.waitForTimeout(200);
    await page.locator('.menu-toggle').click();
    await page.waitForTimeout(300);
    const mobileMenuOpen = await page.locator('.menu-toggle').getAttribute('aria-expanded');
    await page.screenshot({
      path: path.join(SHOTS_DIR, '390-mobile-menu-open.png'),
      fullPage: false
    });

    report.interactions = {
      maxHrefs,
      stepsCheck,
      telegramToast: {
        scrollBeforeTg,
        scrollAfterTg,
        noScrollJump: Math.abs(scrollAfterTg - scrollBeforeTg) <= 2,
        text: tgToastText
      },
      legalToast: {
        scrollBeforeLegal,
        scrollAfterLegal,
        noScrollJump: Math.abs(scrollAfterLegal - scrollBeforeLegal) <= 2,
        text: legalToastText
      },
      anchorScrollToFaqY: faqScrolledY,
      faqKeyboardToggle: { before: faq2Before, after: faq2After },
      mobileMenuOpen
    };

    await context.close();
  } finally {
    await browser.close();
  }

  return report;
}

async function runLighthouseAudit(url, executablePath) {
  const { spawn } = await import('node:child_process');
  const chromeBin = executablePath || chromium.executablePath();
  const debugPort = 9334;
  const userDataDir = path.resolve('.lh-chrome-profile');
  await fsp.mkdir(userDataDir, { recursive: true });

  const chromeProc = spawn(
    chromeBin,
    [
      `--remote-debugging-port=${debugPort}`,
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      `--user-data-dir=${userDataDir}`
    ],
    { stdio: 'ignore' }
  );

  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
      if (res.ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }

  const results = {};
  try {
    for (const preset of ['mobile', 'desktop']) {
      const flags = {
        port: debugPort,
        output: 'json',
        logLevel: 'error',
        onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo']
      };
      const config = preset === 'desktop' ? desktopConfig : undefined;

      const runnerResult = await lighthouse(url, flags, config);
      const cats = runnerResult.lhr.categories;
      const contrastAudit = runnerResult.lhr.audits['color-contrast'];
      const contrastItems =
        contrastAudit && contrastAudit.score !== 1
          ? (contrastAudit.details?.items || []).map((it) => it.node?.snippet || it.node?.selector)
          : [];

      results[preset] = {
        performance: Math.round(cats.performance.score * 100),
        accessibility: Math.round(cats.accessibility.score * 100),
        bestPractices: Math.round(cats['best-practices'].score * 100),
        seo: Math.round(cats.seo.score * 100),
        contrastItems
      };
    }
  } finally {
    chromeProc.kill('SIGTERM');
    await fsp.rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  }

  return results;
}

const server = await startServer(4188);
const targetUrl = `http://127.0.0.1:4188${BASE_PREFIX}/`;
const chromePath = findChromePath();

try {
  const pwReport = await runPlaywrightAudit(targetUrl, chromePath);
  const lhReport = await runLighthouseAudit(targetUrl, chromePath);

  const fullReport = { playwright: pwReport, lighthouse: lhReport };
  await fsp.writeFile(
    path.join(SHOTS_DIR, 'qa-report.json'),
    JSON.stringify(fullReport, null, 2),
    'utf-8'
  );
  console.log(JSON.stringify(fullReport, null, 2));
} finally {
  server.close();
}
