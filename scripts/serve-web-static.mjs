#!/usr/bin/env node
/**
 * 静态托管 expo export 的 web 产物，供 Playwright 的 webServer 使用。
 *
 * 只做三件事：按 MIME 返回文件、拒绝越界路径、未知路由回落到 index.html。
 * 不引入额外依赖，避免为了跑浏览器验证再装一个服务器。
 */
import {createReadStream, existsSync, statSync} from 'node:fs';
import {createServer} from 'node:http';
import {extname, join, normalize, resolve, sep} from 'node:path';

const root = resolve(process.argv[2] ?? 'dist');
const port = Number(process.argv[3] ?? 8099);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

function send(res, file) {
  res.writeHead(200, {
    'content-type': MIME[extname(file)] ?? 'application/octet-stream',
    'cache-control': 'no-store',
  });
  createReadStream(file).pipe(res);
}

createServer((req, res) => {
  const {pathname} = new URL(req.url ?? '/', 'http://localhost');
  const target = normalize(join(root, decodeURIComponent(pathname)));
  if (target !== root && !target.startsWith(root + sep)) {
    res.writeHead(403, {'content-type': 'text/plain; charset=utf-8'});
    res.end('forbidden');
    return;
  }
  if (existsSync(target) && statSync(target).isFile()) {
    send(res, target);
    return;
  }
  const index = join(root, 'index.html');
  if (existsSync(index)) {
    send(res, index);
    return;
  }
  res.writeHead(404, {'content-type': 'text/plain; charset=utf-8'});
  res.end('not found');
}).listen(port, '127.0.0.1', () => {
  process.stdout.write(`serving ${root} at http://127.0.0.1:${port}\n`);
});
