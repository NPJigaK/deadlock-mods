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
