// SPDX-License-Identifier: MPL-2.0
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {runInNewContext} from "node:vm";

// Authored examples only. Supply a small generated-name fixture so the
// precedence tests exercise the same path as the packaged HUD.
function key(name) {
    name = name.toLowerCase().replace(/\s/g, "");
    let a = 2166136261, b = 5381;
    for (const ch of name) {
        a = Math.imul(a ^ ch.charCodeAt(0), 16777619) >>> 0;
        b = (b * 33 + ch.charCodeAt(0)) >>> 0;
    }
    return [name.length, a, b].join(":");
}

const names = {
    [key("Torment Pulse")]: ["item", "upgrade_pulse"],
    [key("Long Range")]: ["item", "upgrade_range"],
    [key("Lady Geist")]: ["hero", "hero_ghost"],
};
const source = ["ui-fields", "official-terms"].map(name =>
    readFileSync(new URL(name + ".js", import.meta.url), "utf8")).join("\n");

function term(source, translation, target = "ja") { return {source, target, translation, scope:"term"}; }
function slang(source, translation, target = "ja") { return {source, target, translation, scope:"slang"}; }

function setup(rows, ui = "ja") {
    const context = {
        BUILD_TRANSLATOR_NAMES: names, rows, translatorGameLanguage: () => ui,
    };
    const {prepareBuildTerms, buildProseRules} = runInNewContext(source +
        "\nbuildProseRules = buildProseMatcher(rows);\n({prepareBuildTerms, buildProseRules})", context);
    const $ = {Localize: token => ({"#upgrade_pulse":"波動", "#upgrade_range":"遠距離装備",
        "#hero_ghost":"幽霊嬢"})[token] || token};
    return {match: buildProseRules, prepare: (text, target = "ja") => prepareBuildTerms($, text, target)};
}

test("target-specific literal matches use case and horizontal spacing, with longest span first", () => {
    const rows = [term("dps", "火力"), slang("for-fun dps", "楽しさ重視の火力系"),
        slang("lowkey for-fun dps", "どちらかというと楽しさ重視の火力系"),
        slang("lowkey for-fundps", "どちらかというと楽しさ重視の火力系"),
        term("fire rate", "発射速度"), term("fire rate", "темп огня", "ru")];
    for (const ordered of [rows, [...rows].reverse()]) {
        const {match} = setup(ordered);
        const note = "Try LOWKEY   FOR-FUN\tDPS, then FIRE　RATE.";
        assert.equal(match(note, "ja").text, "Try どちらかというと楽しさ重視の火力系, then 発射速度.");
        assert.equal(match(note, "ru").text, "Try LOWKEY   FOR-FUN\tDPS, then темп огня.");
        assert.equal(match(note, "en").text, note);
        assert.equal(match("Maybe lowkey for-fundps?", "ja").text, "Maybe どちらかというと楽しさ重視の火力系?");
    }
});

test("phrases require English word boundaries and only registered spellings", () => {
    const {match} = setup([term("fire rate", "発射速度"), slang("for-fun dps", "楽しさ重視の火力系")]);
    for (const note of ["wildfire rate", "fire rates", "fire rate2", "my_fire rate", "fire rate_late",
        "Éfire rate", "fire rateé", "fire.rate", "fire. rate", "fire! rate", "fire; rate", "fire\nrate",
        "fire\u2028rate", "firerate", "fire-rate", "for fundps", "for-fundps", "for fun dps",
        "fire rate’s", "un'fire rate"]) {
        assert.equal(match(note, "ja").text, note, note);
    }
    assert.equal(match("(fire rate) or 'for-fun dps'?", "ja").text, "(発射速度) or '楽しさ重視の火力系'?");
});

test("replacements never recur and leave surrounding direction and negation intact", () => {
    const {prepare} = setup([term("damage per second", "DPS"), term("dps", "秒間火力"),
        slang("for-fun damage", "楽しさ重視の火力系")]);
    const note = "Never buy damage per second; swap DPS for damage per second, but don't sell for-fun damage.";
    const input = prepare(note);
    assert.equal(input.text, "Never buy DPS; swap 秒間火力 for DPS, but don't sell 楽しさ重視の火力系.");
    assert.equal(input.literal, null);
});

test("official identities and their lists win over overlapping prose rules", () => {
    const {prepare} = setup([term("torment pulse", "別名"), term("long range", "射程"),
        term("lady geist", "別人"), term("pulse", "脈拍"), term("fire rate", "発射速度")]);
    const list = prepare("Torment Pulse / Lady Geist");
    assert.equal(list.literal, "波動 / 幽霊嬢");
    assert.equal(list.restore(list.text), list.literal);
    const prose = prepare("Don't buy Torment Pulse for fire rate if Lady Geist is at long range.");
    assert.equal(prose.text, "Don't buy BTI1 for 発射速度 if BTH2 is at 射程.");
    assert.equal(prose.restore("発射速度と射程: BTH2、BTI1"), "発射速度と射程: 幽霊嬢、波動");
    assert.equal(prose.restore("発射速度と射程: BTH2、BTI1 BTI1"), null);
    assert.equal(prose.restore("発射速度: BTH2、BTI1"), null);
});

test("required vocabulary is validated on prepared results before name restoration", () => {
    const {prepare} = setup([term("fire rate", "発射速度"), term("rate", "速度"),
        term("fire rate", "cadencia de tiro", "es"), term("fire rate", "темп огня", "ru"),
        term("pulse", "波動")]);
    const answer = prepare("Fire rate and rate matter more than FIRE RATE.");
    assert.equal(answer.restore("発 射 速度 と速度は発射速度より重要です。"), "発 射 速度 と速度は発射速度より重要です。");
    assert.equal(answer.restore("発射速度と速度は重要です。"), null);
    assert.equal(answer.restore("発射速度と発射速度は重要です。"), null);
    const name = prepare("Torment Pulse gives another pulse.");
    assert.equal(name.text, "BTI1 gives another 波動.");
    assert.equal(name.restore("BTI1です。"), null);
    const spanish = prepare("Need fire rate", "es");
    assert.equal(spanish.restore("Necesita CADENCIA   DE TIRO."), "Necesita CADENCIA   DE TIRO.");
    assert.equal(spanish.restore("Necesita precadencia de tiro."), null);
    const russian = prepare("Need fire rate", "ru");
    assert.equal(russian.restore("Нужен ТЕМП   ОГНЯ."), "Нужен ТЕМП   ОГНЯ.");
    assert.equal(russian.restore("Нужен супертемп огня."), null);
});
