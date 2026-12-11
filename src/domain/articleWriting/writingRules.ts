/**
 * Writing rules shared by every auto-written market article (market wrap, issue
 * brief, future explainers): the prompt text for the writer and the reviewer, and
 * the deterministic checks that back the rules which can be checked reliably.
 * Keep the numbers here and the prompt text in step: the prompt states the
 * target, the check enforces the hard ceiling.
 */

/**
 * Most sentences one line (text between single newlines) may have. A line
 * carries one context, so unrelated facts go on separate lines instead of
 * being squeezed into one.
 */
export const ARTICLE_MAX_SENTENCES_PER_LINE = 2;

/** Most sentences a whole text (paragraph or summary) may have across its lines. */
export const ARTICLE_MAX_SENTENCES_PER_TEXT = 5;

/** Longest sentence, in characters. The prompt asks for about 100. */
export const ARTICLE_MAX_SENTENCE_LENGTH = 140;

/**
 * Most clause connectives (~고, ~며, ~면서, ~지만, ~는데) one sentence may
 * carry. The prompt asks for at most two clauses; this is the hard ceiling.
 */
export const ARTICLE_MAX_CONNECTIVES_PER_SENTENCE = 2;

/**
 * Most English glosses (a parenthetical of lowercase English words such as
 * `(federal funds rate)`) one article may carry. The English original is for an
 * official name a reader may search for, so one is the ceiling; an all-caps
 * abbreviation such as `(FOMC)` is not a gloss.
 */
export const ARTICLE_MAX_ENGLISH_GLOSSES = 1;

/**
 * Writer prompt block. Describes patterns and lists banned words; it holds no
 * sentence the model could copy.
 */
export const ARTICLE_WRITER_WRITING_RULES = `# Writing rules (Korean)
- Plain words, said once. Write each fact one time in the shortest natural words. No inflated vocabulary, no over-explaining, no background the reader did not need, no examples, no filler or dramatic wording.
- Never use 폭등, 폭락, 폭증, 급변, 충격적, 역대급, 패닉, 주목할 만한, 눈여겨볼, 다양한, 여러 가지, and no hedging tails such as "~라고 할 수 있어요" or "~인 셈이에요". State what moved and by how much, then stop.
- Each line carries one context in one or two sentences; a paragraph has at most five sentences across its lines. Put each separate fact on its own line (single \\n) instead of adding a third sentence to a line. Do not cut connected facts into short sentences: join them with natural connectives (~고, ~며, ~면서, ~지만, ~해서, ~는데) so a line reads in one go.
- Join only facts that belong together (cause and effect, the same subject, a contrast). Do not chain unrelated facts with ~고/~며/~이며; give an unrelated fact its own line (single \\n) instead. A sentence carries at most two clauses joined by a connective.
- Keep every sentence under about 100 Korean characters; when a sentence would run longer, move the next part to a new line instead of adding another clause.
- Several market moves may share one plain list sentence only when they are the same kind (for example index moves). Moves of mixed kinds go on separate lines, where a kind means a category: indexes, rates, commodities, crypto, earnings, schedules. Up versus down is not a kind: two moves of the same category that went opposite ways (one rose, another fell; the sectors that rose against the sectors that fell) are a contrast, and one sentence may hold them.
- Line breaks: when a paragraph moves to a different subject (e.g. from rates to commodities, from indicators to earnings), start a new line with a single newline (\\n). Never write a blank line inside a text; the renderer already separates paragraphs.`;

/**
 * Reviewer prompt block. Banned wording is reported under the blocking `tone`
 * kind; every other writing-quality problem is reported under the soft `writing`
 * kind, which never blocks the last attempt.
 */
