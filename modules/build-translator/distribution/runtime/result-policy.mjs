// SPDX-License-Identifier: MPL-2.0

const maxLength = 1600;
// Preserve tabs, line breaks and valid surrogate pairs. Reject controls that
// can corrupt display, lone surrogates and replacement/noncharacter sentinels.
const brokenText = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202D\u202E\uFFFD]|\p{Cs}|\p{Noncharacter_Code_Point}/u;
const invisibleText = /^[\s\p{Default_Ignorable_Code_Point}]*$/u;
const modelMarker = /<\||\|>|<\/?(?:s|think)>|\[\/?INST\]|<<\/?SYS>>/i;

const backgroundHeading = /^(?:background information|背景情報)$/i;
const sourceHeading = /^(?:source text|ソーステキスト|原文)$/i;
const promptLines = [
    /(?:^|[.!?]\s+)(?:please\s+)?translate the following (?:text|note) into\s+\p{L}/iu,
    /(?:^|[.!?]\s+)(?:(?:return|output) only|(?:note that you should )?only output) (?:the )?(?:translation|translated (?:result|text))(?=\s|[.!:]|$)/i,
    /^(?:reference the following translations|previous text for context only|shop labels \(context only, do not translate these labels\))(?=\s*[:.]|$)/i,
    /(?:^|[.!?]\s+)(?:these are (?:player-written )?item purchase tips (?:for a multiplayer game|in a competitive team video game)|preserve every name, number, condition, exception and negation|you are a translator)(?=\.|$)/i,
    /(?:^|[。!?]\s*)(?:背景情報を考慮し(?:て)?、)?(?:以下の|次の)(?:テキスト|文章|文|原文|メモ)を\s*(?:自然な)?日本語に翻訳/u,
    /(?:^|[。!?]\s*)(?:翻訳結果|翻訳文|訳文|翻訳)(?:のみ|だけ)を\s*(?:出力|返)/u,
    /^(?:以下|次)の(?:翻訳|訳語)を(?:参照|参考に)/u,
    /^(?:请将以下文本翻译[为成]日语|只输出译文,\s*不要有任何额外说明)/u,
    // The glossary's raw entry format. Require a Japanese target so a normal
    // explanation such as "more spirit translates to more damage" can pass.
    /^[a-z][a-z0-9 '’-]{0,63} translates to (?=[^。.!?]*[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}])[^。.!?]+[。.]?$/iu,
];

function echoesPrompt(text) {
    let hasBackground = false;
    // Normalize compatibility forms for recognition only. Preserve the
    // model's original wording and formatting in the returned text.
    for (const raw of text.split(/\r\n?|[\n\u2028\u2029]/u)) {
        const line = raw.trim().normalize('NFKC');
        const heading = line.replace(/^#{1,6}\s+/, '').replace(/\s*:.*$/, '')
            .replace(/^\[(.*)\]$|^【(.*)】$|^\*\*(.*)\*\*$/, '$1$2$3').trim();
        if (sourceHeading.test(heading) && hasBackground) return true;
        if (backgroundHeading.test(heading)) hasBackground = true;
        if (modelMarker.test(line) || promptLines.some(pattern => pattern.test(line))) return true;
    }
    return false;
}

export function acceptedText(text, finish) {
    if (finish !== 'stop' || typeof text !== 'string' || text.length > maxLength || brokenText.test(text)) {
        return null;
    }
    const result = text.trim();
    if (invisibleText.test(result) || echoesPrompt(result)) return null;
    return result;
}

// A missing keyword alone is insufficient evidence of a bad translation.
// Limit this check to direct English shopping commands with an explicit,
// contradictory Japanese action. Leave complex advice and synonyms alone.
const simpleCommand = /^(?:please\s+)?(?:(do not|don['’]?t|never)\s+)?(buy|sell|replace|swap)(?:\s+([^.!?;,\r\n]+))?[.!?]?$/i;
const complexCommand = /\b(?:and|or|if|unless|when|until|while|before|after|except|only|but|without|not|never|cannot|buy|sell|replace|swap)\b/i;
const japaneseComplex = /[、,;；\r\n]|(?:ただし|場合|なら|たら|ければ|限り|以外|除|ので|ため|代わり|よりも|ではなく|わけでは|必要|可能|べき)/u;
const japaneseNegative = /ない|なく|なけ|ません|ず|ぬ|禁止|不要|不可|ダメ|だめ|控え|見送|やめ|[うる]な(?:[。！!]|$)/u;
const actions = {
    buy: {positive:/(?:買(?:う|え|おう|って(?:ください)?|いましょう|います)|購入(?:する|しよう|しましょう|して(?:ください)?|せよ)?)(?:[。！!]|$)/u,
        negative:/(?:買(?:わない(?:で(?:ください)?)?|うな|いません)|購入(?:しない(?:で(?:ください)?)?|するな|しません|禁止))(?:[。！!]|$)/u},
    sell: {positive:/(?:売(?:る|れ|ろ|ろう|って(?:ください)?|りましょう|ります)|売却(?:する|しよう|しましょう|して(?:ください)?|せよ)?)(?:[。！!]|$)/u,
        negative:/(?:売(?:らない(?:で(?:ください)?)?|るな|りません)|売却(?:しない(?:で(?:ください)?)?|するな|しません|禁止))(?:[。！!]|$)/u},
    exchange: {positive:/(?:交換|入れ替え|置き換え)(?:る|する|よう|しよう|て(?:ください)?|して(?:ください)?)?(?:[。！!]|$)/u,
        negative:/(?:交換(?:しない(?:で)?|するな)|(?:入れ替え|置き換え)(?:ない(?:で)?|るな))(?:[。！!]|$)/u},
};

function reversedExchange(verb, object, text) {
    // Only compare explicit directional wording and recognizable names in the
    // output. A symmetric swap or a translated/ambiguous name proves nothing.
    const pair = verb === 'replace' ? object.split(/\s+with\s+/i) : object.split(/\s+for\s+/i);
    if (pair.length !== 2 || pair.some(name => !/^[A-Za-z0-9][A-Za-z0-9 _-]{0,39}$/.test(name) ||
        /^(?:this(?: item)?|it|that(?: item)?)$/i.test(name))) return false;
    const [away, incoming] = pair.map(name => name.toLowerCase());
    if (away === incoming || away.includes(incoming) || incoming.includes(away)) return false;
    const normalized = text.toLowerCase().replace(/\s+/gu, '');
    const reversed = /(?:を|から)/u;
    const boundary = normalized.match(reversed);
    return !!boundary && normalized.slice(0,boundary.index) === incoming.replace(/\s+/gu,'') &&
        normalized.slice(boundary.index + boundary[0].length).startsWith(away.replace(/\s+/gu,'') + 'に') &&
        /に(?:交換|置き換え|入れ替え|変更)/u.test(normalized);
}

export function contradictoryAdvice(source, target, text) {
    // The HUD may already have resolved an item to its Japanese shop label.
    // Approved vocabulary can introduce kana and kanji into an English
    // command before inference. The leading verb still has to match exactly.
    if (target !== 'Japanese' || !/^[\x20-\x7E’\u3000\u3040-\u30FF\u3400-\u9fff]+$/.test(source.trim())) return false;
    const match = simpleCommand.exec(source.trim());
    if (!match || complexCommand.test(match[3]) || japaneseComplex.test(text)) return false;
    const [, negative, rawVerb, object = ''] = match;
    const verb = rawVerb.toLowerCase();
    const action = actions[verb] ?? actions.exchange;
    if (negative) return !japaneseNegative.test(text) && action.positive.test(text);
    if (action.negative.test(text)) return true;
    if (japaneseNegative.test(text)) return false;
    if (verb === 'replace' || verb === 'swap') return reversedExchange(verb,object,text);
    // A purchase and sale mentioned together can be a legitimate exchange.
    if (/\b(?:for|to)\b/i.test(object) || /(?:交換|入れ替|買い替|置き換|手放|代替)/u.test(text)) return false;
    return verb === 'sell' ? !/売/u.test(text) && actions.buy.positive.test(text) :
        !/(?:買|購入|取得|入手)/u.test(text) && actions.sell.positive.test(text);
}
