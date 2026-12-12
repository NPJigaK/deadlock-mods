// SPDX-License-Identifier: MPL-2.0
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { planMeaning, planPrompts, planStages } from './stages.mjs';
import { planRoles, resolveRoles } from './roles.mjs';
import { checkTrade, planTrade } from './trade.mjs';
import { planNames } from './names.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const read = name => JSON.parse(readFileSync(join(here, name), 'utf8'));
const [root, id, output, mode = 'plain', input = join(here, 'notes.json'), glossaryPath] = process.argv.slice(2);
const model = read('models.json')[id];
const trade = mode === 'trade' || mode === 'trade-bounds';
const names = mode === 'names' || mode === 'clauses';
const longRun = trade || names || ['prompts','meaning','roles'].includes(mode);
if (names && id !== 'hy-q8') throw Error('Names screen is specific to hy-q8');
if (!model?.files || !output || existsSync(output) || !(longRun || ['plain', 'context', 'advice', 'stages'].includes(mode))) {
    throw Error('Expected asset directory, model ID, new output file, mode, [notes.json], [terms.json]');
}
if (glossaryPath && !longRun) throw Error('Unexpected glossary argument');
const dest = relative(resolve(here, '../../../..'), resolve(output));
if (!isAbsolute(dest) && !dest.startsWith('..' + sep) && !dest.split(sep).includes('.local')) {
    throw Error('Use an ignored .local directory for output in this checkout');
}
if (!statSync(dirname(output)).isDirectory()) throw Error('Missing result directory');
const notes = JSON.parse(readFileSync(input, 'utf8'));
const custom = glossaryPath ? JSON.parse(readFileSync(glossaryPath, 'utf8')) : undefined;
if (mode === 'trade-bounds' && glossaryPath && !(Array.isArray(custom?.items) && Array.isArray(custom?.targets))) {
    throw Error('Expected items and targets arrays');
}
const plan = mode === 'trade-bounds' ? planTrade(notes, model, read('trial-terms.json'),
    custom?.items ?? [], custom?.targets ?? ['Quiet Bell', 'Amber Cord'])
    : mode === 'trade' ? planTrade(notes, model, read('trial-terms.json'), custom)
    : names ? planNames(notes, model, read('trial-terms.json'), custom, mode === 'clauses' ? read('trial-clauses.json') : null)
    : mode === 'roles' ? planRoles(notes, model, read('trial-terms.json'), glossaryPath ? custom : read('trial-roles.json'))
    : mode === 'meaning' ? planMeaning(notes, model, read('trial-terms.json'), custom)
    : mode === 'prompts' ? planPrompts(notes, model, glossaryPath ? custom : read('trial-terms.json'))
    : mode === 'stages' ? planStages(notes, model, read('trial-terms.json')) : null;
const requests = plan?.requests ?? notes;
if (!plan && (!Array.isArray(notes) || !notes.length || notes.some(x => typeof x !== 'string' || !x))) {
    throw Error('Expected a nonempty array of nonempty strings');
}
const gguf = model.format === 'gguf';
const files = new Map([['/translate.js', join(here, 'translate.js')]]);
const depend = (uri, file) => files.set(uri, join(here, 'node_modules', file));
if (gguf) {
    depend('/wllama.js', '@wllama/wllama/esm/index.min.js');
    depend('/wllama.wasm', '@wllama/wllama/esm/wasm/wllama.wasm');
} else {
    depend('/tf.js', '@huggingface/transformers/dist/transformers.min.js');
    for (const ext of ['wasm', 'mjs']) {
        const name = 'ort-wasm-simd-threaded.asyncify.' + ext;
        depend('/ort/' + name, 'onnxruntime-web/dist/' + name);
    }
}
for (const { path, bytes, sha256 } of model.files) {
    const file = gguf ? resolve(root, path) : resolve(root, id, path);
    if (statSync(file).size !== bytes) throw Error('Wrong size for ' + path);
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    if (hash.digest('hex') !== sha256) throw Error('Wrong SHA-256 for ' + path);
    files.set(gguf ? '/model.gguf' : '/models/' + id + '/' + path, file);
}
const runtime = [];
for (const [path, file] of files) {
    if (path.startsWith('/model')) continue;
    const bytes = readFileSync(file);
    runtime.push({ path, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
}
const types = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' };
const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    res.setHeader('Cache-Control', 'no-store');
    if (path === '/') {
        res.setHeader('Content-Type', 'text/html');
        return res.end('<!doctype html><meta charset=utf-8><link rel="icon" href="data:,"><title>Translation screen</title>');
    }
    if (path === '/worker.js') {
        res.setHeader('Content-Type', 'text/javascript');
        return res.end("self.onfetch = e => e.respondWith(caches.match(e.request).then(r => r || Response.error()));");
    }
    const file = files.get(path);
    if (!file) {
        res.writeHead(404);
        return res.end();
    }
    res.setHeader('Content-Length', statSync(file).size);
    res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
    if (req.method === 'HEAD') return res.end();
    const stream = createReadStream(file);
    res.on('close', () => stream.destroy());
    stream.pipe(res);
});

