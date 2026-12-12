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

// Experimental EN -> JA hints. A fragment only constrains the input, never the output.
// Keep both time relations separate even when the values are equal.
export function meaningHints(text, items) {
    const hints = relevantTerms(text, items);
    for (const [pattern, suffix] of [
        [/\bfor\s+(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?)\b/giu, '秒間'],
        [/\bevery\s+(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?)\b/giu, '秒ごとに'],
    ]) {
        for (const [source, value] of text.matchAll(pattern)) {
            if (!hints.some(h => h.source === source)) hints.push({source, target:value + suffix});
        }
    }
    return hints;
}

const purchaseContext = guidance('context') +
    ' A note starting with VS lists threats to counter. Becomes followed by an item names an upgrade.' +
    ' Keep allies, opponents, conditions and negatives distinct. For indicates duration, every indicates frequency.';

// Compare a narrowly scoped expansion on the model side only. Never infer
// effects from comparisons inside a sentence or treat a state as an item.
export function expandShopFragments(text, items) {
    const head = /^\s*vs\.?\s+([^.!?\n:;]+)(?=\.|$)/iu.exec(text);
    if (head && head[1].trim().split(/\s+/).length <= 6 &&
        !/\b(if|unless|not|except|when|without|only|instead|before|after|until|never|vs)\b/iu.test(head[1])) {
        text = text.replace(/^(\s*)vs\.?(?=\s)/iu, '$1Against');
    }
    return text.replace(/(^|[.!?]\s+)becomes\s+/giu, (prefix, separator, offset) => {
        const rest = text.slice(offset + prefix.length);
        const named = items.some(({source}) => rest.startsWith(source) &&
            /^(?:[.!?]|\s+(?:if|when|unless)\b|\s*$)/iu.test(rest.slice(source.length)));
        return named ? separator + 'Upgrades to ' : prefix;
    });
}

// A matches the menu. B changes context, C adds matched hints to B, D adds them to A.
// E compares D with an explicit reading of shop shorthand. Reuse identical requests.
export function planMeaning(notes, model, glossary, items = []) {
    validate(notes, model, glossary);
    if (!['hy','plamo'].includes(model.prompt) || !Array.isArray(items)) {
        throw Error('Expected a paired menu model and an array of item names');
    }
    const requests = [ggufRequest(model.prompt, 'This is a purchase tip.')];
    const ids = new Map();
    const cases = notes.map((text, i) => {
        if (!filled(text)) throw Error('Expected note text at row ' + (i+1));
        const terms = relevantTerms(text, glossary);
        const hints = meaningHints(text, items);
        const expanded = expandShopFragments(text, items);
        const calls = [];
        const variants = hints.length ? [0,1,2,3] : [0,1];
        if (expanded !== text) variants.push(4);
        for (let j = 0; j < variants.length; j++) {
            const k = variants[(i+j) % variants.length];
            const background = k === 1 || k === 2 ? purchaseContext : guidance('context');
            const request = ggufRequest(model.prompt, k === 4 ? expanded : text, background, k < 2 ? terms : terms.concat(hints));
            const key = JSON.stringify(request);
            if (!ids.has(key)) ids.set(key, requests.push(request));
            calls[k] = ids.get(key);
        }
        if (!hints.length) [calls[2],calls[3]] = [calls[1],calls[0]];
        calls[4] ??= calls[3];
        return {calls, matched:hints.map(t => t.source), expanded:expanded !== text};
    });
    return {requests, study:{warmup:1, cases, glossarySha256:digest(glossary), itemsSha256:digest(items),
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