export const ARTICLE_REVIEWER_WRITING_RULES = `# Writing quality
Report writing-quality problems only for clear cases. When in doubt, do not report.
Sentence count and sentence length are checked by code: do not report them under any kind. Report writing problems only under the kind writing (soft), never under other.
Report under tone (blocking):
- Inflated or dramatic words (폭등, 폭락, 폭증, 충격적, 급변, 역대급, 패닉, 초토화, 대혼란 and the like).
Report under writing (soft):
- Filler (다양한, 여러 가지), phrases such as 주목할 만한, 눈여겨볼 or 충격을 줬어요, and hedging tails (~라고 할 수 있어요, ~인 셈이에요).
- Over-explaining: background, examples or a restatement the reader did not need, or the same fact said twice.
- A choppy paragraph: connected facts cut into several short sentences where one sentence with a natural connective would do.
- A run-on sentence that should have been split onto a new line.
- Unrelated facts chained into one sentence with ~고, ~며 or ~이며 (facts that are not cause and effect, the same subject or a contrast), or a list of moves of different categories (indexes, rates, commodities, crypto, schedules) in one sentence.
- A subject shift without a line break (for example from rates to commodities, or from indicators to earnings).
Not problems:
- Contrasting moves of the same category in one sentence (one rose and another fell, the sectors that rose against the sectors that fell) are a contrast, not mixed kinds. "Mixed kinds" means different categories, never up versus down.
- A single newline inside a text is intended; do not report it.`;

interface WritingUnit<W> {
    readonly where: W;
    readonly text: string;
}

const SENTENCE_COUNT_MESSAGE_RES: readonly RegExp[] = [
    /\b\d+\s+sentences?\b/i,
    /\btoo many sentences\b/i,
    /\bmore than (?:one|two|three|four|five|six|\d+) sentences?\b/i,
    /\bsentences? (?:is|are) too (?:long|short)\b/i,
    /\bsentence (?:count|length)\b/i,
    /\b\d+\s+characters?\b/i,
];

/**
 * Words that mean the reason makes another claim (numbers, sourcing, quotes,
 * advice, register); such a reason keeps its kind even if it also mentions
 * sentence count.
 */
const OTHER_CLAIM_RE =
    /number|data|source|cause|quote|advice|합니다|unsupported|not in/i;

/**
 * The reviewer is told sentence count and length are checked by code, but a
 * model still reports them now and then, and under `other` or `tone` that
 * blocks an otherwise good draft. A message that is about sentence count or
 * length alone is a soft writing problem. Only the reviewer's `reason` is
 * matched (never the excerpt, which quotes the draft), and a reason that also
 * makes another claim keeps the kind the reviewer gave it.
 *
 * @internal
 */
export function downgradeSentenceCountKind<K extends string>(
    kind: K,
    message: string
): K | 'writing' {
    if (kind !== 'other' && kind !== 'tone') return kind;
    if (OTHER_CLAIM_RE.test(message)) return kind;
    return SENTENCE_COUNT_MESSAGE_RES.some(re => re.test(message))
        ? 'writing'
        : kind;
}

/**
 * A defect found by {@link writingIssues}: `writing` (soft: sentence count,
 * length, connectives) or `tone` (blocking: banned wording).
 */
export interface WritingIssue<W> {
    readonly where: W;
    readonly kind: 'tone' | 'writing';
    readonly excerpt: string;
    readonly reason: string;
}

/**
 * A sentence end: `.`, `?` or `!` followed by whitespace. A period inside a
 * number (`0.45%`) is never followed by whitespace, so it never matches. A
 * period after a single capital letter (`U.S.`), a common abbreviation or a
 * list number at the start of a line (`1.`) does not end a sentence.
 */
const SENTENCE_END_RE =
    /(?<!(?:^|\n)\d{1,2})(?<!\b[A-Z])(?<!\b(?:Inc|Corp|Co|Ltd|vs|No|St|Jr|Sr|Mr|Ms|Mrs|Dr|approx|etc))[.?!]+[ \t]+/g;

/**
 * Splits text into sentences: first on newlines (a line is a unit even without a
 * terminator), then on sentence ends. Empty pieces are dropped.
 *
 * @internal
 */
export function splitSentences(text: string): string[] {
    return splitLines(text)
        .flatMap(splitLine)
        .filter(sentence => sentence !== '');
}

/**
 * Splits text into lines on a single newline; trimmed, empty lines dropped.
 *
 * @internal
 */
