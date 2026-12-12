// SPDX-License-Identifier: MPL-2.0
export const maxNameHints = 4;

// Only accept the bounded name envelope on stages that advertise it. Old
// tooltips still send a single URI-encoded note.
export function decodeNote(fragment, allowNames) {
    if (!fragment.startsWith('n/')) return {text:decodeURIComponent(fragment),names:[]};
    if (!allowNames || fragment.length > 1000) throw Error('Input');
    const body = JSON.parse(decodeURIComponent(fragment.slice(2)));
    if (!Array.isArray(body) || body.length !== 2) throw Error('Input');
    const [text,names] = body;
    if (typeof text !== 'string' || !Array.isArray(names) || !names.length || names.length > maxNameHints)
        throw Error('Input');
    for (const pair of names) {
        if (!Array.isArray(pair) || pair.length !== 2) throw Error('Input');
        const [source,target] = pair;
        if (typeof source !== 'string' || !/^[A-Z][a-zA-Z0-9 '’-]{2,63}$/.test(source) ||
            !source.includes(' ') || !text.includes(source) || typeof target !== 'string' ||
            !target.trim() || target.length > 64 || /[#<>{}\x00-\x1f\x7f]/.test(target)) throw Error('Input');
    }
    // Panorama cannot reliably classify every Unicode control. A formatting
    // mark in one localized label should not cost the entire translation.
    return {text,names:names.filter(([,target]) => !/[\p{C}\p{Zl}\p{Zp}]/u.test(target))};
}

// Count only labels that survived decodeNote. Reuse each output span at most
// once, including when one label is the suffix of another.
export function nameCounts(names, text) {
    if (!names.length) return {};
    let found = 0;
    const targets = names.map(pair => pair[1]).sort((a,b) => b.length - a.length);
    for (const target of targets) {
        const index = text.indexOf(target);
        if (index < 0) continue;
        found++;
        text = text.slice(0,index) + '\n' + text.slice(index+target.length);
    }
    return {hints:names.length,found};
}

export function requestFor(settings,text,names=[]) {
    const request = structuredClone(settings.request);
    const glossary = settings.prompt === 'hy' ? names.map(([source,target]) => ({source,target})) : [];
    // Ignore a stat inside a complete name, but keep a separate mention.
    const prose = glossary.reduce((s,t) => s.replaceAll(t.source,' '),text);
    for (const {source,target} of settings.terms) {
        const literal = source.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
        const phrase = new RegExp('(?<![\\p{L}\\p{N}_])' + literal + '(?![\\p{L}\\p{N}_])', 'iu');
        const match = phrase.exec(prose);
        if (match) glossary.push({source:match[0],target});
    }
    const message = request.messages[0];
    if (settings.prompt === 'hy') {
        if (glossary.length) {
            const instructions = '\nReference the following translations:\n' +
                glossary.map(({source,target}) => source + ' translates to ' + target).join('\n');
            // The first blank line ends the native template's background block.
            message.content = message.content.replace('\n\n', () => instructions + '\n\n');
        }
        message.content += text;
    } else {
        message.content = text;
        if (glossary.length) request.chat_template_kwargs.glossary = glossary;
    }
    return request;
}

// Use the final request. A build ID, a page lock or an unrelated term edit
// cannot tell us whether the translator saw different input.
export const noteStore = settings => 'build-translator-notes-v1-' + settings.edition + '-' + settings.file.sha256;
export async function noteKey(settings,request) {
    const bytes = new TextEncoder().encode(JSON.stringify([
        settings.edition, settings.file.sha256, settings.inference, request,
    ]));
    const digest = await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
}

// These local keys are never fetched. Store the complete result only.
export async function entryFor(settings,request) {
    const key = new URL('/.notes/' + await noteKey(settings,request),location.origin).href;
    const store = await caches.open(noteStore(settings));
    return {
        async read() {
            const response = await store.match(key);
            const text = await response?.text();
            return text?.trim() ? text : null;
        },
        async write(text) {
            if (text?.trim()) await store.put(key,new Response(text));
        },
    };
}
