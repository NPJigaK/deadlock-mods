// Generate a single-model readability check without revealing the model or other variants.
import { randomInt, randomUUID } from 'node:crypto';
import { readFileSync, realpathSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { digest, planStages } from './stages.mjs';

const [input, resultPath, directory, ...indices] = process.argv.slice(2);
if (!indices.length) throw Error('Expected notes, stage result, fresh review directory and one-based rows');
const load = file => JSON.parse(readFileSync(file, 'utf8'));
const here = import.meta.dirname;
const notes = load(input);
const result = load(resultPath);
const model = load(join(here, 'models.json'))[result.id];
const {study, requests} = planStages(notes, model, load(join(here, 'trial-terms.json')));
if (result.mode !== 'stages' || result.revision !== model.revision || result.inputSha256 !== digest(notes) ||
    result.error || !result.offlineBoot || !result.inferenceComplete || digest(result.study) !== digest(study) ||
    result.rows?.length !== requests.length || !result.rows.every((row, i) =>
        row.id === i+1 && typeof row.result === 'string' && row.result.trim() && row.finish === 'stop')) {
    throw Error('Use a complete matching offline run and its original trial terms');
}
const order = indices.map(Number);
if (new Set(order).size !== order.length ||
    order.some(n => !Number.isInteger(n) || n < 1 || n > notes.length)) {
    throw Error('Use distinct one-based rows from the input');
}
const root = resolve(directory);
if (!realpathSync(dirname(root)).split(sep).includes('.local')) {
    throw Error('Use a new directory under existing .local storage');
}
for (let i = order.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
}
const id = randomUUID();
const cards = order.map(n => {
    const {text, item} = notes[n-1];
    const [first, second] = study.cases[n-1].calls;
    if (first !== second) throw Error('Display-only review must reuse one translation');
    return {note:text, item, base:result.rows[first-1].result};
});
const key = {id, order, candidate:result.id, revision:result.revision,
    inputs:result.inputSha256, resultHash:digest(result)};
const template = readFileSync(join(here, 'context-review.html'), 'utf8');
const data = JSON.stringify({id, cards}).replaceAll('<', '\\u003c');
const html = template.replace('/*REVIEW_DATA*/null', () => data);
mkdirSync(root);
writeFileSync(join(root, 'key.json'), JSON.stringify(key, null, 2) + '\n', {flag:'wx'});
writeFileSync(join(root, 'review.html'), html, {flag:'wx'});
console.log('Review ready.', cards.length, 'notes. Keep key.json private.');
