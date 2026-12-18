// SPDX-License-Identifier: MPL-2.0
// A local inference-only timing screen for the shipping browser engine.
import assert from 'node:assert/strict';
import {execFile,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream,existsSync,mkdtempSync,readFileSync,statSync,writeFileSync,rmSync} from 'node:fs';
import {createServer} from 'node:http';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {promisify} from 'node:util';
import {targets} from '../../distribution/runtime/targets.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const runtime = resolve(here,'../../distribution/runtime');
const [modelPath, browserPackages, outputPath] = process.argv.slice(2);
assert.ok(modelPath && browserPackages && outputPath, 'Usage: node priority-latency.mjs <GGUF path> <webgpu node_modules> <new result JSON file>');
assert.ok(!existsSync(outputPath),'Use a new result file in an ignored directory');
const manifest = JSON.parse(readFileSync(join(here,'models.json')))['hy-q8'];
const spec = manifest.files[0];
const model = resolve(modelPath);
assert.equal(statSync(model).size, spec.bytes);
const hash = createHash('sha256');
for await (const chunk of createReadStream(model)) hash.update(chunk);
assert.equal(hash.digest('hex'), spec.sha256);

const codes = ['ja','ru','zh','pt','es','th','ko'];
const examples = [
    'Buy a defensive item before the next fight.',
    'If the lane is going well, save for the third item.',
];
const {chromium} = await import(pathToFileURL(join(resolve(browserPackages),'playwright-core/index.mjs')));
const execute = promisify(execFile);
async function checkIdle() {
    if (process.platform !== 'win32') return;
    const {stdout} = await execute('tasklist',['/FI','IMAGENAME eq deadlock.exe','/FO','CSV','/NH'],
        {windowsHide:true,timeout:4000});
    if (/deadlock\.exe/i.test(stdout)) throw Error('Game started; stopping desktop evaluation');
}

await checkIdle();
const stage = mkdtempSync(join(dirname(resolve(outputPath)),'priority-latency-'));
let browser, server, timer, deadline, stop;
const rows = [];
const result = {model:manifest.revision, file:spec, examples, rows};
async function watch() {
    try {
        await checkIdle();
        if (!stop) timer = setTimeout(watch,1000);
    } catch (error) {
        stop = error;
        await browser?.close().catch(() => {});
    }
}

try {
    result.stageLock = execFileSync(process.execPath,[join(runtime,'stage.mjs'),stage,join(runtime,'node_modules'),
        join(runtime,'llama-license.txt')],{encoding:'utf8'}).trim();
    assert.match(result.stageLock,/^[a-f0-9]{64}$/);
    console.log('Stage',result.stageLock);
    const {settings,request} = await import(pathToFileURL(join(stage,'overview.mjs')));
    result.settings = settings;
    for (const source of examples)
        for (const code of codes) assert.equal(request(source,targets[code]).max_tokens,256);
    await checkIdle();
    const types = {mjs:'text/javascript',js:'text/javascript',wasm:'application/wasm'};
    server = createServer((req,res) => {
        const path = new URL(req.url,'http://localhost').pathname;
        if (path === '/') {
            res.writeHead(200,{'content-type':'text/html'});
            return res.end('<!doctype html><meta charset=utf-8><title>Local inference screen</title><input type="file">');
        }
        const file = path.slice(1);
        if (!/^[\w.-]+\.(mjs|js|wasm)$/.test(file)) {
            res.writeHead(404); return res.end();
        }
        try {
            const bytes = readFileSync(join(stage,file));
            res.writeHead(200,{'content-type':types[file.split('.').at(-1)],'content-length':bytes.length});
            res.end(bytes);
        } catch { res.writeHead(404); res.end(); }
    });
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    const origin = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu','--disable-background-networking']});
    deadline = setTimeout(() => browser.close().catch(() => {}),120000);
    await watch();
    const context = await browser.newContext();
    await context.route('**/*',route => route.request().url().startsWith(origin+'/') ? route.continue() : route.abort());
    result.browser = browser.version();
    const page = await context.newPage();
    page.on('console',msg => {
        if (/Failed to cancel|error|fallback/i.test(msg.text())) console.error(msg.text().slice(0,200));
    });
    await page.goto(origin);
    await page.locator('input').setInputFiles(model);
    await page.evaluate(async () => {
        const {Wllama} = await import('/wllama.js');
        const {settings} = await import('/overview.mjs');
        const {createUiInference} = await import('/ui-engine.js');
        let cancelFailed = false, gpu = false, layers = 0;
        const logger = (...args) => {
            if (args[0] === 'Failed to cancel request') cancelFailed = true;
            const line = args.join(' ');
            if (/using device WebGPU/.test(line)) gpu = true;
            const match = line.match(/offloaded (\d+)\/(\d+) layers to GPU/);
            if (match) layers = Number(match[1]);
        };
        const w = new Wllama({default:location.origin+'/wllama.wasm'},
            {logger:{debug:logger,log:logger,warn:logger,error:logger}});
        w.setCompat({wasm:location.origin+'/compat.wasm'});
        const start = performance.now();
        await w.loadModel([document.querySelector('input').files[0]],settings);
        if (!gpu || layers < 1) throw Error('No GPU layers');
        globalThis.gpuLayers = layers;
        globalThis.loadMs = performance.now()-start;
        const infer = await createUiInference(w,()=>{},()=>cancelFailed);
        let first, startCall, cap;
        const completion = w.createChatCompletion.bind(w);
        w.createChatCompletion = input => {
            cap = input.max_tokens;
            return completion({...input, onData(chunk) {
                if (chunk.choices?.[0]?.delta?.content) first ??= performance.now()-startCall;
                input.onData(chunk);
            }});
        };
        globalThis.measure = async ([source,target]) => {
            first = cap = undefined;
            startCall = performance.now();
            const answer = await infer(source,undefined,target);
            return {target,firstMs:first,completeMs:performance.now()-startCall,
                maxTokens:cap,finish:answer.finish,submit:answer.submit};
        };
    });
    result.loadMs = await page.evaluate(() => loadMs);
    result.gpuLayers = await page.evaluate(() => gpuLayers);
    console.log('Model loaded', Math.round(result.loadMs));
    result.warmup = await page.evaluate(pair => measure(pair),['Keep enough currency for healing.',targets.ja]);
    console.log('Warmup',JSON.stringify(result.warmup));
    for (const code of codes) for (const [i,source] of examples.entries()) {
        if (stop) throw stop;
        await checkIdle();
        const row = await page.evaluate(pair => measure(pair),[source,targets[code]]);
        assert.equal(row.finish,'stop');
        assert.equal(row.maxTokens,256);
        assert.ok(row.submit > 0);
        assert.ok(Number.isFinite(row.firstMs));
        rows.push({code,example:i+1,...row});
        console.log(JSON.stringify(rows.at(-1)));
    }
    if (stop) throw stop;
    await checkIdle();
} finally {
    stop ??= true;
    clearTimeout(timer);
    clearTimeout(deadline);
    await browser?.close().catch(() => {});
    server?.close();
    writeFileSync(outputPath,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
    assert.equal(dirname(stage),dirname(resolve(outputPath)));
    rmSync(stage,{recursive:true,force:true});
}
