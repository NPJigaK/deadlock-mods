// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createDictionaryFeed, DICTIONARY_URL} from './dictionary.mjs';

const hour = 60 * 60 * 1000;
const dictionary = (revision = 2) => ({schema:1,revision,aliases:[],terms:[{
    source:'fire rate',target:'ja',translation:'発射速度',example:'Prefer fire rate here.'
}],slang:[]});
const idle = {idle:() => true};

function response(body = JSON.stringify(dictionary()), options = {}) {
    const {url = DICTIONARY_URL,redirected = false,status = 200,
        headers = {'Content-Type':'text/plain; charset=utf-8'}} = options;
    const result = new Response(body,{status,headers});
    Object.defineProperties(result,{url:{value:url},redirected:{value:redirected}});
    return result;
}

function fixture() {
    const values = new Map();
    let current = 10 * hour, requests = 0, writes = 0;
    let reply = () => response();
    const storage = {
        getItem:key => values.get(key) ?? null,
        setItem(key,value) { ++writes; values.set(key,value); },
    };
    function open(overrides = {}) {
        return createDictionaryFeed({storage, now:() => current, async fetcher(url,init) {
            ++requests;
            assert.equal(url,'https://raw.githubusercontent.com/NPJigaK/deadlock-mods/main/modules/build-translator/distribution/dictionary-v1.json');
            assert.equal(init.method,'GET');
            assert.equal(init.credentials,'omit');
            assert.equal(init.redirect,'error');
            assert.equal(init.referrerPolicy,'no-referrer');
            assert.equal(init.referrer,'');
            assert.equal(init.cache,'no-store');
            return reply(init);
        }, ...overrides});
    }
    return {values,storage,open,
        advance(ms) { current += ms; },
        at(ms) { current = ms; },
        reply(fn) { reply = fn; },
        get requests() { return requests; },
        get writes() { return writes; },
    };
}

test('only a checked and HUD-accepted snapshot is persisted, once, in one key', async () => {
    const f = fixture(), feed = f.open();
    assert.equal(feed.saved(),null);
    assert.equal(await feed.check({idle:() => false}),null);
    assert.equal(f.requests,0);
    const candidate = await feed.check(idle);
    assert.deepEqual(candidate,dictionary());
    assert.equal(feed.saved(),null);
    assert.equal(f.writes,0);
    assert.throws(() => { candidate.terms[0].translation = 'changed'; },TypeError);
    assert.equal(feed.accept(dictionary()),false);
    assert.equal(await feed.check(idle),null);
    assert.equal(f.requests,1);
    assert.equal(feed.accept(candidate),true);
    assert.equal(feed.accept(candidate),false);
    assert.equal(f.writes,1);
    assert.equal(f.values.size,1);
    assert.deepEqual(f.open().saved(),dictionary());

    // A successful fetch whose HUD acknowledgement never arrives provides no
    // cross-restart throttle and no durable data.
    f.advance(6 * hour);
    f.reply(() => response(JSON.stringify(dictionary(3))));
    assert.equal((await f.open().check(idle)).revision,3);
    assert.equal(f.writes,1);
    assert.equal((await f.open().check(idle)).revision,3);
});

test('an identical verified revision refreshes the six-hour throttle on restart',async () => {
    const f = fixture(), first = f.open();
    assert.ok(first.accept(await first.check(idle)));
    f.advance(6 * hour - 1);
    assert.equal(await f.open().check(idle),null);
    assert.equal(f.requests,1);
    f.advance(1);
    const {schema,revision,aliases,terms,slang} = dictionary();
    f.reply(() => response(JSON.stringify({terms,slang,aliases,revision,schema})));
    assert.equal(await f.open().check(idle),null);
    assert.equal(f.requests,2);
    assert.equal(f.writes,2);
    f.advance(6 * hour - 1);
    assert.equal(await f.open().check(idle),null);
    assert.equal(f.requests,2);
    f.advance(1);
    assert.equal(await f.open().check(idle),null);
    assert.equal(f.requests,3);
});

test('baseline, downgrades, altered identical revisions and duplicates cannot replace a snapshot',async () => {
    const f = fixture(), initial = f.open();
    f.reply(() => response(JSON.stringify(dictionary(1))));
    assert.equal(await initial.check(idle),null);
    assert.equal(await initial.check(idle),null);
    assert.equal(initial.saved(),null);
    assert.equal(f.requests,1);
    assert.equal(f.writes,0);

    const feed = f.open();
    f.reply(() => response(JSON.stringify(dictionary(3))));
    assert.ok(feed.accept(await feed.check(idle)));
    f.advance(6 * hour);
    const next = f.open();
    f.reply(() => response(JSON.stringify(dictionary(2))));
    assert.equal(await next.check(idle),null);
    f.advance(60 * 1000);
    const altered = dictionary(3);
    altered.terms[0].translation = '連射速度';
    f.reply(() => response(JSON.stringify(altered)));
    assert.equal(await next.check(idle),null);
    f.advance(60 * 1000);
    const duplicate = dictionary(4);
    duplicate.terms.push(duplicate.terms[0]);
    f.reply(() => response(JSON.stringify(duplicate)));
    assert.equal(await next.check(idle),null);
    assert.equal(f.writes,1);
    assert.deepEqual(next.saved(),dictionary(3));
    assert.deepEqual(f.open().saved(),dictionary(3));
    f.advance(60 * 1000);
    f.reply(() => response(JSON.stringify(dictionary(4))));
    assert.ok(next.accept(await next.check(idle)));
    assert.deepEqual(f.open().saved(),dictionary(4));
});