export function splitLines(text: string): string[] {
    return text
        .split('\n')
        .map(line => line.trim())
        .filter(line => line !== '');
}

function splitLine(line: string): string[] {
    const sentences: string[] = [];
    let start = 0;
    for (const match of line.matchAll(SENTENCE_END_RE)) {
        sentences.push(
            line.slice(start, match.index + match[0].trimEnd().length)
        );
        start = match.index + match[0].length;
    }
    sentences.push(line.slice(start));
    return sentences.map(sentence => sentence.trim());
}

/**
 * Normalizes article text from a model: unifies line endings, trims spaces
 * around each newline, and collapses three or more newlines to a blank line. A
 * single newline is kept; it is how the writer marks a change of subject.
 *
 * @internal
 */
export function normalizeArticleText(raw: string): string {
    return raw
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]*\n[ \t]*/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

interface BannedWord {
    readonly pattern: RegExp;
    readonly reason: string;
    /** `tone` blocks; `writing` is soft and never blocks the last attempt. */
    readonly kind: WritingIssue<unknown>['kind'];
}

const BANNED_REASON =
    'Inflated, dramatic or filler wording is not allowed; state the move and its size in plain words.';

/**
 * A small, high-precision list. `충격` alone is an economics term (공급 충격), so
 * only the dramatic forms are listed; `급등` and `급락` are plain market words
 * and stay legal.
 *
 * Only the unambiguous inflated words block (`tone`). Filler (다양한, 여러 가지),
 * 주목할 만, 눈여겨볼, hedging tails and 충격을 주다 have legitimate uses, so a
 * hit is a soft `writing` issue. The writer prompt still discourages all of them.
 */
const BANNED_WORDS: readonly BannedWord[] = [
    {
        pattern: /폭등|폭락|폭증|급변|역대급|패닉|초토화|대혼란|충격적/g,
        reason: BANNED_REASON,
        kind: 'tone',
    },
    {
        pattern:
            /충격에 빠|충격을 (?:주었|줬|준|주며|주고|주는|주어|주기)|주목할 ?만|눈여겨\s?(?:볼|봐)/g,
        reason: BANNED_REASON,
        kind: 'writing',
    },
    {
        pattern: /다양한|여러 가지/g,
        reason: BANNED_REASON,
        kind: 'writing',
    },
    {
        pattern: /[다라]고\s?할 수 있|셈이(?:에요|예요|죠)/g,
        reason: 'Hedging tails such as 라고 할 수 있어요 or 인 셈이에요 are not allowed.',
        kind: 'writing',
    },
];

function excerptAround(text: string, index: number, length: number): string {
    const start = Math.max(0, index - 8);
    return text.slice(start, start + Math.max(length + 8, 40));
}

/** A past-tense or perfective syllable ends in ㅆ (았, 었, 였, 했, 됐, 랐, 렸, 갔...). */
const HANGUL_START = 0xac00;
const HANGUL_FINAL_COUNT = 28;
const FINAL_SSANGSIEOS = 20;
const FINAL_NIEUN = 4;

/** A connective ends a word: a comma, whitespace or the end of the sentence follows. */
const WORD_END = '(?=[,\\s]|$)';

/**
 * Present-tense verb and adjective stems that take ~고 without a past marker
 * (오르고, 내리고, 나오고, 발표되고, 하고, 이고). Past stems are found by their
 * final consonant instead.
 */
const GO_STEMS =
    '(?:나오|오르|내리|올리|늘리|줄이|떨어지|이어지|보이|나타나|되|이)';

/** Syllables before `고,` that make a noun (재고, 최고, 광고, 보고, 신고, 공고, 통고, 예고, 사고, 상고, 연고, 소고). */
const GO_NOUN_SYLLABLES = '재최광보신공통예경사상연소';

/** A progressive or auxiliary use (내리고 있어요, 하고 싶어요) is not a connective. */
const GO_AUXILIARY = '(?!\\s*(?:있|싶|계시|말|나서))';

