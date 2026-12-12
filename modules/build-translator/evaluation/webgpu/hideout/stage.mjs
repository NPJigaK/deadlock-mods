// SPDX-License-Identifier: MPL-2.0
// Assemble a static test site from a strict list of files. No model is copied.
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ggufRequest, guidance} from '../translate.js';
import {maxNameHints} from './translations.js';

const here = dirname(fileURLToPath(import.meta.url));
const [out, packages, llamaLicense, mode = 'official', id = 'hy-q8'] = process.argv.slice(2);
if (!out || !packages || !llamaLicense || !['official', 'loopback'].includes(mode))
    throw Error('Supply the output dir, npm dependency root, llama.cpp license and [official|loopback]');
const read = file => readFileSync(join(here,file),'utf8').replace(/\r\n/g, '\n');
if (!['plamo-8','hy-q8','hy-q8-menu'].includes(id)) throw Error('Expected plamo-8, hy-q8 or hy-q8-menu');
const model = JSON.parse(read('../models.json'))[id === 'hy-q8-menu' ? 'hy-q8' : id];
const file = model.files[0];
const address = 'https://huggingface.co/' + model.repo + '/resolve/' + model.revision + '/' + file.path;
const digest = b => createHash('sha256').update(b).digest('hex');
const vendor = resolve(here, '../node_modules/@wllama/wllama');
for (const [dir, version] of [
    [vendor, '4.0.0'], [join(packages, '@wllama/wllama-compat'), '4.0.0'], [join(packages, 'hash-wasm'), '4.12.0'],
]) {
    if (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version !== version)
        throw Error('Install the documented package versions before staging');
}
const source = readFileSync(join(vendor,'esm/index.min.js'), 'utf8');
const marker = 'const RUN_OPTIONS = ';
if(source.split(marker).length !== 2) throw Error('Unexpected wllama bootstrap');
const instrumentation = read('worker-counts.js');
if (instrumentation.includes('$'+'{') || instrumentation.includes(String.fromCharCode(96))) throw Error('Invalid worker prefix');
const library = source.replace(marker, () => instrumentation + '\n' + marker);
const notices = [
    'wllama 4.0.0 and wllama-compat 4.0.0. Added adapter compatibility and GPU counters to the evaluation worker.',
    readFileSync(join(vendor,'LICENCE'),'utf8'), 'llama.cpp', readFileSync(llamaLicense,'utf8'),
    'hash-wasm 4.12.0', readFileSync(join(packages,'hash-wasm/LICENSE'),'utf8'),
].join('\n');
const html = '<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer">' +
    '<link rel="icon" href="data:,"><title>Q8</title><script src="./sha256.js"></script>' +
    '<script type="module" src="./app.js"></script><a href="./licenses.txt">Licenses</a>';
const assets = {
    'index.html':html, 'preflight.js':read('preflight.js'), 'app.js':read('app.js'),
    'translations.js':read('translations.js'),
    'sha256.js':readFileSync(join(packages,'hash-wasm/dist/sha256.umd.min.js')),
    'wllama.js':library, 'wllama.wasm':readFileSync(join(vendor,'esm/wasm/wllama.wasm')),
    'compat.wasm':readFileSync(join(packages,'@wllama/wllama-compat/wasm/wllama.wasm')),
    'licenses.txt':notices,
};
const hashes = Object.fromEntries(Object.entries(assets).map(([name,bytes])=>[name === 'index.html'?'./':name,digest(bytes)]));
const settings = {model:mode==='official' ? address : './model.gguf',file};
if (id === 'plamo-8' || id === 'hy-q8-menu') {
    settings.request = ggufRequest(model.prompt, '', guidance('context'));
    if (id === 'hy-q8-menu') {
        settings.prompt = model.prompt;
        settings.nameHints = true;
        settings.maxNameHints = maxNameHints;
    }
    settings.terms = JSON.parse(read('../trial-terms.json')).map(({source,target}) => ({source,target}));
    settings.edition = 'download';
    settings.inference = {n_ctx:512, n_threads:1, rpc_workers:0, n_gpu_layers:99, seed:1};
}
const sw = read('sw.js');
const lock = digest(JSON.stringify([hashes, settings, sw]));
assets['settings.js'] = 'export const settings = ' + JSON.stringify({...settings,lock}) + ';\n';
hashes['settings.js'] = digest(assets['settings.js']);
assets['sw.js'] = sw.replace('__ASSETS__',JSON.stringify(hashes)).replace('__LOCK__',JSON.stringify(lock));
mkdirSync(out,{recursive:true});
for(const [name,data] of Object.entries(assets)) writeFileSync(join(out,name),data);
console.log(lock);