const parent = resolve(tmpdir());
const profile = mkdtempSync(join(parent, 'translation-screen-'));
const launch = () => chromium.launchPersistentContext(profile, {
    channel: 'chrome', headless: true, args: ['--enable-gpu'],
});
const data = {
    id, mode, revision: model.revision, runtime, logs: [],
    inputSha256: createHash('sha256').update(JSON.stringify(notes)).digest('hex'),
    expected: requests.length, inferenceComplete: false, ...(plan && { study:plan.study }),
};
let browser;
let deadline;
async function open() {
    browser = await launch();
    data.browser = browser.browser().version();
    const page = browser.pages()[0];
    page.on('console', msg => {
        const line = msg.text().slice(0, 400);
        if (/offload|gpu|failed|error|assigned to device|fallback/i.test(line) && data.logs.length < 80) {
            data.logs.push(line);
        }
    });
    return page;
}
try {
    deadline = setTimeout(() => browser?.close(), longRun ? 600000 : plan ? 360000 : 150000);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const setup = await open();
    await setup.goto(origin);
    const assets = ['/', ...[...files.keys()].filter(k => k !== '/model.gguf')];
    await setup.evaluate(async ({ assets, gguf }) => {
        await navigator.serviceWorker.register('/worker.js');
        await navigator.serviceWorker.ready;
        const cache = await caches.open('screen');
        for (const asset of assets) await cache.add(asset);
        if (gguf) {
            const { Wllama } = await import('/wllama.js');
            const w = new Wllama({ default: location.origin + '/wllama.wasm' });
            await w.modelManager.downloadModel(location.origin + '/model.gguf');
        }
    }, { assets, gguf });
    await browser.close();
    await new Promise(resolve => server.close(resolve));
    const page = await open();
    const response = await page.goto(origin);
    if (!response?.fromServiceWorker()) throw Error('Navigation did not use service worker');
    data.offlineBoot = true;
    const result = await page.evaluate(async opts => {
        const { measure } = await import('/translate.js');
        return measure(opts);
    }, { format: model.format, prompt: model.prompt, notes:requests, mode });
    Object.assign(data, result);
    if (mode === 'roles') data.readings = resolveRoles(plan,data.rows);
    if (trade) data.warnings = checkTrade(plan,data.rows);
    if (data.rows.length !== requests.length || data.rows.some(r => !r.result?.trim() || r.finish === 'length' ||
            (names && r.finish !== 'stop'))) {
        throw Error('Missing or truncated output');
    }
    data.inferenceComplete = true;
    console.log(id, mode, 'setup', data.setupMs, 'first', data.rows[0].elapsedMs);
} catch (error) {
    data.error = String(error.message).slice(0, 800);
    console.error(data.error);
    process.exitCode = 1;
} finally {
    clearTimeout(deadline);
    try {
        writeFileSync(output, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
    } finally {
        if (server.listening) server.close();
        await browser?.close();
        if (dirname(profile) === parent && basename(profile).startsWith('translation-screen-')) {
            rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
        }
    }
}