const GO_STEM_RE = new RegExp(`${GO_STEMS}고${WORD_END}${GO_AUXILIARY}`, 'g');
const GO_COMMA_RE = new RegExp(`([가-힣])고,`, 'g');
const GO_PAST_RE = new RegExp(`([가-힣])고${WORD_END}${GO_AUXILIARY}`, 'g');
const MYEO_RE = new RegExp(`[가-힣]며${WORD_END}`, 'g');
const MYEONSEO_RE = new RegExp(`면서${WORD_END}`, 'g');
const JIMAN_RE = new RegExp(`지만${WORD_END}`, 'g');
/** A sentence-initial conjunction; its 지만/ㄴ데 ending is not a clause connective. */
const LEADING_CONJUNCTION_RE =
    /^(?:하지만|그런데|그러나|그리고|그래서|따라서|또한)(?=[\s,]|$)[,\s]*/;

const NDE_RE = new RegExp(`([가-힣])데${WORD_END}`, 'g');

function finalConsonant(syllable: string): number {
    return (syllable.charCodeAt(0) - HANGUL_START) % HANGUL_FINAL_COUNT;
}

/**
 * Counts the clause connectives in one sentence: ~고 after a past marker, a
 * known present stem or before a comma (never the nouns 재고, 최고, 광고, 보고,
 * 신고가), ~며/~으며/~이며, ~면서, ~지만 and ~는데/~은데/~인데. A connective
 * must end its word, so 최고치 and 신고가 never match. A leading conjunction
 * (하지만, 그런데, 그러나, 그리고, 그래서, 따라서, 또한) is stripped first.
 * High precision over recall: a form it does not know is not counted.
 *
 * Known limits: `하고` counts only before a comma (`상승하고,`), because
 * `삼성전자하고 SK하이닉스는` is the particle 하고 and cannot be told apart
 * without a parser, so `상승하고 거래량은` is not counted. A conjunction in the
 * middle of a sentence is counted like any connective. Nouns that end in 고
 * before a comma are listed (재고, 사고...); an unlisted one is over-counted.
 *
 * @internal
 */
export function countClauseConnectives(rawSentence: string): number {
    const sentence = rawSentence.replace(LEADING_CONJUNCTION_RE, '');
    const goPositions = new Set<number>();
    const goPosition = (match: RegExpMatchArray): number =>
        (match.index ?? 0) + match[0].indexOf('고');
    for (const match of sentence.matchAll(GO_PAST_RE)) {
        if (finalConsonant(match[1]) === FINAL_SSANGSIEOS) {
            goPositions.add(goPosition(match));
        }
    }
    for (const match of sentence.matchAll(GO_COMMA_RE)) {
        if (!GO_NOUN_SYLLABLES.includes(match[1]))
            goPositions.add(goPosition(match));
    }
    for (const match of sentence.matchAll(GO_STEM_RE)) {
        goPositions.add(goPosition(match));
    }
    const others = [MYEO_RE, MYEONSEO_RE, JIMAN_RE].reduce(
        (sum, re) => sum + [...sentence.matchAll(re)].length,
        0
    );
    const nde = [...sentence.matchAll(NDE_RE)].filter(
        match => finalConsonant(match[1]) === FINAL_NIEUN
    ).length;
    return goPositions.size + others + nde;
}

/**
 * Deterministic writing checks for one text. The first three are soft
 * (`writing`); of the banned wording only the inflated words (폭등, 폭락, 폭증,
 * 급변, 역대급, 패닉, 초토화, 대혼란, 충격적) block (`tone`), the rest is soft:
 * - a line with more than {@link ARTICLE_MAX_SENTENCES_PER_LINE} sentences;
 * - more than {@link ARTICLE_MAX_SENTENCES_PER_TEXT} sentences in the whole text;
 * - a sentence longer than {@link ARTICLE_MAX_SENTENCE_LENGTH} characters;
 * - a sentence with more than {@link ARTICLE_MAX_CONNECTIVES_PER_SENTENCE}
 *   clause connectives (see {@link countClauseConnectives});
 * - a banned inflated (`tone`), filler or hedging (`writing`) word.
 *
 * @internal
 */
