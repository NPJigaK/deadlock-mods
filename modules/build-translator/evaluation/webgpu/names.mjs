// SPDX-License-Identifier: MPL-2.0
import {createHash} from 'node:crypto';
import {ggufRequest, guidance} from './translate.js';
import {nameFragment} from './hideout/names.js';
import {decodeNote, requestFor} from './hideout/translations.js';

export function planNames(notes, model, terms, catalog) {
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
        return {names, baseline:requestFor(settings,text), official:requestFor(settings,text,names)};
    });
    if (!pairs.some(p=>p.names.length)) throw Error('No matched name');
    // Reverse the order within each pair on pass two. Never time a response cache.
    for (let pass=1; pass<=2; pass++) {
        for (const [i,pair] of pairs.entries()) {
            const arms = (pass+i)%2 ? ['baseline','official'] : ['official','baseline'];
            for (const arm of arms) {
                schedule.push({arm,pass,note:i+1,matched:pair.names.length});
                requests.push(pair[arm]);
            }
        }
    }
    return { requests, study:{schedule, catalogSha256:createHash('sha256').update(JSON.stringify(catalog)).digest('hex')} };
}
