import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

// /models/ is built from src/shot, which has every function of the published page since 2026-12-30.
// WT_MODELS_PUBLISHED=1 serves the page as published on the server instead, to compare the two: the pages lie in
// pages/models/live/<language>/, their scripts and styles in Data/assets/. See docs/PENETRATION-ROLLBACK.md.
export const LIVE_MODEL_LANGUAGES = ['', 'de', 'en', 'es', 'fr', 'ja', 'ko', 'pl', 'pt', 'ru', 'zh-tw'];
const stored = (language: string) => resolve('pages/models/live', language, 'index.html');
const address = /^\/(?:(de|en|es|fr|ja|ko|pl|pt|ru|zh-tw)\/)?models\/(?:index\.html)?$/;

export function liveModelsPage(): Plugin[] {
  if (process.env.WT_MODELS_PUBLISHED !== '1') return [];
  let outDir = '';
  return [
    {
      name: 'live-models-dev',
      apply: 'serve',
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          const match = address.exec(new URL(request.url ?? '/', 'http://localhost').pathname);
          if (!match) return next();
          readFile(stored(match[1] ?? '')).then(html => {
            response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            response.end(html);
          }, next);
        });
      },
    },
    {
      name: 'live-models-build',
      apply: 'build',
      configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
      async closeBundle() {
        // Other builds with this configuration (the paint preview) have no models page.
        if (!existsSync(resolve(outDir, 'models/index.html'))) return;
        for (const language of LIVE_MODEL_LANGUAGES) {
          const folder = resolve(outDir, language, 'models');
          await mkdir(folder, { recursive: true });
          await copyFile(stored(language), resolve(folder, 'index.html'));
        }
      },
    },
  ];
}

/** Model files that are not in Data/ come from the site: the repository holds only a part of them. */
export function localShotFile(url = '/') {
  const path = decodeURIComponent(new URL(url, 'http://localhost').pathname);
  return !path.includes('..') && existsSync(resolve('Data', `.${path}`)) ? url : undefined;
}