export function writingIssues<W>(unit: WritingUnit<W>): WritingIssue<W>[] {
    const lines = splitLines(unit.text).map(splitLine);
    const sentences = lines.flat().filter(sentence => sentence !== '');
    const issues: WritingIssue<W>[] = [];
    for (const lineSentences of lines) {
        if (lineSentences.length > ARTICLE_MAX_SENTENCES_PER_LINE) {
            issues.push({
                where: unit.where,
                kind: 'writing',
                excerpt: lineSentences[ARTICLE_MAX_SENTENCES_PER_LINE].slice(
                    0,
                    40
                ),
                reason: `A line has ${lineSentences.length} sentences; at most ${ARTICLE_MAX_SENTENCES_PER_LINE}. Join connected facts with connectives and put a separate fact on its own line.`,
            });
        }
    }
    if (sentences.length > ARTICLE_MAX_SENTENCES_PER_TEXT) {
        issues.push({
            where: unit.where,
            kind: 'writing',
            excerpt: sentences[ARTICLE_MAX_SENTENCES_PER_TEXT].slice(0, 40),
            reason: `The text has ${sentences.length} sentences; at most ${ARTICLE_MAX_SENTENCES_PER_TEXT}. Drop what is not needed and join connected facts.`,
        });
    }
    for (const sentence of sentences) {
        if (sentence.length > ARTICLE_MAX_SENTENCE_LENGTH) {
            issues.push({
                where: unit.where,
                kind: 'writing',
                excerpt: sentence.slice(0, 40),
                reason: `A sentence has ${sentence.length} characters; at most ${ARTICLE_MAX_SENTENCE_LENGTH}. Split it onto a new line.`,
            });
        }
    }
    for (const sentence of sentences) {
        const connectives = countClauseConnectives(sentence);
        if (connectives > ARTICLE_MAX_CONNECTIVES_PER_SENTENCE) {
            issues.push({
                where: unit.where,
                kind: 'writing',
                excerpt: sentence.slice(0, 40),
                reason: `A sentence chains ${connectives} clauses with connectives (~고, ~며, ~면서, ~지만, ~는데); at most ${ARTICLE_MAX_CONNECTIVES_PER_SENTENCE}. Join only connected facts and put an unrelated fact on its own line.`,
            });
        }
    }
    for (const rule of BANNED_WORDS) {
        for (const match of unit.text.matchAll(rule.pattern)) {
            issues.push({
                where: unit.where,
                kind: rule.kind,
                excerpt: excerptAround(unit.text, match.index, match[0].length),
                reason: rule.reason,
            });
        }
    }
    return issues;
}

/** A parenthetical made of ASCII words, e.g. `(federal funds rate)`. */
const ENGLISH_PARENTHETICAL_RE = /\(([A-Za-z][A-Za-z0-9 ,'’&.\-/]*)\)/g;

/**
 * Soft check (`writing`): more than {@link ARTICLE_MAX_ENGLISH_GLOSSES} English
 * glosses across the units of one article. A gloss is a parenthetical of ASCII
 * words with a lowercase word of two letters or more; an all-caps abbreviation
 * (`(FOMC)`, `(CCSI)`) and a one-letter flag (`(p)`) are not counted. Every gloss
 * after the allowed ones is reported at its own unit.
 *
 * @internal
 */
export function englishGlossIssues<W>(
    units: readonly WritingUnit<W>[]
): WritingIssue<W>[] {
    const glosses = units.flatMap(unit =>
        [...unit.text.matchAll(ENGLISH_PARENTHETICAL_RE)]
            .filter(match => /[a-z]{2,}/.test(match[1]))
            .map(match => ({ where: unit.where, excerpt: match[0] }))
    );
    return glosses.slice(ARTICLE_MAX_ENGLISH_GLOSSES).map(gloss => ({
        where: gloss.where,
        kind: 'writing',
        excerpt: gloss.excerpt.slice(0, 40),
        reason: `English originals in parentheses are allowed at most ${ARTICLE_MAX_ENGLISH_GLOSSES} time per article, and only for an official name or abbreviation. Write plain terms in Korean only.`,
    }));
}
