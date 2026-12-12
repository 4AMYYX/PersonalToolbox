import { protocol } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveAppResourcePath } from './app-resource-path.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RENDERER_ROOT = path.resolve(__dirname, '..', 'renderer');
const RESOURCE_ROOTS = Object.freeze({
  renderer: RENDERER_ROOT,
  platforms: path.resolve(__dirname, '..', 'platforms'),
  shared: path.resolve(__dirname, '..', 'shared')
});

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

/**
 * 自定义 app:// 协议，替代 file://：
 * 让 ES Modules、fetch、clipboard 都处于安全上下文，同时保留严格 CSP。
 * 必须在 app ready 之前注册 scheme 特权。
 */
export function registerAppScheme() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'app',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
        codeCache: true
      }
    }
  ]);
}

export function handleAppProtocol() {
  protocol.handle('app', async (request) => {
    try {
      const url = new URL(request.url);
      if (url.host !== 'bundle') return new Response('Not Found', { status: 404 });

      let pathname = url.pathname;
      if (pathname === '/' || pathname === '') pathname = '/index.html';
      const filePath = resolveAppResourcePath(pathname, RESOURCE_ROOTS);
      if (!filePath) return new Response('Forbidden', { status: 403 });

      const data = await fs.promises.readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': MIME[ext] || 'application/octet-stream',
          'Cache-Control': 'no-store'
        }
      });
    } catch (error) {
      if (error && error.code !== 'ENOENT') console.error('[app://]', error.message);
      return new Response('Not Found', { status: 404 });
    }
  });
}
