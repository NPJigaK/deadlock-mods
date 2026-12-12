// Local comparison only. No player input or model data belongs in this file.
import { createHash } from 'node:crypto';
import { ggufRequest, guidance, shopRequest } from './translate.js';

export const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const filled = s => typeof s === 'string' && s.trim().length > 0;
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Only matching source phrases enter the model request. Never replace text in the output.
export function relevantTerms(text, glossary) {
    return glossary.flatMap(({source, target}) => {
        if (!filled(source) || !filled(target)) throw Error('Invalid trial glossary entry');
        const phrase = new RegExp('(?<![\\p{L}\\p{N}_])' + escape(source) + '(?![\\p{L}\\p{N}_])', 'iu');
        const match = phrase.exec(text);
        return match ? [{source:match[0], target}] : [];
    });
}

function validate(notes, model, glossary) {
    if (!Array.isArray(notes) || !notes.length || !Array.isArray(glossary) ||
        model.format !== 'gguf' || !['plamo', 'index', 'hy'].includes(model.prompt)) {
        throw Error('Expected shop notes and a supported GGUF configuration');
    }
}

// A–C use the standalone modes exactly. D–F add matched terms only.
export function planPrompts(notes, model, glossary) {
    validate(notes, model, glossary);
    const modes = ['plain','context','advice'];
    const requests = [ggufRequest(model.prompt, 'This is a purchase tip.')];
    const ids = new Map();
    const cases = notes.map((text, i) => {
        if (!filled(text)) throw Error('Expected note text at row ' + (i+1));
        const terms = relevantTerms(text, glossary);
        const calls = [];
        const size = terms.length ? 6 : 3;
        for (let j = 0; j < size; j++) {
            const k = (i+j) % size;
            const request = ggufRequest(model.prompt, text, guidance(modes[k%3]), k < 3 ? [] : terms);
            const key = JSON.stringify(request);
            if (!ids.has(key)) ids.set(key, requests.push(request));
            calls[k] = ids.get(key);
        }
        if (size === 3) calls.push(...calls);
        return {calls, matched:terms.map(t => t.source)};
    });
    return {requests, study:{warmup:1, cases, glossarySha256:digest(glossary),
        requestSha256:requests.map(digest)}};
}

export function planStages(notes, model, glossary) {
    validate(notes, model, glossary);
    // The map lives for one model, tokenizer, target, engine and sampling configuration.
    const ids = new Map();
    const requests = [shopRequest(model.prompt, {text:'This is a purchase tip.'})];
    const cases = notes.map(({text, item, category}, i) => {
        if (![text, item, category].every(filled)) throw Error('Incomplete shop fields at row ' + (i+1));
        const terms = relevantTerms(text, glossary);
        const variants = [
            shopRequest(model.prompt, {text}),
            shopRequest(model.prompt, {text, item}),
            shopRequest(model.prompt, {text, item, category}),
            shopRequest(model.prompt, {text, item, category}, terms),
        ];
        const order = terms.length ? [0,1,2,3] : [0,1,2];
        const rotation = i % order.length;
        const calls = [];
        for (const j of [...order.slice(rotation), ...order.slice(0,rotation)]) {
            const key = JSON.stringify(variants[j]);
            if (!ids.has(key)) ids.set(key, requests.push(variants[j]));
            calls[j] = ids.get(key);
        }
        const [base, named, grouped, glossaryCall = grouped] = calls;
        return {calls:[base, base, named, grouped, glossaryCall], matched:terms.map(t => t.source)};
    });
    return {requests, study:{warmup:1, cases, glossarySha256:digest(glossary),
        requestSha256:requests.map(digest)}};
}
