// SPDX-License-Identifier: MPL-2.0
// Offline EN -> JA experiment. The model sees whole notes. Output belongs to
// a particular note and column even when another case reused the raw call.
import { digest, expandShopFragments, meaningHints, planMeaning, relevantTerms } from './stages.mjs';
import { ggufRequest, guidance } from './translate.js';

const labels = [...'甲乙丙丁戊己庚辛壬癸'].map(c => '【' + c + '】');
const filled = value => typeof value === 'string' && value.trim().length > 0;
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function matchers(items, keep, roles) {
    const entries = [
        ...items.map(entry => ({...entry, kind:'item'})),
        ...keep.map(source => ({source, target:source, kind:'keep'})),
        ...roles.map(entry => ({...entry, kind:'role'})),
    ];
    return entries.map(({source, target, kind}) => {
        if (!filled(source) || !filled(target) || /[【】]/u.test(source + target)) {
            throw Error('Expected reviewed terms without marker brackets');
        }
        const pattern = '(?<![\\p{L}\\p{N}_])' + escape(source) + '(?![\\p{L}\\p{N}_])';
        const suffix = kind === 'role' ? "(?!['’](?:re|ve|ll|d)\\b)" : '';
        return {kind, target, regex:new RegExp(pattern + suffix, kind === 'keep' ? 'gu' : 'giu')};
    });
}

function locate(text, rules) {
    const matches = rules.flatMap(({kind, target, regex}) =>
        Array.from(text.matchAll(regex), m => ({start:m.index, end:m.index + m[0].length, kind, target})));
    return matches.sort((a,b) => a.start - b.start || b.end - a.end);
}

function protect(text, matches, mode) {
    if (/[【】]/u.test(text)) return {blocked:true};
    const replacements = [];
    let input = '', cursor = 0;
    for (const {start, end, kind, target} of matches) {
        if (start < cursor || (kind === 'role' && mode === 'P')) continue;
        input += text.slice(cursor, start);
        if (kind === 'role' && mode === 'J') {
            input += target;
        } else {
            if (replacements.length === labels.length) return {blocked:true};
            input += labels[replacements.length];
            replacements.push(target);
        }
        cursor = end;
    }
    return {input:input + text.slice(cursor), replacements};
}

export function planRoles(notes, model, baseTerms, config) {
    const {items, keep, roles} = config ?? {};
    if (![items, keep, roles].every(Array.isArray)) throw Error('Expected item, literal and role arrays');
    const rules = matchers(items, keep, roles);
    const previous = planMeaning(notes, model, baseTerms, items);
    const requests = [previous.requests[0]];
    const ids = new Map();
    const cases = notes.map((text, i) => {
        const prior = previous.study.cases[i].calls;
        const expanded = expandShopFragments(text, items);
        const matches = locate(expanded, rules);
        const variants = [0,4].map(n => ({request:previous.requests[prior[n]-1]}));
        for (const mode of ['P','R','J']) {
            const {input, replacements, blocked} = protect(expanded, matches, mode);
            if (blocked) {
                variants.push({blocked:true});
                continue;
            }
            // Remove item hints when their names are hidden. Only the original
            // stat/currency terms and the two time patterns remain eligible.
            const terms = relevantTerms(input, baseTerms).concat(meaningHints(input, []));
            variants.push({request:ggufRequest(model.prompt, input, guidance('context'), terms), replacements});
        }
        const calls = [];
        for (let j = 0; j < variants.length; j++) {
            const k = (j+i) % variants.length;
            const {request} = variants[k];
            if (!request) {
                calls[k] = null;
                continue;
            }
            const key = JSON.stringify(request);
            if (!ids.has(key)) ids.set(key, requests.push(request));
            calls[k] = ids.get(key);
        }
        return {text, calls, replacements:variants.map(v => v.replacements ?? [])};
    });
    return {requests, study:{columns:['A','E','P','R','J'], cases, warmup:1,
        configSha256:digest(config), glossarySha256:digest(baseTerms), requestSha256:requests.map(digest)}};
}

export function resolveRoles(plan, rows) {
    return plan.study.cases.map(({text, calls, replacements}) => calls.map((id, column) => {
        const fallback = reason => ({status:'fallback', reason, text});
        if (id === null) return fallback('unsafe-input');
        const row = rows[id-1];
        if (row?.id !== id || row.finish !== 'stop' || !filled(row.result)) return fallback('incomplete');
        if (column < 2) return {status:'plain', text:row.result};
        const values = replacements[column];
        const expected = labels.slice(0, values.length);
        const markers = row.result.match(/【[^【】]*】/gu) ?? [];
        if (markers.length !== values.length || !expected.every(tag => markers.includes(tag)) ||
            /[【】]/u.test(row.result.replace(/【[^【】]*】/gu, ''))) return fallback('marker-mismatch');
        if (!values.length) return {status:'plain', text:row.result};
        return {status:'restored', text:row.result.replace(/【[^【】]*】/gu, token => values[expected.indexOf(token)])};
    }));
}
