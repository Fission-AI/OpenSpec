#!/usr/bin/env node
// Serves a folder over HTTP on 127.0.0.1, so the binary tests can install from
// a local "release". Used instead of `python3 -m http.server`, which takes
// over a minute to answer its first request on the Intel macOS runner.
//
//   node scripts/binary/serve.mjs <folder> <port>

import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';

const [folder, port] = process.argv.slice(2);
if (!folder || !port) {
  console.error('usage: serve.mjs <folder> <port>');
  process.exit(2);
}
const root = path.resolve(folder);

createServer((request, response) => {
  let file, size;
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    file = path.join(root, pathname);
    if (file !== root && !file.startsWith(root + path.sep)) throw new Error('outside the folder');
    const stats = statSync(file);
    if (!stats.isFile()) throw new Error('not a file');
    size = stats.size;
  } catch {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': size });
  if (request.method === 'HEAD') response.end();
  else createReadStream(file).on('error', () => response.destroy()).pipe(response);
}).listen(Number(port), '127.0.0.1');
