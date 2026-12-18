// SPDX-License-Identifier: MPL-2.0
// Assemble only the browser runtime assets used by the distribution.
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {settings as inference} from './overview.mjs';
import {DICTIONARY_URL} from './dictionary.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const evaluation = resolve(here,'../../evaluation/webgpu');
const [out,packages,llamaLicense,...extra] = process.argv.slice(2);
if (!out || !packages || !llamaLicense || extra.length)
    throw Error('Usage: node stage.mjs <output dir> <npm dependency root> <llama.cpp license>');
if (existsSync(out) && readdirSync(out).length) throw Error('Use an empty output directory');

const read = file => readFileSync(join(here,file),'utf8').replace(/\r\n/g,'\n');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const model = JSON.parse(readFileSync(join(evaluation,'models.json'),'utf8'))['hy-q8'];
const file = model.files[0];
const expectedModel = {
    path:'Hy-MT3-1.8B-Q8_0.gguf',bytes:1908528448,
    sha256:'03e246991a57d31fe01ac203331e032eabd327ffd0098e570411b811f6119af8',
};
if (model.repo !== 'tencent/Hy-MT3-1.8B-GGUF' || model.revision !== '02969629feae5b30a9c084179517a5de188f8862' ||
        model.files.length !== 1 || Object.keys(expectedModel).some(key => file[key] !== expectedModel[key]))
    throw Error('Unexpected approved model revision');
const address = 'https://huggingface.co/' + model.repo + '/resolve/' + model.revision + '/' + file.path;

const requestedVendor = resolve(packages,'@wllama/wllama');
const vendor = existsSync(join(requestedVendor,'package.json')) ? requestedVendor :
    join(evaluation,'node_modules/@wllama/wllama');
const compat = resolve(packages,'@wllama/wllama-compat');
const hashing = resolve(packages,'hash-wasm');
for (const [dir,version] of [[vendor,'4.0.0'],[compat,'4.0.0'],[hashing,'4.12.0']]) {
    if (JSON.parse(readFileSync(join(dir,'package.json'),'utf8')).version !== version)
        throw Error('Install the pinned runtime dependencies before staging');
}
function pinned(path,expected) {
    const data = readFileSync(path);
    if (digest(data) !== expected) throw Error('Unrecognized runtime input: ' + path);
    return data;
}
const source = pinned(join(vendor,'esm/index.min.js'),
    'f022676cfcef2f631c86746f0dc5ba422f33cdc3f734286d6d23b492f904e5bf').toString('utf8');
const marker = 'const RUN_OPTIONS = ';
if (source.split(marker).length !== 2) throw Error('Unexpected wllama worker bootstrap');
const worker = read('worker-fence.js');
if (worker.includes('${') || worker.includes('`')) throw Error('Invalid worker prefix');
const library = source.replace(marker,() => worker + '\n' + marker);

const notices = [
    'Build Translator. wllama 4.0.0 and wllama-compat 4.0.0. Added adapter compatibility and GPU queue completion checks.',
    pinned(join(vendor,'LICENCE'),'5866e3bd7e3cbd3f7c8bea6efd8a1e7fa7cc8de68c30f428aff7c6584a0fb720'),
    'llama.cpp',pinned(llamaLicense,'94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d'),
    'hash-wasm 4.12.0',pinned(join(hashing,'LICENSE'),
        'c14dea172f72f2714284a0ac2ab1b00b5352a01409d58255a46227ffc541debd'),
].join('\n');
const html = '<!doctype html><html lang="en"><meta charset="utf-8">' +
    '<meta name="referrer" content="no-referrer"><link rel="icon" href="data:,">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; ' +
    'script-src \'self\' \'wasm-unsafe-eval\' blob:; worker-src \'self\' blob:; frame-src \'self\'; ' +
    'connect-src \'self\' https://huggingface.co https://*.huggingface.co https://*.hf.co ' + DICTIONARY_URL + '; ' +
    'img-src data:; base-uri \'none\'; form-action \'none\'">' +
    '<title>Build Translator</title><script src="./sha256.js"></script>' +
    '<script type="module" src="./app.js"></script><body><a href="./licenses.txt">Licenses</a></body></html>';

const assets = {
    'index.html':html,
    'sha256.js':pinned(join(hashing,'dist/sha256.umd.min.js'),
        'ed7f5896b41aba98909ab143264c5b2ae5c81abf2e47f08dd2d1c0d02ce623de'),
    'wllama.js':library,
    'wllama.wasm':pinned(join(vendor,'esm/wasm/wllama.wasm'),
        'b012436a101ede8c877f2d26644c3181429d4fb8da4fd90c356110d86bfd74a6'),
    'compat.wasm':pinned(join(compat,'wasm/wllama.wasm'),
        '6c5445f579a152c19ccad65aacebb57084d1db2f1b87ad473fa3acc0051ac72f'),
    'licenses.txt':notices,
};
for (const name of ['app.js','preflight.js','ui-engine.js','model-storage.js','overview.mjs','targets.mjs',
    'demand-page.js','demand-session.js','result-service.mjs','result-store.mjs','result-policy.mjs',
    'dictionary-data.mjs','dictionary.mjs']) {
    assets[name] = read(name);
}
const hashes = Object.fromEntries(Object.entries(assets).map(([name,bytes]) => [name === 'index.html' ? './' : name,digest(bytes)]));
const settings = {model:address,file,inference};
const sw = read('sw.js');
const lock = digest(JSON.stringify([hashes,settings,sw]));
assets['settings.js'] = 'export const settings = ' + JSON.stringify({...settings,lock}) + ';\n';
hashes['settings.js'] = digest(assets['settings.js']);
assets['sw.js'] = sw.replace('__ASSETS__',JSON.stringify(hashes)).replace('__LOCK__',JSON.stringify(lock));
mkdirSync(out,{recursive:true});
for (const [name,bytes] of Object.entries(assets)) writeFileSync(join(out,name),bytes,{flag:'wx'});
console.log(lock);
