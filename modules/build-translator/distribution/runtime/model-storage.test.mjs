// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {openModelStorage,verifiedModel,modelBucket,inactivityMs} from './model-storage.js';

const data = Buffer.from('Authored bytes for a storage check');
const spec = {bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')};
const fileName = spec.sha256 + '.gguf';
const marker = spec.sha256 + '.verified';
const notFound = () => new DOMException('Missing','NotFoundError');

function fixture() {
    const files = new Map();
    let expires, modified = 1, opens = 0, downloads = 0, now = 1000;
    const root = {
        async getFileHandle(name,{create = false} = {}) {
            if (!files.has(name)) {
                if (!create) throw notFound();
                files.set(name,new File([],name,{lastModified:++modified}));
            }
            return {
                async getFile() { return files.get(name); },
                async createWritable() {
                    const parts = [];
                    return new WritableStream({
                        write(value) { parts.push(value); },
                        close() { files.set(name,new File(parts,name,{lastModified:++modified})); },
                    });
                },
            };
        },
        async removeEntry(name) { if (!files.delete(name)) throw notFound(); },
    };
    const bucket = {
        async expires() { return expires; }, async setExpires(value) { expires = value; },
        async getDirectory() { return root; }, async estimate() { return {usage:0,quota:1000}; },
    };
    const buckets = {async open(name) { assert.equal(name,modelBucket); ++opens; return bucket; }};
    const controller = new AbortController();
    const options = {
        signal:controller.signal, permitted() { controller.signal.throwIfAborted(); }, phase() {},
        async fetchModel(url,init) {
            assert.equal(url,'https://example.invalid/model.gguf');
            assert.equal(init.credentials,'omit');
            assert.equal(init.cache,'no-store');
            assert.equal(init.referrerPolicy,'no-referrer');
            ++downloads;
            return new Response(data);
        },
        async newHasher() {
            const hash = createHash('sha256');
            return {init() {}, update:chunk => hash.update(chunk), digest:() => hash.digest('hex')};
        },
    };
    return {files,bucket,controller,options, get downloads() { return downloads; }, get opens() { return opens; },
        advance(ms) { now += ms; },
        async open() { return openModelStorage(buckets,() => now); },
        async verify(storage,overrides = {}) {
            return verifiedModel(storage,spec,'https://example.invalid/model.gguf',{...options,...overrides});
        },
    };
}

test('verified model occupies one payload and retains its modification time across renewal', async () => {
    const f = fixture();
    const first = await f.open();
    assert.equal(await first.bucket.expires(),1000 + inactivityMs);
    const model = await f.verify(first);
    assert.deepEqual(Buffer.from(await model.arrayBuffer()),data);
    assert.deepEqual([...f.files.keys()],[fileName,marker]);
    assert.equal(f.downloads,1);
    f.advance(1000);
    const returned = await f.open();
    assert.equal(await returned.bucket.expires(),2000 + inactivityMs);
    assert.equal((await f.verify(returned,{retainedOnly:true})).lastModified,model.lastModified);
    assert.equal(f.downloads,1);
    assert.equal(f.opens,2);
});

test('missing verification marker is recreated only after rehashing the existing file', async () => {
    const f = fixture(), storage = await f.open();
    const model = await f.verify(storage);
    f.files.delete(marker);
    await assert.rejects(f.verify(storage,{retainedOnly:true}),/Verified model/);
    assert.equal((await f.verify(storage)).lastModified,model.lastModified);
    assert.equal(f.downloads,1);
    assert.equal(await f.files.get(marker).text(),String(model.lastModified));
});

test('a corrupt file is replaced and a false proof is never installed', async () => {
    const f = fixture(), storage = await f.open();
    f.files.set(fileName,new File([Buffer.alloc(spec.bytes)],fileName,{lastModified:8}));
    await assert.rejects(f.verify(storage,{fetchModel:async () => new Response(Buffer.alloc(spec.bytes))}),/integrity/);
    assert.equal(f.files.has(marker),false);
    assert.equal(f.files.has(fileName),false);
    const model = await f.verify(storage);
    assert.deepEqual(Buffer.from(await model.arrayBuffer()),data);
});

test('aborted streaming and missing bucket do not yield a verified model', async () => {
    const f = fixture(), storage = await f.open();
    await assert.rejects(f.verify(storage,{fetchModel:async () => {
        f.controller.abort();
        return new Response(data);
    }}),{name:'AbortError'});
    assert.equal(f.files.has(marker),false);
    await assert.rejects(openModelStorage(null),/storage unavailable/);
});
