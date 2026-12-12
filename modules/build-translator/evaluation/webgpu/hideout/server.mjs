// SPDX-License-Identifier: MPL-2.0
import { createServer } from 'node:http';
import { createReadStream, statSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function serve(dir, prefix, localModel) {
    const names = new Set(['index.html','app.js','translations.js','preflight.js','settings.js','sha256.js','wllama.js','wllama.wasm','compat.wasm','sw.js','licenses.txt']);
    if (localModel) names.add('model.gguf');
    return createServer((req,res) => {
        const name = req.url.startsWith(prefix) ? req.url.slice(prefix.length) || 'index.html' : null;
        if (!names.has(name) || !['GET','HEAD'].includes(req.method)) {
            res.writeHead(404);
            res.end();
            return;
        }
        const file = name==='model.gguf' ? localModel : join(dir, name);
        const stat = statSync(file, { throwIfNoEntry:false });
        if (!stat?.isFile()) {
            res.writeHead(404);
            res.end();
            return;
        }
        const size = stat.size;
        const mime = { wasm:'application/wasm', js:'application/javascript', html:'text/html', txt:'text/plain' };
        res.setHeader('Content-Type', mime[name.split('.').pop()] || 'application/octet-stream');
        res.setHeader('Content-Length',size);
        res.setHeader('Cross-Origin-Opener-Policy','same-origin');
        res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
        res.setHeader('Referrer-Policy','no-referrer');
        res.setHeader('Cache-Control','no-store, no-transform');
        res.setHeader('X-Content-Type-Options','nosniff');
        res.setHeader('X-Robots-Tag','noindex, nofollow');
        console.log(req.method, name, size);
        if (req.method==='HEAD') { res.end(); return; }
        const stream = createReadStream(file);
        stream.on('error', () => res.destroy());
        res.on('close', () => stream.destroy());
        stream.pipe(res);
    });
}

// Direct invocation serves the application only. No model or directory listing.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [site, addressFile, companion] = process.argv.slice(2);
    if (!site || !addressFile) throw Error('Supply a site directory and a new local address file');
    const prefix = '/' + randomBytes(16).toString('hex') + '/';
    // Two independent scopes on one temporary HTTPS origin. Both serve
    // only the application allowlist, never the optional loopback model.
    const primary = serve(site, companion ? prefix + 'a/' : prefix);
    const other = companion && serve(companion, prefix + 'b/');
    const server = !other ? primary : createServer((req, res) => {
        const target = req.url.startsWith(prefix + 'b/') ? other : primary;
        target.emit('request', req, res);
    });
    server.listen(0, '127.0.0.1', () => {
        const url = 'http://127.0.0.1:' + server.address().port + prefix;
        writeFileSync(addressFile, url, {flag:'wx'});
        console.log('Listening on loopback for up to 45 minutes. Stop with Ctrl+C.');
    });
    setTimeout(() => {
        server.close();
        server.closeAllConnections();
    }, 45 * 60 * 1000).unref();
}
