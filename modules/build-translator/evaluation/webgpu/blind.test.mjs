import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const local = join(import.meta.dirname, '.local');
mkdirSync(local, { recursive: true });
const temp = mkdtempSync(join(local, 'blind-test-'));
const file = name => join(temp, name);
const put = (name, data) => writeFileSync(file(name), JSON.stringify(data));
const load = name => JSON.parse(readFileSync(file(name), 'utf8'));
const make = name => spawnSync(process.execPath, [join(import.meta.dirname, 'blind.mjs'),
    file('notes.json'), file('a.json'), file('b.json'), file(name)], { encoding: 'utf8' });
const notes = ['</script><img src=x onerror=alert(1)>', 'One', 'Two', 'Three'];
const inputSha256 = createHash('sha256').update(JSON.stringify(notes)).digest('hex');
const sample = id => ({id, inputSha256, revision:'secret-revision', mode:'advice',
    inferenceComplete:true, rows:notes.map((note, i) => ({
        id:i+1, result:note + (id === 'hidden-left' ? ' 左' : ' 右'), finish:'stop', ms:7654321,
    }))});
let browser;
try {
    put('notes.json', notes);
    put('a.json', sample('hidden-left'));
    const b = sample('hidden-right');
    for (const change of [{inputSha256:'wrong'}, {inferenceComplete:false}, {mode:'plain'},
        {id:'hidden-left'}, {rows:b.rows.slice(1)}, {rows:b.rows.toReversed()}]) {
        put('b.json', {...b, ...change});
        assert.notEqual(make('bad').status, 0);
    }
    put('b.json', b);
    const made = make('ok');
    assert.equal(made.status, 0, made.stderr);
    assert.notEqual(make('ok').status, 0);
    const html = readFileSync(file('ok/review.html'), 'utf8');
    assert.doesNotMatch(html, /hidden-left|hidden-right|secret-revision|7654321|<img src/);
    const { assignment } = load('ok/key.json');
    assert.deepEqual(assignment.map(a => a.sourceRow).sort(), [1,2,3,4]);
    assert.deepEqual(assignment.map(a => a.a).sort(), [0,0,1,1]);
    browser = await chromium.launch({ channel:'chrome', headless:true });
    for (const width of [390, 1280]) {
        const page = await browser.newPage({ viewport: {width, height:900} });
        page.setDefaultTimeout(4000);
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        page.on('request', r => { if (!r.url().startsWith('file:')) errors.push('external request'); });
        await page.goto(pathToFileURL(file('ok/review.html')).href);
        assert.equal(await page.locator('#result').isVisible(), false);
        for (const [i, {sourceRow, a}] of assignment.entries()) {
            const note = notes[sourceRow-1];
            assert.equal(await page.textContent('#original'), note);
            assert.equal(await page.textContent('#a'), note + (a ? ' 右' : ' 左'));
            assert.equal(await page.textContent('#b'), note + (a ? ' 左' : ' 右'));
            await page.locator('#choices button').nth(i).click();
            if (!i) await page.fill('#why', 'test');
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
            await page.click('#next');
        }
        assert.equal(await page.locator('#result').isVisible(), true);
        const download = page.waitForEvent('download');
        await page.click('#download');
        const reply = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
        assert.equal(reply.id, load('ok/key.json').id);
        assert.deepEqual(reply.votes.map(v => v.choice), ['A','B','どちらも使える','どちらも使えない']);
        await page.reload();
        assert.equal(await page.inputValue('#why'), 'test');
        assert.deepEqual(errors, []);
        await page.close();
    }
    console.log('Blind comparison checks passed.');
} finally {
    await browser?.close();
    rmSync(temp, {recursive:true, force:true});
}
