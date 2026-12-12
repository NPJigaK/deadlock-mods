// Generate a self-contained review. Give the reviewer only review.html.
import { randomInt, randomUUID, createHash } from 'node:crypto';
import { readFileSync, realpathSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const [input, first, second, destination] = process.argv.slice(2);
if (!destination) throw Error('Expected notes.json, two result files and a fresh review directory');
const load = file => JSON.parse(readFileSync(file, 'utf8'));
const notes = load(input);
if (!Array.isArray(notes) || !notes.length || !notes.every(n => typeof n === 'string' && n.trim())) {
    throw Error('Expected an array of nonempty notes');
}
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const inputs = hash(notes);
const pair = [load(first), load(second)];
for (const result of pair) {
    if (!result.id || !result.revision || result.inputSha256 !== inputs || result.error ||
        !result.inferenceComplete || result.rows?.length !== notes.length ||
        !result.rows.every((row, i) => row.id === i + 1 && typeof row.result === 'string' &&
            row.result.trim() && (!row.finish || row.finish === 'stop'))) {
        throw Error('Mismatched, incomplete or interrupted comparison');
    }
}
if (pair[0].id === pair[1].id || !pair[0].mode || pair[0].mode !== pair[1].mode) {
    throw Error('Use two different candidates in the same mode');
}
const root = resolve(destination);
if (!realpathSync(dirname(root)).split(sep).includes('.local')) {
    throw Error('Use a new directory under existing .local storage');
}
function shuffle(items) {
    for (let i = items.length - 1; i > 0; i--) {
        const j = randomInt(i + 1);
        [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
}
const order = shuffle(notes.map((_, i) => i));
const offset = randomInt(2);
const sides = shuffle(notes.map((_, i) => (i + offset) % 2));
const id = randomUUID();
const assignment = order.map((i, j) => ({ sourceRow: i + 1, a: sides[j] }));
const cards = assignment.map(({sourceRow, a}) => ({
    note: notes[sourceRow - 1],
    answers: [a, 1 - a].map(m => pair[m].rows[sourceRow - 1].result),
}));
const key = { id, inputs, assignment, candidates: pair.map(result => ({
    id: result.id, revision: result.revision, mode: result.mode, resultHash: hash(result),
})) };
const template = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'review.html'), 'utf8');
const json = JSON.stringify({id, cards}).replaceAll('<', '\\u003c');
const html = template.replace('/*REVIEW_DATA*/null', () => json);
mkdirSync(root);
writeFileSync(join(root, 'key.json'), JSON.stringify(key, null, 2) + '\n', {flag: 'wx'});
writeFileSync(join(root, 'review.html'), html, {flag: 'wx'});
console.log('Review ready.', cards.length, 'notes. Keep key.json private.');
