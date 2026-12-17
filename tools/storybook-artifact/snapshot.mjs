#!/usr/bin/env node
// Turns a static Storybook build into ONE self-contained HTML file that can be
// published as a GitHub pull request artifact (type embedded_html).
//
// PR artifacts are single documents: no extra files, and we can't rely on
// JavaScript running in them. So instead of shipping Storybook itself, every
// story is rendered in a headless browser and frozen as static DOM + the CSS
// that was active on the page, with fonts and small images inlined as data
// URIs. Hover/focus states keep working because they are plain CSS. Stories
// that draw into a <canvas> (Babylon) get a screenshot instead.
//
// Usage: node tools/storybook-artifact/snapshot.mjs <storybook-dir> <out.html>
// Env:   SB_ARTIFACT_TITLE, SB_ARTIFACT_INFO (one line of Markdown-free text
//        shown in the header), SB_ARTIFACT_FILTER (regex on story id/title).
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';

const [
  ,
  ,
  sbDirArg = 'dist/storybook/mars-rover',
  outArg = 'dist/storybook-artifact/storybook.html',
] = process.argv;
const sbDir = resolve(sbDirArg);
const outFile = resolve(outArg);
const title = process.env.SB_ARTIFACT_TITLE || 'Storybook';
const info = process.env.SB_ARTIFACT_INFO || '';
const filter = process.env.SB_ARTIFACT_FILTER
  ? new RegExp(process.env.SB_ARTIFACT_FILTER, 'i')
  : null;

// Inline assets up to this size; bigger ones (e.g. textures) are dropped.
const MAX_INLINE_ASSET = 600 * 1024;

function loadPlaywright() {
  // CI installs Playwright into .playwright/ (see ci.yml), locally a global
  // install is fine too.
  for (const base of [
    join(process.cwd(), '.playwright', 'package.json'),
    import.meta.url,
  ]) {
    try {
      return createRequire(base)('playwright');
    } catch {
      /* try next */
    }
  }
  throw new Error(
    'playwright not found: npm install --prefix .playwright playwright',
  );
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
};

function serve(root) {
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      let file = normalize(join(root, path));
      if (!file.startsWith(root + sep) && file !== root)
        throw new Error('outside');
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
      const body = await readFile(file);
      res.writeHead(200, {
        'content-type':
          MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
      });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

const escapeHtml = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );

async function main() {
  const index = JSON.parse(await readFile(join(sbDir, 'index.json'), 'utf8'));
  const stories = Object.values(index.entries)
    .filter((e) => e.type === 'story')
    .filter((e) => !filter || filter.test(e.id) || filter.test(e.title));
  if (!stories.length) throw new Error('no stories found');

  const server = await serve(sbDir);
  const origin = `http://127.0.0.1:${server.address().port}`;
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });

  const cssRules = new Map(); // rule text -> order, de-duplicated across stories
  const results = [];
  for (const story of stories) {
    const url = `${origin}/iframe.html?id=${encodeURIComponent(story.id)}&viewMode=story`;
    const errors = [];
    const onError = (err) => errors.push(String(err.message ?? err));
    page.on('pageerror', onError);
    try {
      await page.goto(url, { waitUntil: 'load' });
      await page.waitForFunction(
        () =>
          document.body.classList.contains('sb-show-errordisplay') ||
          (document.querySelector('#storybook-root')?.childElementCount ?? 0) >
            0,
        null,
        { timeout: 20_000 },
      );
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);

      const snap = await page.evaluate(() => {
        const root = document.querySelector('#storybook-root');
        const failed = document.body.classList.contains('sb-show-errordisplay');
        const rules = [];
        const sheets = [
          ...document.styleSheets,
          ...(document.adoptedStyleSheets ?? []),
        ];
        for (const sheet of sheets) {
          let list;
          try {
            list = sheet.cssRules;
          } catch {
            // Cross-origin sheet (e.g. Google Fonts): fetched in Node later.
            if (sheet.href) rules.push(`/*remote:${sheet.href}*/`);
            continue;
          }
          const base = sheet.href ?? document.baseURI;
          for (const rule of list) {
            // Make url(...) absolute so we can inline the assets later.
            rules.push(
              rule.cssText.replace(/url\((['"]?)([^'")]+)\1\)/g, (m, q, u) =>
                u.startsWith('data:') ? m : `url("${new URL(u, base).href}")`,
              ),
            );
          }
        }
        const hasCanvas = !!root?.querySelector('canvas');
        const errorText = failed
          ? [
              document.querySelector('#error-message'),
              document.querySelector('#error-stack'),
            ]
              .map((n) => n?.textContent?.trim())
              .filter(Boolean)
              .join('\n')
          : '';
        // Freeze the DOM: drop scripts and inline handlers, neutralize app links,
        // absolute-ize src so it can be inlined.
        const clone = root
          ? root.cloneNode(true)
          : document.createElement('div');
        clone
          .querySelectorAll('script, noscript, iframe, canvas')
          .forEach((n) => n.remove());
        for (const el of clone.querySelectorAll('*')) {
          for (const attr of [...el.attributes]) {
            if (/^on/i.test(attr.name)) el.removeAttribute(attr.name);
            else if (attr.name === 'href' && el.localName === 'a')
              el.setAttribute('href', '#');
            else if (attr.name === 'src' && !attr.value.startsWith('data:'))
              el.setAttribute(
                attr.name,
                new URL(attr.value, document.baseURI).href,
              );
          }
        }
        return {
          failed,
          errorText,
          hasCanvas,
          html: clone.innerHTML,
          bodyClass: document.body.className.replace(/\bsb-[\w-]+/g, '').trim(),
          rules,
        };
      });

      for (const r of snap.rules)
        if (!cssRules.has(r)) cssRules.set(r, cssRules.size);
      let screenshot = null;
      if (snap.errorText) errors.push(snap.errorText);
      if (snap.hasCanvas && !snap.failed) {
        await page.waitForTimeout(1500); // let the render loop draw a few frames
        const shot = await page.screenshot({ type: 'jpeg', quality: 70 });
        screenshot = `data:image/jpeg;base64,${shot.toString('base64')}`;
      }
      results.push({
        story,
        ...snap,
        html: snap.failed ? '' : snap.html,
        screenshot,
        errors,
      });
      console.log(
        `${snap.failed ? '✗' : '✓'} ${story.title} / ${story.name}${screenshot ? ' (screenshot)' : ''}`,
      );
    } catch (err) {
      results.push({
        story,
        failed: true,
        html: '',
        rules: [],
        errors: [...errors, String(err.message ?? err)],
      });
      console.log(`✗ ${story.title} / ${story.name}: ${err.message ?? err}`);
    } finally {
      page.off('pageerror', onError);
    }
  }
  await browser.close();

  // Inline every asset referenced from CSS or markup that our server serves.
  let css = [...cssRules.keys()].join('\n');
  const cache = new Map();
  async function inline(absUrl) {
    if (cache.has(absUrl)) return cache.get(absUrl);
    let value = '';
    try {
      let buf, mime;
      if (absUrl.startsWith(origin)) {
        const file = normalize(
          join(sbDir, decodeURIComponent(new URL(absUrl).pathname)),
        );
        buf = await readFile(file);
        mime = MIME[extname(file).toLowerCase()];
      } else if (/^https:/.test(absUrl)) {
        const res = await fetch(absUrl);
        if (!res.ok) throw new Error(`${res.status}`);
        buf = Buffer.from(await res.arrayBuffer());
        mime = res.headers.get('content-type');
      }
      if (buf && buf.length <= MAX_INLINE_ASSET) {
        mime = (mime ?? 'application/octet-stream').split(';')[0];
        value = `data:${mime};base64,${buf.toString('base64')}`;
      } else if (buf) console.warn(`skipped ${absUrl} (${buf.length} bytes)`);
    } catch (err) {
      console.warn(`could not inline ${absUrl}: ${err.message ?? err}`);
    }
    cache.set(absUrl, value);
    return value;
  }
  css = await replaceAsync(css, /\/\*remote:(.+?)\*\//g, async (m, href) => {
    try {
      const res = await fetch(href);
      if (!res.ok) throw new Error(`${res.status}`);
      const text = await res.text();
      return text.replace(/url\((['"]?)([^'")]+)\1\)/g, (u, q, v) =>
        v.startsWith('data:') ? u : `url("${new URL(v, href).href}")`,
      );
    } catch (err) {
      console.warn(`could not fetch ${href}: ${err.message ?? err}`);
      return '';
    }
  });
  async function replaceAsync(text, re, fn) {
    const parts = [];
    let last = 0;
    for (const m of text.matchAll(re)) {
      parts.push(text.slice(last, m.index), await fn(...m));
      last = m.index + m[0].length;
    }
    parts.push(text.slice(last));
    return parts.join('');
  }
  css = await replaceAsync(css, /url\("([^"]+)"\)/g, async (m, u) => {
    const v = await inline(u);
    return v ? `url("${v}")` : 'none';
  });
  // The story canvas would otherwise inherit html/body rules meant for the
  // whole iframe; that's what we want (dark HUD background), so keep them.
  for (const r of results) {
    r.html = await replaceAsync(
      r.html ?? '',
      /(src)="(http:\/\/127\.0\.0\.1:\d+[^"]*)"/g,
      async (m, attr, u) => {
        const v = await inline(u.replaceAll('&amp;', '&'));
        return `${attr}="${v}"`;
      },
    );
  }

  const groups = new Map();
  for (const r of results) {
    if (!groups.has(r.story.title)) groups.set(r.story.title, []);
    groups.get(r.story.title).push(r);
  }
  const failed = results.filter((r) => r.failed).length;
  const nav = [...groups]
    .map(
      ([group, items]) =>
        `<li><span>${escapeHtml(group)}</span><ul>${items
          .map(
            (r) =>
              `<li><a href="#${escapeHtml(r.story.id)}">${escapeHtml(r.story.name)}${r.failed ? ' ⚠' : ''}</a></li>`,
          )
          .join('')}</ul></li>`,
    )
    .join('');
  const sections = [...groups]
    .map(
      ([group, items]) =>
        `<h2 class="sbx-group">${escapeHtml(group)}</h2>${items
          .map(
            (r) => `<section class="sbx-story" id="${escapeHtml(r.story.id)}">
  <header class="sbx-story-head"><h3>${escapeHtml(r.story.name)}</h3><code>${escapeHtml(r.story.id)}</code>${r.screenshot ? '<span class="sbx-tag">Screenshot (Canvas)</span>' : ''}${r.failed ? '<span class="sbx-tag sbx-bad">Fehler</span>' : ''}</header>
  ${r.errors?.length ? `<pre class="sbx-errors">${escapeHtml(r.errors.join('\n'))}</pre>` : ''}
  <div class="sbx-canvas ${escapeHtml(r.bodyClass ?? '')}">${r.screenshot ? `<img class="sbx-shot" alt="${escapeHtml(r.story.name)}" src="${r.screenshot}">` : r.html}</div>
</section>`,
          )
          .join('\n')}`,
    )
    .join('\n');

  const doc = `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
${css}
</style>
<style>
/* Artifact chrome, prefixed sbx- so it can't clash with story styles. */
.sbx-shell{display:grid;grid-template-columns:220px 1fr;min-height:100vh;font:14px/1.45 system-ui,sans-serif}
.sbx-nav{position:sticky;top:0;align-self:start;max-height:100vh;overflow:auto;padding:16px;background:#0b1116;border-right:1px solid #1d2a33;color:#9fb3c2}
.sbx-nav h1{font-size:15px;margin:0 0 4px;color:#e8f1f7}
.sbx-nav p{margin:0 0 12px;font-size:12px;opacity:.8}
.sbx-nav ul{list-style:none;margin:0;padding:0}
.sbx-nav>ul>li{margin:10px 0}
.sbx-nav>ul>li>span{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#6f8797}
.sbx-nav a{display:block;padding:2px 6px;color:#cfe3ef;text-decoration:none;border-radius:3px}
.sbx-nav a:hover{background:#15212a}
.sbx-main{padding:16px 24px 80px;min-width:0}
.sbx-group{font:600 12px/1 system-ui,sans-serif;text-transform:uppercase;letter-spacing:.08em;color:#6f8797;margin:32px 0 8px}
.sbx-story{margin:0 0 20px;border:1px solid #1d2a33;border-radius:6px;overflow:hidden;scroll-margin-top:12px}
.sbx-story-head{display:flex;gap:10px;align-items:baseline;padding:8px 12px;background:#0b1116;border-bottom:1px solid #1d2a33;color:#cfe3ef}
.sbx-story-head h3{font:600 14px/1.2 system-ui,sans-serif;margin:0}
.sbx-story-head code{font-size:11px;color:#6f8797}
.sbx-tag{font-size:11px;padding:1px 6px;border-radius:9px;background:#15212a;color:#9fb3c2}
.sbx-bad{background:#4a1414;color:#ffb4b4}
.sbx-errors{margin:0;padding:8px 12px;background:#2a0e0e;color:#ffb4b4;font-size:12px;white-space:pre-wrap}
.sbx-canvas{padding:16px;overflow:auto;background:#07090c}
.sbx-shot{display:block;max-width:100%;height:auto}
@media (max-width:800px){.sbx-shell{grid-template-columns:1fr}.sbx-nav{position:static;max-height:none}}
</style>
</head>
<body>
<div class="sbx-shell">
<nav class="sbx-nav">
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(info)}</p>
<p>${results.length} Stories${failed ? `, ${failed} mit Fehler` : ''}. Statischer Snapshot: Hover und Fokus sind echtes CSS, Interaktionen per JavaScript fehlen.</p>
<ul>${nav}</ul>
</nav>
<main class="sbx-main">
${sections}
</main>
</div>
</body>
</html>
`;
  await mkdir(dirname(outFile), { recursive: true });
  await writeFile(outFile, doc);
  server.close();
  console.log(
    `Wrote ${outFile} (${(Buffer.byteLength(doc) / 1024).toFixed(0)} KiB, ${results.length} stories, ${failed} failed)`,
  );
  if (failed === results.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
