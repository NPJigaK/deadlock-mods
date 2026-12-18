// SPDX-License-Identifier: MPL-2.0
import {validateDictionary} from './dictionary-data.mjs';
import {supports} from './targets.mjs';

export const DICTIONARY_URL = 'https://raw.githubusercontent.com/NPJigaK/deadlock-mods/main/modules/build-translator/distribution/dictionary-v1.json';
const storageKey = 'build-translator.dictionary.v1';
const maxBytes = 32768, baseline = 1;
const checkInterval = 6 * 60 * 60 * 1000, retryInterval = 60 * 1000;
const encoder = new TextEncoder();

function browserStorage() {
    try { return globalThis.localStorage; } catch { return null; }
}

function snapshot(data) {
    validateDictionary(data, supports);
    if (encoder.encode(JSON.stringify(data)).length > maxBytes) throw Error('Dictionary size');
    for (const rows of [data.aliases, data.terms, data.slang]) {
        for (const row of rows) Object.freeze(row);
        Object.freeze(rows);
    }
    return Object.freeze(data);
}

function sameDictionary(a,b) {
    // Ignore property order while comparing immutable, validated snapshots.
    const keys = ['schema','revision','aliases','kind','alias','official','terms','slang',
        'source','target','translation','example'];
    return JSON.stringify(a,keys) === JSON.stringify(b,keys);
}

function cancel(stream) {
    try { void stream?.cancel().catch(() => {}); } catch {}
}

async function readResponse(response, permitted, signal) {
    let reader, complete = false;
    const stop = () => cancel(reader);
    try {
        if (!permitted() || response.url !== DICTIONARY_URL || response.redirected || response.status !== 200)
            throw Error('Dictionary response');
        const mime = response.headers.get('Content-Type')?.split(';',1)[0].trim().toLowerCase();
        if (mime !== 'text/plain' && mime !== 'application/json') throw Error('Dictionary MIME');
        const length = response.headers.get('Content-Length');
        if (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes))
            throw Error('Dictionary length');
        // Never fall back to an unbounded response.text() or arrayBuffer().
        reader = response.body.getReader();
        signal?.addEventListener('abort',stop,{once:true});
        const decoder = new TextDecoder('utf-8',{fatal:true});
        let bytes = 0, text = '';
        while (permitted()) {
            const {done,value} = await reader.read();
            if (!permitted()) break;
            if (done) {
                text += decoder.decode();
                complete = true;
                return text;
            }
            bytes += value.byteLength;
            if (bytes > maxBytes) throw Error('Dictionary size');
            text += decoder.decode(value,{stream:true});
        }
        throw Error('Dictionary idle grant expired');
    } finally {
        signal?.removeEventListener('abort',stop);
        if (!complete) cancel(reader || response?.body);
        reader?.releaseLock();
    }
}

export function createDictionaryFeed({storage = browserStorage(),
    fetcher = globalThis.fetch?.bind(globalThis), now = Date.now} = {}) {
    function time() {
        try {
            const value = now();
            return Number.isSafeInteger(value) && value >= 0 ? value : null;
        } catch { return null; }
    }
    function recent(since,interval) {
        const current = time();
        return current !== null && Number.isSafeInteger(since) && since >= 0 &&
            current >= since && current - since < interval;
    }
    function stored() {
        try {
            const raw = storage?.getItem(storageKey);
            if (typeof raw !== 'string' || raw.length > maxBytes + 128 ||
                encoder.encode(raw).length > maxBytes + 128) return null;
            const {data,checkedAt} = JSON.parse(raw);
            const dictionary = snapshot(data);
            if (dictionary.revision <= baseline) return null;
            return {data:dictionary,checkedAt};
        } catch { return null; }
    }
    function persist(record) {
        // One synchronous write. A failed write leaves the last local snapshot
        // intact, while this page can still use the validated in-memory version.
        try { storage?.setItem(storageKey,JSON.stringify(record)); } catch {}
    }
    let active = stored(), offered = null, failedAt = null;
    let busy = false, checked = false;

    async function check(grant) {
        const signal = grant?.signal;
        function permitted() {
            try { return !signal?.aborted && grant?.idle() && !signal?.aborted; } catch { return false; }
        }
        if (busy || checked || !permitted() || recent(active?.checkedAt,checkInterval) ||
            recent(failedAt,retryInterval)) return null;
        busy = true;
        try {
            const response = await fetcher(DICTIONARY_URL,{method:'GET',redirect:'error',credentials:'omit',
                referrer:'',referrerPolicy:'no-referrer',cache:'no-store',signal});
            const text = await readResponse(response,permitted,signal);
            const data = snapshot(JSON.parse(text));
            if (!permitted()) return null;
            const revision = active?.data.revision ?? baseline;
            if (data.revision < revision || (data.revision === revision && active &&
                !sameDictionary(data,active.data))) throw Error('Dictionary revision');
            checked = true;
            if (data.revision === revision) {
                if (active) {
                    // A second runtime may have accepted a later snapshot in
                    // the same storage. Do not replace it to refresh our time.
                    const previous = stored();
                    if (!previous || sameDictionary(previous.data,active.data)) {
                        active = {...active,checkedAt:time()};
                        persist(active);
                    }
                }
                return null;
            }
            offered = data;
            return offered;
        } catch {
            if (permitted()) failedAt = time();
            return null;
        } finally { busy = false; }
    }

    function accept(data) {
        if (!offered || data !== offered) return false;
        offered = null;
        const current = stored();
        const revision = Math.max(active?.data.revision ?? baseline,current?.data.revision ?? baseline);
        if (data.revision <= revision) return false;
        active = {data,checkedAt:time()};
        persist(active);
        return true;
    }

    return {saved:() => active?.data ?? null, check, accept};
}
