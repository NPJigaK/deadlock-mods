// SPDX-License-Identifier: MPL-2.0
// Whole-note, EN -> JA desktop diagnostic. No substitutions in model output.
import { digest, expandShopFragments, meaningHints, planMeaning, relevantTerms } from './stages.mjs';
import { ggufRequest, guidance } from './translate.js';

// Trial verb hints only. No inferred meaning for a name or abbreviation.
const actions = [
    {source:'buy', target:'買う'},
    {source:'sell', target:'売る'},
    {source:'sold', target:'売却'},
    {source:'selling', target:'売却'},
    {source:'replace', target:'入れ替える'},
    {source:'swap', target:'入れ替える'},
    {source:'skip', target:'見送る'},
];
const contractions = new Map([
    ["don't", 'do not'], ["doesn't", 'does not'], ["didn't", 'did not'],
    ["can't", 'cannot'], ["won't", 'will not'], ["shouldn't", 'should not'],
    ["isn't", 'is not'], ["aren't", 'are not'], ["haven't", 'have not'],
    ["hasn't", 'has not'], ["wouldn't", 'would not'],
]);

export function expandTrade(text) {
    const expanded = text.replace(/\b(?:[a-z]+n['’]t|dont|doesnt|didnt|shouldnt)\b(?!['’]\w)/giu, word => {
        const phrase = contractions.get(word.toLowerCase().replace(/n['’]?t$/, "n't"));
        if (!phrase) return word;
        return /^[A-Z]/.test(word) ? phrase[0].toUpperCase() + phrase.slice(1) : phrase;
    });
    // Only complete leading commands and passive shop fragments. Never
    // swap the order of objects, guess a referent of "they" or move a clause.
    return expanded
        .replace(/^(\s*)can be sold(?=\s+(?:if|when|once|later|after|before)\b|[.!]|$)/i,
            '$1You can sell this item')
        .replace(/^(\s*)can (sell|buy)(?= (?:if|when|once|later|early|in late game|after|before)\b)/i,
            '$1You can $2 this item')
        .replace(/^(\s*)(try to )?buy last(?= (?:unless|if|when)\b|[.!]|$)/i,
            '$1$2buy this item last')
        .replace(/^(\s*)only buy this(?: one)? (after|if|when)\b/i,
            '$1Buy this item only $2')
        .replace(/^(\s*)(only |do not |never )?(buy|sell)(?: this)?(?= (?:if|unless|when|once|before|after|only if)\b)/i,
            '$1$2$3 this item')
        .replace(/^(\s*)sell ([^.!?\n]{1,60}?) to buy this(?=[.!]?\s*$)/i,
            '$1Sell $2 in order to buy this item')
        .replace(/^(\s*)replace this or (?=[\p{L}\p{N} \u2019'-]{1,40} with )/iu,
            '$1Replace either this item or ');
}

const numberWords = ['zero','one','two','three','four','five','six','seven','eight','nine','ten'];
const singular = {items:'item', enemies:'enemy', allies:'ally', slots:'slot', teammates:'teammate'};

// A separate follow-up. Use count arithmetic only for discrete nouns.
// Target names are a reviewed English list, independent of UI translations.
export function expandBounds(text, destinations) {
    const counts = text.replace(
        /\b(more|fewer) than ([2-9]|[1-9]\d|two|three|four|five|six|seven|eight|nine|ten) ((?:other|open|empty|free|nearby) )?(items|enemies|allies|slots|teammates)\b/gi,
        (whole, comparison, value, other, unit, index) => {
            if (/\b(?:no|not|never|average of) +$/i.test(text.slice(0,index)) ||
                /^\s*(?:\/|(?:per|on average)\b)/i.test(text.slice(index+whole.length))) return whole;
            const n = Number(value) || numberWords.indexOf(value.toLowerCase());
            const more = comparison.toLowerCase() === 'more';
            const limit = more ? n+1 : n-1;
            return (more ? 'at least ' : 'at most ') + limit + ' ' + (other || '') +
                (limit === 1 ? singular[unit.toLowerCase()] : unit);
        });
    // A price, unknown name or unfinished alternative is insufficient evidence.
    const pronoun = name => /^(?:this|this item|it)$/.test(name);
    return counts.replace(/\b(sell)( [^\n.,!?;()]{1,40}?)? for (?=([^\n.,!?;()]{1,90})(?:[.,!?;()]|\n|$))/gi,
        (phrase, sell, object, tail) => {
            const sold = object?.trim().toLowerCase();
            if (sold && !pronoun(sold) && !destinations.has(sold)) return phrase;
            const target = tail.trim().toLowerCase().split(/ (?:before|after|on|while|when|if) /,1)[0]
                .replace(/ later$/,'');
            // A deictic destination needs a named source to distinguish the two.
            if (!target.split(' or ').every(name => name !== sold && (destinations.has(name) ||
                    (pronoun(name) && destinations.has(sold)) || /^another (?:active )?t[1-4]$/.test(name)))) {
                return phrase;
            }
            return sell + (object || ' this item') + ' to get ';
        });
}

export function planTrade(notes, model, baseTerms, items = [], targets = null) {
    if (targets !== null && (!Array.isArray(targets) || targets.some(t => typeof t !== 'string' || !t.trim()))) {
        throw Error('Expected an array of English sale destinations');
    }
    const destinations = targets && new Set(targets.map(name => name.trim().toLowerCase()));
    const prior = planMeaning(notes, model, baseTerms, items);
    const requests = [prior.requests[0]];
    const ids = new Map();
    const cases = notes.map((text, i) => {
        const [a, , , , e] = prior.study.cases[i].calls;
        const base = expandShopFragments(text, items);
        const normalized = destinations ? expandBounds(base, destinations) : expandTrade(base);
        const terms = relevantTerms(text, baseTerms).concat(meaningHints(text, items));
        const build = (source, hints) => ggufRequest(model.prompt, source, guidance('context'),
            hints ? terms.concat(relevantTerms(source, actions)) : terms);
        const variants = destinations ? [prior.requests[e - 1], build(normalized, false)] : [
            prior.requests[a - 1], prior.requests[e - 1],
            build(normalized, false), build(base, true), build(normalized, true),
        ];
        const calls = [];
        for (let j = 0; j < variants.length; j++) {
            const col = (i + j) % variants.length;
            const key = JSON.stringify(variants[col]);
            if (!ids.has(key)) ids.set(key, requests.push(variants[col]));
            calls[col] = ids.get(key);
        }
        return {text, calls, normalized};
    });
    return {requests, study:{columns:destinations ? ['E','B'] : ['A','E','N','H','T'], warmup:1, cases,
        ...(destinations ? {targetsSha256:digest(targets)} : {actionsSha256:digest(actions)}),
        glossarySha256:digest(baseTerms), itemsSha256:digest(items), requestSha256:requests.map(digest)}};
}

// Missing words can flag a bad translation. Their presence cannot establish
// argument order, the scope of a negative, or even that a decision was translated.
const checks = [
    ['sale', /\b(?:sell|selling|sold)\b/i, /売|手放/],
    ['purchase', /\b(?:buy|buying|bought)\b/i, /買|購入|取得|入手|取[るられっり]|手に入/],
    ['exchange', /\b(?:swap|swapping|replace|replacing)\b/i, /交換|転換|[代替換変]え|入れ替|代わり|スワップ/],
    ['negative', /\b(?:not|never|cannot|[a-z]+n['’]t|dont|doesnt|didnt|shouldnt)\b/i,
        /な[いくけか]|ません|ず|ぬ|禁|ダメ|だめ|不要|不可|見送|控え|[うる]な(?:[。！!、\s]|$)|除[きく]|以外/],
    ['exception', /\bunless\b/i, /限り|除|以外|別|な[いくけか]|ません|ず|場合はやめ/],
];

export function checkTrade(plan, rows) {
    return plan.study.cases.map(({text, calls}) => calls.map(id => {
        const row = rows[id-1];
        if (row?.id !== id || row.finish !== 'stop' || !row.result?.trim()) return ['incomplete'];
        return checks.filter(([,source, target]) => source.test(text) && !target.test(row.result))
            .map(([name]) => name);
    }));
}
