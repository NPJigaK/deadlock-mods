import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const id = 'fixture-context-review';
const cards = [
    {note: 'Skip this if someone else already bought it.', item: '架空の護符', base: '味方がすでに買っていたら、これは見送る。'},
    {
        note: '</script><img src="https://example.invalid/test"> ' + 'x'.repeat(180),
        item: '<b>架空の靴</b>',
        base: '落ち着いてから買う。<img src="https://example.invalid/test">',
    },
];
const template = readFileSync(join(import.meta.dirname, 'context-review.html'), 'utf8');
const marker = '/*REVIEW_DATA*/null';
assert.equal(template.split(marker).length, 2);
const html = template.replace(marker, () => JSON.stringify({id, cards}).replaceAll('<', '\\u003c'));
const temporary = mkdtempSync(join(tmpdir(), 'build-translator-context-review-'));
const file = join(temporary, 'review.html');

async function checkCard(page, n, revealed, answered = false) {
    assert.equal(await page.locator('#original').textContent(), answered ? cards[n].note : '');
    assert.equal(await page.locator('#source').isVisible(), answered);
    assert.equal(await page.locator('#translation').textContent(), cards[n].base);
    assert.equal(await page.locator('#item').textContent(), revealed ? cards[n].item : '');
    assert.equal(await page.locator('#item').isVisible(), revealed);
    assert.equal(await page.locator('#after').isVisible(), revealed);
    assert.equal(await page.locator('#before').isVisible(), !revealed);
    assert.equal(await page.locator('img, #item b').count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
}

let browser;
try {
    writeFileSync(file, html);
    browser = await chromium.launch({channel: 'chrome', headless: true, args: ['--disable-gpu']});
    for (const width of [390, 1280]) {
        const page = await browser.newPage({viewport: {width, height: 850}, offline: true});
        page.setDefaultTimeout(4000);
        const errors = [];
        page.on('pageerror', err => errors.push(err.message));
        page.on('request', req => { if (!req.url().startsWith('file:')) errors.push('external request'); });
        await page.goto(pathToFileURL(file).href);
        await checkCard(page, 0, false);
        assert.equal(await page.locator('#result').isVisible(), false);

        await page.click('#before [data-choice="unclear"]');
        await checkCard(page, 0, true);
        assert.match(await page.locator('#locked').textContent(), /「分かりにくい」/);
        assert.equal(await page.locator('#memo').isVisible(), false);
        await page.click('#next');
        await checkCard(page, 1, false);
        await page.click('#prev');
        await checkCard(page, 0, true);
        await page.reload();
        await checkCard(page, 0, true);
        assert.match(await page.locator('#locked').textContent(), /「分かりにくい」/);
        await page.locator('#before [data-choice="clear"]').evaluate(button => button.click());
        assert.match(await page.locator('#locked').textContent(), /「分かりにくい」/);

        await page.click('#after [data-choice="clear"]');
        await checkCard(page, 0, true, true);
        assert.equal(await page.getAttribute('#after [data-choice="clear"]', 'aria-pressed'), 'true');
        assert.equal(await page.locator('#after [data-choice="unclear"]').isDisabled(), true);
        await page.fill('#why', '対象が分かった。');
        assert.equal(await page.locator('#result').isVisible(), false);
        await page.click('#next');
        await checkCard(page, 1, false);
        await page.click('#before [data-choice="clear"]');
        await checkCard(page, 1, true);
        await page.click('#after [data-choice="unclear"]');
        await checkCard(page, 1, true, true);
        assert.equal(await page.locator('#result').isVisible(), true);
        assert.match(await page.locator('#totals').textContent(), /補足だけで 1 問、アイテム名つきで 1 問。.*△→○ が 1 問、○→△ が 1 問/);
        const summary = '回答 fixture-（○ 分かる / △ 分かりにくい）\n1 △→○　対象が分かった。\n2 ○→△';
        assert.equal(await page.inputValue('#summary'), summary);
        await page.evaluate(() => {
            Object.defineProperty(navigator, 'clipboard', {value: {
                async writeText(value) { window.copiedText = value; },
            }});
        });
        await page.click('#copy');
        assert.equal(await page.evaluate(() => window.copiedText), summary);
        assert.equal(await page.locator('#status').textContent(), 'コピーしました');

        const saved = page.waitForEvent('download');
        await page.click('#download');
        const download = await saved;
        assert.equal(download.suggestedFilename(), 'context-answers-fixture-.json');
        assert.deepEqual(JSON.parse(readFileSync(await download.path(), 'utf8')), {id, votes: [
            {before: 'unclear', after: 'clear', reason: '対象が分かった。'},
            {before: 'clear', after: 'unclear', reason: ''},
        ]});
        await page.reload();
        await checkCard(page, 0, true, true);
        assert.equal(await page.inputValue('#why'), '対象が分かった。');
        assert.equal(await page.inputValue('#summary'), summary);
        assert.deepEqual(errors, []);
        await page.close();
    }

    const page = await browser.newPage({offline: true});
    await page.addInitScript(() => {
        Storage.prototype.setItem = () => { throw new Error('Fixture storage unavailable'); };
        Object.defineProperty(navigator, 'clipboard', {value: {
            async writeText() { throw new Error('Fixture clipboard unavailable'); },
        }});
    });
    await page.goto(pathToFileURL(file).href);
    await page.click('#before [data-choice="clear"]');
    await checkCard(page, 0, true);
    assert.match(await page.locator('#save').textContent(), /途中経過を保存できません/);
    await page.click('#after [data-choice="clear"]');
    await page.click('#next');
    await page.click('#before [data-choice="clear"]');
    await page.click('#after [data-choice="clear"]');
    await page.click('#copy');
    assert.match(await page.locator('#status').textContent(), /選択した回答をコピー/);
    assert.equal(await page.locator('#summary').evaluate(el => el.selectionEnd),
        (await page.inputValue('#summary')).length);
    console.log('Context review checks passed.');
} finally {
    await browser?.close();
    rmSync(temporary, {recursive: true, force: true});
}
