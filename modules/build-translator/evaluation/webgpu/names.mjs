// SPDX-License-Identifier: MPL-2.0
import {createHash} from 'node:crypto';
import {ggufRequest, guidance} from './translate.js';
import {nameFragment} from './hideout/names.js';
import {decodeNote, requestFor} from './hideout/translations.js';

// Development-only hints. Keep incomplete phrases as exclusions so a
// second candidate in the same note cannot hide an ambiguous match.
export function singleClause(text, clauses) {
    let selected = null;
    for (const {source,target,group,incomplete} of clauses) {
        const literal = source.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
        const wordEnd = '(?![\\p{L}\\p{N}_-])';
        const phrase = new RegExp('(?<![\\p{L}\\p{N}_-])' + literal + wordEnd, 'giu');
        for (const match of text.matchAll(phrase)) {
            const tail = text.slice(match.index + match[0].length);
            const before = text.slice(0,match.index);
            if (selected || incomplete || !/^\s*(?:$|[.,?!;:)])/u.test(tail) ||
                /\bonly\s+$/iu.test(before)) return null;
            selected = {source:match[0],target,group};
        }
    }
    return selected;
}

export function planNames(notes, model, terms, catalog, clauses=null) {
    if (model?.prompt !== 'hy' || !Array.isArray(notes) || !notes.length ||
        notes.some(s => typeof s !== 'string' || !s.trim() || s.includes('<|') || encodeURIComponent(s).length > 1000) ||
        !Array.isArray(catalog) || !catalog.length) throw Error('Expected Hy notes and a local name catalog');
    const index = {}, labels = new Map(), seen = new Set();
    for (const {source,token,target} of [...catalog].sort((a,b)=>b.source.length-a.source.length)) {
        if (!/^[a-zA-Z0-9_]+$/.test(token) || !source || (target !== null && typeof target !== 'string') || seen.has(source.toLowerCase()) ||
            Object.hasOwn(index,token)) throw Error('Ambiguous or incomplete names');
        index[token] = source;
        labels.set('#'+token,target);
        seen.add(source.toLowerCase());
    }
    const settings = {request:ggufRequest('hy','',guidance('context')),prompt:'hy',terms};
    const requests = [requestFor(settings,'Choose one option.')];
    const schedule = [{arm:'warmup'}];
    const pairs = notes.map(text => {
        const fragment = nameFragment(text,index,key=>labels.get(key));
        const {names} = decodeNote(fragment,true);
        if (clauses) {
            const hint = singleClause(text,clauses);
            const official = requestFor(settings,text,names);
            const candidate = hint && requestFor({...settings,terms:[...terms,hint]},text,names);
            const changed = candidate && JSON.stringify(official) !== JSON.stringify(candidate);
            return {names,official,clause:changed ? candidate : null,group:changed ? hint.group : null};
        }
        return {names, baseline:requestFor(settings,text), official:requestFor(settings,text,names)};
    });
    if (clauses ? !pairs.some(p=>p.clause) : !pairs.some(p=>p.names.length))
        throw Error(clauses ? 'No matched clause' : 'No matched name');
    // Reverse the order within each pair on pass two. Never time a response cache.
    for (let pass=1; pass<=2; pass++) {
        for (const [i,pair] of pairs.entries()) {
            const arms = !clauses ? ['baseline','official'] : pair.clause ? ['official','clause'] : ['official'];
            if ((pass+i)%2 === 0) arms.reverse();
            for (const arm of arms) {
                schedule.push({arm,pass,note:i+1,matched:pair.names.length,...(clauses && {group:pair.group})});
                requests.push(pair[arm]);
            }
        }
    }
    const sha = value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
    return { requests, study:{schedule, catalogSha256:sha(catalog),
        ...(clauses && {clausesSha256:sha(clauses),requestsSha256:sha(requests)})} };
}
