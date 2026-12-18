// SPDX-License-Identifier: MPL-2.0
// Build one retained runtime without the game, a GPU, a model, or hosting credentials.
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,renameSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const [output, ...extra] = process.argv.slice(2);
if (!output || extra.length) throw Error('Usage: node build-site.mjs <site root>');
const here = fileURLToPath(new URL('.',import.meta.url));
const root = resolve(output,'build-translator');
mkdirSync(root,{recursive:true});
const scratch = mkdtempSync(join(root,'.building-'));
const lock = execFileSync(process.execPath,[join(here,'stage.mjs'),scratch,join(here,'node_modules'),
    join(here,'llama-license.txt')],{encoding:'utf8'}).trim();
if (!/^[a-f0-9]{64}$/.test(lock)) throw Error('Invalid runtime identity');
const target = join(root,lock);
if (existsSync(target)) throw Error('Refusing to replace a versioned runtime directory');
renameSync(scratch,target);
console.log(lock);
