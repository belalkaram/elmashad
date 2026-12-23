import fs from 'fs';
import path from 'path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function collectFontFiles(dir: string, prefix = './fonts'): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      results.push(...collectFontFiles(full, rel));
    } else if (/\.(ttf|woff2?|otf)$/i.test(entry.name)) {
      results.push(rel);
    }
  }
  return results;
}

function terreaPrecacheSwPlugin(): Plugin {
  return {
    name: 'terrea-precache-sw',
    apply: 'build',
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist');
      const swPath = path.join(distDir, 'sw.js');
      if (!fs.existsSync(swPath)) return;

      const assetsDir = path.join(distDir, 'assets');
      const assetFiles = fs.existsSync(assetsDir)
        ? fs
            .readdirSync(assetsDir)
            .filter(name => /\.(js|css|woff2)$/i.test(name))
            .map(name => `./assets/${name}`)
        : [];
      const fontFiles = collectFontFiles(path.join(distDir, 'fonts'));
      const precacheList = [
        './',
        './index.html',
        './manifest.json',
        './terrea-logo.jpg',
        './icons/icon-192.png',
        './icons/badge-96.png',
        ...assetFiles,
        ...fontFiles,
      ];

      let swContent = fs.readFileSync(swPath, 'utf8');
      swContent = swContent.replace(
        /const CACHE_NAME = ['"][^'"]+['"];/,
        `const CACHE_NAME = 'terrea-shell-${Date.now()}';`
      );
      swContent = swContent.replace(
        /const SHELL_URLS = \[[^\]]*\];/,
        `const SHELL_URLS = ${JSON.stringify(precacheList)};`
      );
      fs.writeFileSync(swPath, swContent, 'utf8');
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  return {
    base: './',
    server: {
      port: 5000,
      strictPort: true,
      host: '0.0.0.0',
      allowedHosts: true,
      proxy: {
        '/api': {
          target: `http://127.0.0.1:${env.SERVER_PORT || 3001}`,
          changeOrigin: true,
        },
      },
    },
    plugins: [react(), terreaPrecacheSwPlugin()],
    define: {
      'process.env.API_KEY': JSON.stringify(env.GEMINI_API_KEY),
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            // The QR menu loads React and nothing else, so React must not share a file with other code.
            if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react';
            const page = /[\\/]pages[\\/](CustomerOrder|QrMenu)[\\/]/.exec(id);
            if (page) return page[1];
          },
        },
      },
    },
  };
});