test('rejects invalid endpoint, response, MIME, encoding, length and payload while allowing retry',async () => {
    const f = fixture(), feed = f.open();
    const valid = JSON.stringify(dictionary());
    for (const reply of [
        () => response(valid,{url:'https://example.invalid/dictionary.json'}),
        () => response(valid,{redirected:true}),
        () => response(valid,{status:206}),
        () => response(valid,{status:404}),
        () => response(valid,{headers:{'Content-Type':'text/html'}}),
        () => response(valid,{headers:{'Content-Type':'text/plain','Content-Length':'32769'}}),
        () => response(valid,{headers:{'Content-Type':'text/plain','Content-Length':'invalid'}}),
        () => response(null),
        () => response(new Uint8Array([0xff,0xfe])),
        () => response(valid.slice(0,-1)),
        () => response(JSON.stringify({...dictionary(),schema:0})),
        () => { throw Error('network'); },
    ]) {
        f.reply(reply);
        assert.equal(await feed.check(idle),null);
        const requested = f.requests;
        assert.equal(await feed.check(idle),null);
        assert.equal(f.requests,requested);
        assert.equal(feed.saved(),null);
        assert.equal(f.writes,0);
        f.advance(60 * 1000);
    }
    f.reply(() => response(valid,{headers:{'Content-Type':'application/json'}}));
    assert.ok(feed.accept(await feed.check(idle)));
});

test('stream byte cap applies without Content-Length and cancels a large body',async () => {
    const f = fixture(), feed = f.open();
    let canceled = false;
    f.reply(() => response(new ReadableStream({
        start(controller) {
            controller.enqueue(new Uint8Array(17000).fill(32));
            controller.enqueue(new Uint8Array(17000).fill(32));
        },
        cancel() { canceled = true; }
    })));
    assert.equal(await feed.check(idle),null);
    assert.ok(canceled);
    assert.equal(feed.saved(),null);
    f.advance(60 * 1000);
    const body = Buffer.from(JSON.stringify(dictionary()));
    const padded = Buffer.concat([body,Buffer.alloc(32768-body.length,32)]);
    f.reply(() => response(new ReadableStream({start(controller) {
        // Decode a non-ASCII translation across stream chunk boundaries.
        const split = body.indexOf(Buffer.from('発')) + 1;
        controller.enqueue(padded.subarray(0,split));
        controller.enqueue(padded.subarray(split));
        controller.close();
    }})));
    assert.ok(feed.accept(await feed.check(idle)));
});

test('an aborted or revoked grant leaves the check available for a new idle grant',async () => {
    const f = fixture(), feed = f.open(), abort = new AbortController();
    let canceled = false;
    f.reply(init => {
        assert.equal(init.signal,abort.signal);
        return response(new ReadableStream({
            start(controller) { controller.enqueue(new Uint8Array(32).fill(32)); },
            cancel() { canceled = true; }
        }));
    });
    const waiting = feed.check({...idle,signal:abort.signal});
    assert.equal(await feed.check(idle),null);
    assert.equal(f.requests,1);
    await new Promise(resolve => setImmediate(resolve));
    abort.abort();
    assert.equal(await waiting,null);
    assert.ok(canceled);
    assert.equal(f.writes,0);

    let permission = true;
    f.reply(() => {
        permission = false;
        return response();
    });
    assert.equal(await feed.check({idle:() => permission}),null);
    f.reply(() => response());
    assert.ok(feed.accept(await feed.check(idle)));
    assert.equal(f.requests,3);
});

test('a backward or invalid clock cannot suppress an otherwise permitted check',async () => {
    const f = fixture(), feed = f.open();
    assert.ok(feed.accept(await feed.check(idle)));
    f.at(hour);
    f.reply(() => response(JSON.stringify(dictionary(3))));
    assert.equal((await f.open().check(idle)).revision,3);
    assert.equal((await f.open({now:() => NaN}).check(idle)).revision,3);

    f.advance(6 * hour);
    const fresh = f.open();
    f.reply(() => { throw Error('network'); });
    assert.equal(await fresh.check(idle),null);
    f.at(hour);
    f.reply(() => response(JSON.stringify(dictionary(3))));
    assert.equal((await fresh.check(idle)).revision,3);
});

test('corrupt stored data is ignored and quota failure preserves the last durable snapshot',async () => {
    const f = fixture(), feed = f.open();
    assert.ok(feed.accept(await feed.check(idle)));
    const key = [...f.values.keys()][0];
    const record = JSON.parse(f.values.get(key));
    f.values.set(key,'{');
    assert.equal(f.open().saved(),null);
    const invalid = {...record,data:{...dictionary(),revision:-1}};
    f.values.set(key,JSON.stringify(invalid));
    assert.equal(f.open().saved(),null);
    f.values.set(key,JSON.stringify(record));
    f.advance(6 * hour);
    f.reply(() => response(JSON.stringify(dictionary(3))));
    const limited = f.open({storage:{getItem:f.storage.getItem,setItem() { throw Error('quota'); }}});
    assert.ok(limited.accept(await limited.check(idle)));
    assert.deepEqual(limited.saved(),dictionary(3));
    assert.deepEqual(f.open().saved(),dictionary());
    const unavailable = f.open({storage:null});
    assert.ok(unavailable.accept(await unavailable.check(idle)));
    assert.deepEqual(unavailable.saved(),dictionary(3));
});

test('a stale candidate cannot overwrite a more recent durable snapshot',async () => {
    const f = fixture(), first = f.open();
    const oldCandidate = await first.check(idle);
    const second = f.open();
    f.reply(() => response(JSON.stringify(dictionary(3))));
    assert.ok(second.accept(await second.check(idle)));
    assert.equal(first.accept(oldCandidate),false);
    assert.deepEqual(f.open().saved(),dictionary(3));
    assert.equal(f.writes,1);
});
