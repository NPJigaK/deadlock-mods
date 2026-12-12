// SPDX-License-Identifier: MPL-2.0
// Use the final request. A build ID, a page lock or an unrelated term edit
// cannot tell us whether the translator saw different input.
export function requestFor(settings,text) {
    const request = structuredClone(settings.request);
    const glossary = [];
    for (const {source,target} of settings.terms) {
        const literal = source.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
        const phrase = new RegExp('(?<![\\p{L}\\p{N}_])' + literal + '(?![\\p{L}\\p{N}_])', 'iu');
        const match = phrase.exec(text);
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
