import {
    splitSentences,
    writingIssues,
} from '@/domain/articleWriting/writingRules';
import { findUngroundedNumbers } from '@/domain/agent/groundedNumbers';
import {
    MARKET_PREOPEN_MIN_PARAGRAPHS,
    MARKET_PREOPEN_TOPICS,
    MARKET_WRAP_MIN_PARAGRAPHS,
    MARKET_WRAP_TOPICS,
} from '@/domain/marketWrap/constants';
import type {
    MarketWrapArticle,
    MarketWrapCheck,
    MarketWrapInput,
    MarketWrapIssue,
    MarketWrapIssueKind,
    MarketWrapAnyNarrative,
    MarketWrapPreopenInput,
    MarketWrapRemark,
    MarketWrapRow,
    MarketWrapSessionInput,
} from '@/domain/marketWrap/types';

/** Longest excerpt a check issue carries, in characters. */
const EXCERPT_MAX_CHARS = 40;

/** Quotation characters. Quotes cannot be checked against the English article bodies, so none are allowed. */
const QUOTE_CHARACTERS_RE = /[“”"「」『』‘]/g;

/** Hangul syllable block start; the final consonant is `(code - start) % 28`. */
const HANGUL_START = 0xac00;
const HANGUL_FINAL_COUNT = 28;
/** Index of the final consonant ㅂ among the 28 finals. */
const FINAL_BIEUP = 17;

/** A syllable with final ㅂ followed by 니다: 합니다, 입니다, 습니다, 갑니다, 됩니다. */
const FORMAL_ENDING_RE = /([가-힣])니다/g;

interface PhraseRule {
    readonly pattern: RegExp;
    readonly kind: MarketWrapIssueKind;
    readonly reason: string;
}

const ADVICE_REASON = 'Buy, sell or hold advice is not allowed.';
const PREDICTION_REASON =
    'A prediction or promise is not allowed; describe what happened.';
const STYLE_REASON =
    'Exclamation marks, em dashes and middle dots are not allowed.';

/**
 * Phrases a wrap-up must not contain. `매수세` (buying pressure) and a reported
 * `전망` are descriptive and stay legal, so the patterns match only the advice or
 * promise forms.
 */
const PHRASE_RULES: readonly PhraseRule[] = [
    {
        pattern:
            /(?:매수|매도)\s?(?:를\s?)?(?:추천|권유|권해|하세요|하시|해야|하는 게 좋|하기 좋|적기|기회|타이밍)/g,
        kind: 'advice_or_prediction',
        reason: ADVICE_REASON,
    },
    {
        pattern:
            /(?:사야|팔아야|담아야|들어가야|나가야)\s?해요|사세요|파세요|담으세요/g,
        kind: 'advice_or_prediction',
        reason: ADVICE_REASON,
    },
    {
        pattern: /비중을?\s?(?:늘리|줄이|확대|축소)/g,
        kind: 'advice_or_prediction',
        reason: ADVICE_REASON,
    },
    {
        pattern:
            /(?<!(?:매수|매도)\s?(?:를\s?)?)(?:추천|권해|권유)(?:해요|드려요|해 드려요|합니다)/g,
        kind: 'advice_or_prediction',
        reason: ADVICE_REASON,
    },
    {
        pattern: /반드시|무조건|틀림없이|보장/g,
        kind: 'advice_or_prediction',
        reason: PREDICTION_REASON,
    },
    {
        pattern:
            /(?:오를|내릴|떨어질|상승할|하락할|반등할|급등할|급락할)\s?(?:거예요|거에요|것이에요|것으로 보여요|것 같아요|전망이에요)/g,
        kind: 'advice_or_prediction',
        reason: PREDICTION_REASON,
    },
    {
        pattern: /가능성이 (?:높|커|큽)/g,
        kind: 'advice_or_prediction',
        reason: PREDICTION_REASON,
    },
    {
        pattern: /[!！—―·ㆍ]/g,
        kind: 'tone',
        reason: STYLE_REASON,
    },
];

/**
 * Proper nouns that are a digit plus K, M or B and are not an amount: the
 * company 3M and the US retirement plan 401K. Without this list the raw unit
 * letter rule below would reject them as an amount like "193K".
 */
const RAW_UNIT_PROPER_NOUNS: readonly string[] = ['3M', '401K'];

/** A number followed by K, M or B, except a proper noun in the list above. */
const RAW_UNIT_LETTER_RE = new RegExp(
    `(?<![\\w.])(?!(?:${RAW_UNIT_PROPER_NOUNS.join('|')})\\b)\\d[\\d,]*(?:\\.\\d+)?[KMB]\\b`,
    'g'
);

/**
 * Market-wrap-only phrase rules (not part of the shared PHRASE_RULES, which the
 * macro explainer and the issue brief also run). Pipeline voice only: a release
 * that was not published or a source that is missing for a stock is a market
 * fact and stays legal, so bare "자료가 없" style patterns are left to the reviewer.
 */
const WRAP_PHRASE_RULES: readonly PhraseRule[] = [
    {
        pattern:
            /불러오지 못|불러올 수 없|가져오지 못|받아오지 못|수집하지 못|받지 못한 (?:데이터|자료)|(?:표|목록|화면)에서\s?(?:뺐|제외했|생략했)/g,
        kind: 'other',
        reason: 'Never mention missing or unloaded data or the pipeline; leave the topic out.',
    },
    {
        pattern:
            /(?:네이버\s?뉴스|다음\s?뉴스|구글\s?뉴스|Naver News|Daum News|Google News)(?:는|가|에서|에 따르면|에 의하면)/g,
        kind: 'unsourced_cause',
        reason: 'An aggregator is not the outlet; write 보도에 따르면 without a name.',
    },
    {
        pattern: RAW_UNIT_LETTER_RE,
        kind: 'other',
        reason: 'Never write a raw unit letter after a number (<number>K, <number>B); leave the figure out or write it in Korean units.',
    },
];

/** A reported-cause marker: the paragraph claims a source. */
const ATTRIBUTION_RE = /보도(?:됐|되었|했)|전했|밝혔|에 따르면/;

/**
 * @internal One checked piece of text. `W` is how the caller names the location:
 * the market wrap uses `'summary' | number`, the issue brief `'title' | 'summary'`.
 */
export interface TextUnit<W> {
    readonly where: W;
    readonly text: string;
    /** Source ids of the unit; `null` for a unit that has none. */
    readonly sourceIds: readonly string[] | null;
}

/** @internal A defect found in one {@link TextUnit}. */
export interface TextIssue<W> {
    readonly where: W;
    readonly kind: MarketWrapIssueKind;
    readonly excerpt: string;
    readonly reason: string;
}

function excerptAt(text: string, index: number, length: number): string {
    const start = Math.max(0, index - 8);
    return text.slice(start, start + Math.max(length + 8, EXCERPT_MAX_CHARS));
}

/**
 * Each topic may appear in only one paragraph; a repeat is reported at its index.
 * Soft (`writing`): a repeated topic is a style fault, not a fact error, so it never
 * blocks the last attempt.
 */
function duplicateTopicIssues(
    narrative: MarketWrapAnyNarrative
): MarketWrapIssue[] {
    const seen = new Set<string>();
    return narrative.paragraphs.flatMap(
        (paragraph, index): MarketWrapIssue[] => {
            if (!seen.has(paragraph.topic)) {
                seen.add(paragraph.topic);
                return [];
            }
            return [
                {
                    where: index,
                    kind: 'writing',
                    excerpt: paragraph.topic,
                    reason: `The topic ${paragraph.topic} already has a paragraph. Merge this paragraph into the earlier paragraph (use a new line when the subject shifts) so each topic appears once.`,
                },
            ];
        }
    );
}

/** Everything that is not a letter or digit is dropped before comparing. */
const NON_WORD_RE = /[^\p{L}\p{N}]+/gu;
/** Sentences shorter than this (normalized) are too generic to call a repeat. */
const REPEAT_MIN_CHARS = 10;
const REPEAT_NGRAM = 3;
const REPEAT_JACCARD_MIN = 0.8;
/** A contained sentence must be at least this share of the longer one to count as a copy. */
const REPEAT_CONTAINMENT_MIN_RATIO = 0.6;
/** Korean particles that may directly follow a sector label. */
const LABEL_PARTICLES = new Set([
    '은',
    '는',
    '이',
    '가',
    '을',
    '를',
    '과',
    '와',
    '도',
    '만',
    '의',
    '에',
]);
const LABEL_SUFFIXES = ['업종', '섹터'];
const HANGUL_SYLLABLE_RE = /[가-힣]/;
/** A sectors_stocks paragraph naming more sector labels than this lists the table. */
const MAX_SECTOR_LABELS = 6;

function normalizeSentence(sentence: string): string {
    return sentence.replace(NON_WORD_RE, '');
}

function ngrams(text: string): Set<string> {
    const grams = new Set<string>();
    for (let i = 0; i + REPEAT_NGRAM <= text.length; i += 1) {
        grams.add(text.slice(i, i + REPEAT_NGRAM));
    }
    return grams;
}

function jaccard(a: Set<string>, b: Set<string>): number {
    const shared = [...a].filter(gram => b.has(gram)).length;
    const union = a.size + b.size - shared;
    return union === 0 ? 0 : shared / union;
}

/** @internal Whether two normalized sentences say the same thing in nearly the same words. */
export function isNearDuplicate(a: string, b: string): boolean {
    const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
    if (
        longer.includes(shorter) &&
        shorter.length / longer.length >= REPEAT_CONTAINMENT_MIN_RATIO
    ) {
        return true;
    }
    return jaccard(ngrams(a), ngrams(b)) >= REPEAT_JACCARD_MIN;
}

/** @internal The sentences of `text` without spaces and punctuation, for {@link isNearDuplicate}; short ones are left out. */
export function normalizedSentences(text: string): string[] {
    return splitSentences(text)
        .map(normalizeSentence)
        .filter(sentence => sentence.length >= REPEAT_MIN_CHARS);
}

/**
 * The summary gives the day's gist; it must not copy a paragraph sentence.
 * Reports once per paragraph that shares a near-duplicate sentence with the
 * summary. Soft (`writing`).
 */
function summaryRepeatIssues(
    narrative: MarketWrapAnyNarrative
): MarketWrapIssue[] {
    const summarySentences = normalizedSentences(narrative.summary);
    return narrative.paragraphs.flatMap((paragraph, index) => {
        const paragraphSentences = normalizedSentences(paragraph.body);
        const repeated = summarySentences.some(summarySentence =>
            paragraphSentences.some(sentence =>
                isNearDuplicate(summarySentence, sentence)
            )
        );
        return repeated
            ? [
                  {
                      where: 'summary',
                      kind: 'writing',
                      excerpt: narrative.summary.slice(0, EXCERPT_MAX_CHARS),
                      reason: `The summary repeats paragraph ${index}. Write the summary as the day's gist in your own words, without a sentence that a paragraph also says.`,
                  } satisfies MarketWrapIssue,
              ]
            : [];
    });
}

/**
 * A move, level, price or amount: a percentage, an amount in 조, 억 or 만, or a number with a thousands
 * separator or decimals. Dates, times, counts and index names (코스피 200) have none of these.
 */
const FIGURE_RE =
    /(?<![\d.,])(?:\d[\d,]*조(?:\s?\d[\d,]*억)?|\d[\d,]*(?:\.\d+)?[억만]|\d+(?:\.\d+)?%(?:포인트)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\.\d+)/g;

/** The figures of a text, without the spaces and separators a writer may vary (`1조 5,424억`, `1조5424억`). */
function figuresOf(text: string): Set<string> {
    return new Set(
        [...text.matchAll(FIGURE_RE)].map(([figure]) =>
            figure.replace(/[\s,]/g, '')
        )
    );
}

/**
 * The summary tells the day in words and the paragraphs print the figures, so a figure in both is said
 * twice. Reported once, with every repeated figure. Soft (`writing`).
 */
function repeatedFigureIssues(
    narrative: MarketWrapAnyNarrative
): MarketWrapIssue[] {
    const inParagraphs = new Set(
        narrative.paragraphs.flatMap(({ body }) => [...figuresOf(body)])
    );
    const repeated = [...figuresOf(narrative.summary)].filter(figure =>
        inParagraphs.has(figure)
    );
    return repeated.length === 0
        ? []
        : [
              {
                  where: 'summary',
                  kind: 'writing',
                  excerpt: narrative.summary.slice(0, EXCERPT_MAX_CHARS),
                  reason: `The summary prints ${repeated.join(', ')}, which a paragraph prints too. Say it in words in the summary and leave the figure to the paragraph.`,
              },
          ];
}

/** @internal Every index at which `label` occurs in `text`. */
export function occurrences(text: string, label: string): number[] {
    // `indexOf('')` never answers -1, so the loop below would not end on an empty label.
    if (label === '') return [];
    const found: number[] = [];
    for (
        let at = text.indexOf(label);
        at !== -1;
        at = text.indexOf(label, at + 1)
    ) {
        found.push(at);
    }
    return found;
}

/** The label stands alone: followed by a non-Hangul char, the end, a particle or 업종/섹터. */
function endsAsWord(text: string, end: number): boolean {
    const next = text.charAt(end);
    if (next === '' || !HANGUL_SYLLABLE_RE.test(next)) return true;
    if (LABEL_PARTICLES.has(next)) return true;
    return LABEL_SUFFIXES.some(suffix => text.startsWith(suffix, end));
}

/**
 * Sector labels the text names as words. A label inside a longer matched label
 * (기술 in 정보기술) and a label that starts another word (기술주, 금융시장,
 * 기술적) are not counted.
 */
function namedSectorLabels(text: string, labels: string[]): string[] {
    const spans = labels.flatMap(label =>
        occurrences(text, label).map(start => ({
            label,
            start,
            end: start + label.length,
        }))
    );
    const counted = spans.filter(
        span =>
            endsAsWord(text, span.end) &&
            !spans.some(
                other =>
                    other.label.length > span.label.length &&
                    other.start <= span.start &&
                    span.end <= other.end
            )
    );
    return [...new Set(counted.map(span => span.label))];
}

/**
 * A sectors_stocks paragraph that names more than {@link MAX_SECTOR_LABELS}
 * distinct sectors of the input is a table read aloud; the page already shows the
 * table. Soft (`writing`).
 */
function sectorListIssues(
    narrative: MarketWrapAnyNarrative,
    input: MarketWrapInput
): MarketWrapIssue[] {
    const labels = [...new Set(input.sectors.map(sector => sector.label))];
    return narrative.paragraphs.flatMap((paragraph, index) => {
        if (paragraph.topic !== 'sectors_stocks') return [];
        const named = namedSectorLabels(paragraph.body, labels);
        return named.length > MAX_SECTOR_LABELS
            ? [
                  {
                      where: index,
                      kind: 'writing',
                      excerpt: paragraph.body.slice(0, EXCERPT_MAX_CHARS),
                      reason: `The paragraph names ${named.length} sectors. Name only the 2 or 3 biggest gainers and losers (or the leading theme), at most ${MAX_SECTOR_LABELS} sectors; the page shows the full table.`,
                  } satisfies MarketWrapIssue,
              ]
            : [];
    });
}

/**
 * A news paragraph reports articles, so it must cite them. One with no source
 * id is reported as `unsourced_cause` (a news item without its article cannot
 * be checked against it).
 */
function uncitedNewsIssues(
    narrative: MarketWrapAnyNarrative
): MarketWrapIssue[] {
    return narrative.paragraphs.flatMap((paragraph, index) =>
        paragraph.topic === 'news' && paragraph.sourceIds.length === 0
            ? [
                  {
                      where: index,
                      kind: 'unsourced_cause',
                      excerpt: paragraph.body.slice(0, 40),
                      reason: 'A news paragraph must put the id of every article it reports in sourceIds.',
                  } satisfies MarketWrapIssue,
              ]
            : []
    );
}

/**
 * A paragraph whose topic the session does not allow (a close topic in a
 * pre-open note or the reverse). The normalizer drops such a paragraph from a
 * model reply; this catches a narrative that reaches the check another way.
 */
function foreignTopicIssues(
    narrative: MarketWrapAnyNarrative,
    allowed: readonly string[]
): MarketWrapIssue[] {
    return narrative.paragraphs.flatMap((paragraph, index) =>
        allowed.includes(paragraph.topic)
            ? []
            : [
                  {
                      where: index,
                      kind: 'other',
                      excerpt: paragraph.topic,
                      reason: `The topic ${paragraph.topic} is not allowed in this article. Use only: ${allowed.join(', ')}.`,
                  } satisfies MarketWrapIssue,
              ]
    );
}

/** Most active issues an article may name by title. */
const MAX_NAMED_ACTIVE_ISSUES = 2;

/**
 * Title and text in the form the writer rules leave them: a middle dot, em dash
 * or comma becomes a space (the writer may rewrite a name that way), quotation
 * characters go, and runs of spaces collapse. Both sides of a title match go
 * through it so a rewritten name still counts as naming the issue.
 */
function foldForTitleMatch(text: string): string {
    return text
        .replace(QUOTE_CHARACTERS_RE, '')
        .replace(/[·ㆍ—―,，]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * An article that names more than {@link MAX_NAMED_ACTIVE_ISSUES} of the input's
 * active issues by title, counted over the summary and every paragraph. A title
 * that is a substring of another title of the set is not counted (naming the
 * longer one names it too). Reported once, on the unit that crosses the limit.
 */
function activeIssueIssues(
    narrative: MarketWrapAnyNarrative,
    input: MarketWrapSessionInput
): MarketWrapIssue[] {
    const all = [
        ...new Set(
            (input.activeIssues ?? []).map(issue =>
                foldForTitleMatch(issue.title)
            )
        ),
    ].filter(title => title !== '');
    const titles = all.filter(
        title => !all.some(other => other !== title && other.includes(title))
    );
    if (titles.length <= MAX_NAMED_ACTIVE_ISSUES) return [];
    const named = new Set<string>();
    const units: { where: 'summary' | number; text: string }[] = [
        { where: 'summary', text: narrative.summary },
        ...narrative.paragraphs.map((paragraph, index) => ({
            where: index,
            text: paragraph.body,
        })),
    ];
    return units.flatMap(unit => {
        const before = named.size;
        const folded = foldForTitleMatch(unit.text);
        for (const title of titles) {
            if (folded.includes(title)) named.add(title);
        }
        return before <= MAX_NAMED_ACTIVE_ISSUES &&
            named.size > MAX_NAMED_ACTIVE_ISSUES
            ? [
                  {
                      where: unit.where,
                      kind: 'other',
                      excerpt: unit.text.slice(0, EXCERPT_MAX_CHARS),
                      reason: `The article names more than ${MAX_NAMED_ACTIVE_ISSUES} active issues by title. Name at most ${MAX_NAMED_ACTIVE_ISSUES}.`,
                  } satisfies MarketWrapIssue,
              ]
            : [];
    });
}

function toUnits(
    narrative: MarketWrapAnyNarrative
): TextUnit<'summary' | number>[] {
    return [
        { where: 'summary', text: narrative.summary, sourceIds: null },
        ...narrative.paragraphs.map((paragraph, index) => ({
            where: index,
            text: paragraph.body,
            sourceIds: paragraph.sourceIds,
        })),
    ];
}

/** A negative number in the input JSON (not the minus of a date or range: those follow a digit or letter). */
const NEGATIVE_NUMBER_RE =
    /(?<![\d\p{L}])-(\d(?:[\d,]*\d)?(?:\.\d+)?)(만|억|조)?/gu;

/** Korean magnitude units a negative amount may carry (`-980억원`), as the grounded-number check scales them. */
const KOREAN_UNIT_MULTIPLIER: Readonly<Record<string, number>> = {
    만: 1e4,
    억: 1e8,
    조: 1e12,
};

/**
 * Magnitudes of the negative numbers the input prints. The input writes a move
 * as `-0.45%`, while natural Korean writes the direction in words ("0.45%
 * 내렸어요"), so an unsigned magnitude must ground. Whether the direction word
 * agrees with the sign is the reviewer's job, not this check's. A negative amount
 * with a Korean unit (`-980억원`, a net-selling figure) also contributes its
 * unit-scaled value, so "980억" grounds the way "2,150억" does.
 *
 * @internal
 */
export function negativeMagnitudes(groundTruth: string): string {
    const magnitudes = [...groundTruth.matchAll(NEGATIVE_NUMBER_RE)].flatMap(
        match => {
            const value = Number(match[1].replace(/,/g, ''));
            const unit = match[2];
            // 순매도 3,200억원 for a printed -3,200억원: the unit-scaled value grounds "3,200억".
            return unit === undefined
                ? [value]
                : [value, value * KOREAN_UNIT_MULTIPLIER[unit]];
        }
    );
    return JSON.stringify(magnitudes);
}

/** 순매수 or 순매도, the words that carry the direction of an investor flow. */
const FLOW_WORD_RE = /순매[수도]/g;

/** An amount with a Korean magnitude unit (`2,150억`, `1.5조`, `30만`). */
const FLOW_AMOUNT_RE = /(\d[\d,]*(?:\.\d+)?)\s?(조|억|만)/g;

/** A clause ends at a period (not a decimal point), a comma (not a thousands separator) or a line break. */
const CLAUSE_SPLIT_RE = /\.(?!\d)|,(?!\d)|\n/;

/** Longest gap in characters between the amount and its 순매수/순매도 word for them to belong together. */
const FLOW_WORD_WINDOW = 15;

/** Where a flow word or an amount stands in its clause. */
interface FlowSpan {
    readonly start: number;
    readonly end: number;
}

/** The span of `spans` closest to `to`, or `undefined` when none is within {@link FLOW_WORD_WINDOW}. */
function nearestSpan<S extends FlowSpan>(
    to: FlowSpan,
    spans: readonly S[]
): S | undefined {
    const gapTo = (span: FlowSpan): number =>
        Math.max(0, span.start - to.end, to.start - span.end);
    return spans
        .filter(span => gapTo(span) <= FLOW_WORD_WINDOW)
        .sort((a, b) => gapTo(a) - gapTo(b))[0];
}

/** `amount token -> signs` of the printed investor-flow rows: `'2150억'` to a set of `'+'`/`'-'`. */
function printedFlowSigns(
    flows: readonly MarketWrapRow[]
): ReadonlyMap<string, ReadonlySet<'+' | '-'>> {
    const signs = new Map<string, Set<'+' | '-'>>();
    for (const flow of flows) {
        const trimmed = flow.value.trim();
        const sign = /^[-−–]/.test(trimmed) ? '-' : '+';
        for (const match of trimmed.matchAll(FLOW_AMOUNT_RE)) {
            const key = `${match[1].replace(/,/g, '')}${match[2]}`;
            const known = signs.get(key) ?? new Set<'+' | '-'>();
            known.add(sign);
            signs.set(key, known);
        }
    }
    return signs;
}

/**
 * Direction of an investor flow against the printed sign. The input prints a
 * flow signed (`-980억원` is net selling); the draft writes the word and an
 * unsigned amount. Within one clause, a 순매수 next to an amount whose printed
 * value is negative, or a 순매도 next to a positive one, is reported. The two must
 * be each other's nearest: in 외국인은 순매수했고 기관은 507억원 순매도했어요 the
 * amount belongs to 순매도 only. An amount that matches no printed flow, or one
 * printed with both signs, is left alone (the grounded-number check and the
 * reviewer handle those).
 *
 * @internal
 */
export function flowSignIssues<W>(
    unit: TextUnit<W>,
    flows: readonly MarketWrapRow[]
): TextIssue<W>[] {
    if (flows.length === 0) return [];
    const printed = printedFlowSigns(flows);
    return unit.text.split(CLAUSE_SPLIT_RE).flatMap(clause => {
        const amounts = [...clause.matchAll(FLOW_AMOUNT_RE)].map(match => ({
            key: `${match[1].replace(/,/g, '')}${match[2]}`,
            start: match.index,
            end: match.index + match[0].length,
        }));
        const words = [...clause.matchAll(FLOW_WORD_RE)].map(match => ({
            text: match[0],
            start: match.index,
            end: match.index + match[0].length,
        }));
        return words.flatMap(word => {
            const near = nearestSpan(word, amounts);
            if (near === undefined || nearestSpan(near, words) !== word)
                return [];
            const signs = printed.get(near.key);
            if (signs === undefined || signs.size !== 1) return [];
            const buying = word.text === '순매수';
            const negative = signs.has('-');
            if (buying !== negative) return [];
            return [
                {
                    where: unit.where,
                    kind: 'unsupported_fact' as const,
                    excerpt: excerptAt(
                        clause,
                        Math.min(word.start, near.start),
                        Math.max(word.end, near.end) -
                            Math.min(word.start, near.start)
                    ),
                    reason: buying
                        ? 'The input prints this amount as negative (net selling), not 순매수.'
                        : 'The input prints this amount as positive (net buying), not 순매도.',
                },
            ];
        });
    });
}

/** The parts of an amount after its first unit, written together or apart: `2986억`, ` 2,986억`, `5000`. */
const AMOUNT_REST = String.raw`(?:\s?\d[\d,]*[억만])*(?:\s?\d[\d,]*)?`;

/** A plain number or an amount in Korean units: 25,000, 1조2986억, 2만5000. */
const AMOUNT_RE = new RegExp(
    String.raw`\d[\d,]*(?:\.\d+)?(?:[조억만]${AMOUNT_REST})?`,
    'g'
);

/** An amount in more than one part: 1조2986억, 1조 2,986억, 2만5000. */
const COMPOUND_AMOUNT_RE = new RegExp(
    String.raw`(?<![\d.,])\d[\d,]*[조억만](?=\s?\d)${AMOUNT_REST}`,
    'g'
);

const AMOUNT_PART_RE = /(\d[\d,]*(?:\.\d+)?)([조억만])?/g;

function amountValue(amount: string): number {
    return [...amount.matchAll(AMOUNT_PART_RE)].reduce(
        (sum, [, digits, unit]) =>
            sum +
            Number(digits.replace(/,/g, '')) *
                (unit === undefined ? 1 : KOREAN_UNIT_MULTIPLIER[unit]),
        0
    );
}

/**
 * The text without the amounts in several parts that the input prints, however either side writes them
 * (`1조2986억`, `1조 2,986억`, `12,986억`). The grounded-number check reads each part on its own and no number
 * right after a letter, so it would call `2,986억` a number the input never printed.
 */
function withoutPrintedAmounts(
    text: string,
    groundTruth: readonly string[]
): string {
    if (text.search(COMPOUND_AMOUNT_RE) === -1) return text;
    const printed = new Set(
        groundTruth.flatMap(truth =>
            [...truth.matchAll(AMOUNT_RE)].map(([amount]) =>
                amountValue(amount)
            )
        )
    );
    return text.replace(COMPOUND_AMOUNT_RE, amount =>
        printed.has(amountValue(amount)) ? ' ' : amount
    );
}

/** @internal */
export function numberIssues<W>(
    unit: TextUnit<W>,
    groundTruth: readonly string[]
): TextIssue<W>[] {
    return findUngroundedNumbers(
        withoutPrintedAmounts(unit.text, groundTruth),
        groundTruth
    ).map(token => ({
        where: unit.where,
        kind: 'number',
        excerpt: token,
        reason: `The number ${token} is not printed in the input. Use only numbers the input prints.`,
    }));
}

/** @internal */
export function quoteIssues<W>(unit: TextUnit<W>): TextIssue<W>[] {
    return [...unit.text.matchAll(QUOTE_CHARACTERS_RE)].map(match => ({
        where: unit.where,
        kind: 'other',
        excerpt: excerptAt(unit.text, match.index, 1),
        reason: 'Quotation marks are not allowed; report in your own words.',
    }));
}

function matchRules<W>(
    unit: TextUnit<W>,
    rules: readonly PhraseRule[]
): TextIssue<W>[] {
    return rules.flatMap(rule =>
        [...unit.text.matchAll(rule.pattern)].map(match => ({
            where: unit.where,
            kind: rule.kind,
            excerpt: excerptAt(unit.text, match.index, match[0].length),
            reason: rule.reason,
        }))
    );
}

/** @internal */
export function phraseIssues<W>(unit: TextUnit<W>): TextIssue<W>[] {
    return matchRules(unit, PHRASE_RULES);
}

function wrapPhraseIssues<W>(unit: TextUnit<W>): TextIssue<W>[] {
    return matchRules(unit, WRAP_PHRASE_RULES);
}

/** @internal */
export function formalEndingIssues<W>(unit: TextUnit<W>): TextIssue<W>[] {
    return [...unit.text.matchAll(FORMAL_ENDING_RE)]
        .filter(match => {
            const code = match[1].charCodeAt(0) - HANGUL_START;
            return code % HANGUL_FINAL_COUNT === FINAL_BIEUP;
        })
        .map(match => ({
            where: unit.where,
            kind: 'tone',
            excerpt: excerptAt(unit.text, match.index, match[0].length),
            reason: 'Use 해요체 (sentences ending in 요), not 합니다체.',
        }));
}

/** @internal */
export function sourceIssues<W>(
    unit: TextUnit<W>,
    knownSourceIds: ReadonlySet<string>
): TextIssue<W>[] {
    const { sourceIds } = unit;
    if (sourceIds === null) return [];
    const unknown = sourceIds
        .filter(id => !knownSourceIds.has(id))
        .map((id): TextIssue<W> => ({
            where: unit.where,
            kind: 'unsourced_cause',
            excerpt: id,
            reason: `The source id ${id} is not an article id in the input.`,
        }));
    const attribution = ATTRIBUTION_RE.exec(unit.text);
    const unsourced: TextIssue<W>[] =
        attribution !== null && sourceIds.length === 0
            ? [
                  {
                      where: unit.where,
                      kind: 'unsourced_cause',
                      excerpt: excerptAt(
                          unit.text,
                          attribution.index,
                          attribution[0].length
                      ),
                      reason: 'The paragraph attributes a statement to a source but its sourceIds is empty.',
                  },
              ]
            : [];
    return [...unknown, ...unsourced];
}

/** @internal The outlet behind every source id a paragraph may cite. */
export function outletsById(
    input: MarketWrapSessionInput
): ReadonlyMap<string, string> {
    return new Map([
        ...(input.articles ?? []).map(
            ({ id, publisher }) => [id, publisher] as const
        ),
        ...(input.remarks ?? []).flatMap(remark =>
            remark.items.map(
                ({ sourceId, outlet }) => [sourceId, outlet] as const
            )
        ),
    ]);
}

/** The outlets a paragraph's source ids stand for, without the blank name of an article that has none. */
function citedOutlets(
    sourceIds: readonly string[],
    outlets: ReadonlyMap<string, string>
): string[] {
    return [...new Set(sourceIds.flatMap(id => outlets.get(id) || []))];
}

/** Directly after the outlet: 로이터에 따르면, 로이터 보도에 따르면. */
const ACCORDING_TO_RE = /^(?:\s?보도)?에 따르면/;
/** After the outlet: it is the subject of a verb of reporting (로이터는 ~라고 전했어요). */
const REPORTS_RE =
    /^(?:은|는|이|가|도|와|과).*(?:보도(?:됐|되었|했)|전했|밝혔)/;
const WORD_CHAR_RE = /[\p{L}\p{N}]/u;

/** Whether `outlet` is who reports in `sentence`, not a word or a name that happens to be in it. */
function isReporter(sentence: string, outlet: string): boolean {
    return occurrences(sentence, outlet).some(at => {
        if (WORD_CHAR_RE.test(sentence.charAt(at - 1))) return false;
        const after = sentence.slice(at + outlet.length);
        return ACCORDING_TO_RE.test(after) || REPORTS_RE.test(after);
    });
}

/**
 * @internal
 * A sentence that reports what an outlet said must stand on an article of that outlet. When the paragraph
 * cites none, either another outlet's story was put under the name or the id is missing. A sentence that
 * also mentions a cited outlet is fine (CNBC가 WSJ를 인용해 전했어요), and so is one that shortens its name
 * (CNBC for a cited CNBC Television while another article is printed as CNBC). A short name that only happens
 * to stand inside a cited one (AP in an outlet spelled with those letters) goes unreported for the same
 * reason: the check errs toward silence. A paragraph that cites nothing the
 * input has is `sourceIssues`' to report. Only a name spelled as the input prints it is seen: an outlet
 * written in another language (NYTimes, 뉴욕타임스) is left to the reviewer. Reported as `unsourced_cause`.
 */
export function outletSourceIssues<W>(
    unit: TextUnit<W>,
    outlets: ReadonlyMap<string, string>
): TextIssue<W>[] {
    const { sourceIds } = unit;
    if (sourceIds === null) return [];
    const cited = citedOutlets(sourceIds, outlets);
    if (cited.length === 0) return [];
    const known = [...new Set(outlets.values())];
    return splitSentences(unit.text).flatMap((sentence): TextIssue<W>[] => {
        const named = known.filter(outlet => isReporter(sentence, outlet));
        if (
            named.length === 0 ||
            cited.some(
                outlet =>
                    sentence.includes(outlet) ||
                    named.some(name => outlet.includes(name))
            )
        )
            return [];
        const names = named.join(', ');
        const ids = [...outlets]
            .filter(([, outlet]) => named.includes(outlet))
            .map(([id]) => id);
        return [
            {
                where: unit.where,
                kind: 'unsourced_cause',
                excerpt: sentence.slice(0, EXCERPT_MAX_CHARS),
                reason: `The sentence names ${names}, but the paragraph cites only ${cited.join(', ')}. If it reports an article of ${names} (${ids.join(', ')}), add that id to sourceIds; otherwise name the outlet of the article it reports.`,
            },
        ];
    });
}

/** Words that report what a person said; a sentence with the speaker and one of them is a remark. */
const SPEECH_VERB_RE =
    /말했|밝혔|언급|강조|설명|전했|내비쳤|시사|발언했|주장|경고|지적|답했/;

/** Shortest name token, in characters, that identifies a speaker by surname alone. */
const SPEAKER_TOKEN_MIN_CHARS = 2;

function speakerNames(speaker: string): string[] {
    const tokens = speaker.trim().split(/\s+/);
    const last = tokens[tokens.length - 1];
    return [
        speaker.trim(),
        ...(last.length >= SPEAKER_TOKEN_MIN_CHARS ? [last] : []),
    ];
}

/**
 * A sentence that reports what an official of the input's remarks said must have
 * one of that official's item ids in the paragraph's `sourceIds`. A sentence is
 * taken as a remark when it names the speaker (full name or last name) and
 * carries a speech verb. A paragraph that cites an article whose title or summary
 * names the speaker has a source for the sentence (의회가 법안을 대통령에게 보냈다고
 * 전했어요) and is left alone. The outlet's name would not tell: the input prints
 * NYTimes and the draft writes 뉴욕타임스. Reported as `unsourced_cause`, like an
 * unsourced attribution.
 */
function remarkSourceIssues<W>(
    unit: TextUnit<W>,
    remarks: readonly MarketWrapRemark[],
    articles: readonly MarketWrapArticle[]
): TextIssue<W>[] {
    const { sourceIds } = unit;
    if (sourceIds === null) return [];
    const cited = articles.filter(({ id }) => sourceIds.includes(id));
    return remarks.flatMap(remark => {
        const names = speakerNames(remark.speaker);
        const namesSpeaker = (text: string): boolean =>
            names.some(name => text.includes(name));
        if (
            remark.items.some(({ sourceId }) => sourceIds.includes(sourceId)) ||
            cited.some(
                ({ title, summary }) =>
                    namesSpeaker(title) || namesSpeaker(summary)
            )
        )
            return [];
        const sentence = splitSentences(unit.text).find(
            candidate =>
                SPEECH_VERB_RE.test(candidate) && namesSpeaker(candidate)
        );
        return sentence === undefined
            ? []
            : [
                  {
                      where: unit.where,
                      kind: 'unsourced_cause' as const,
                      excerpt: sentence.slice(0, EXCERPT_MAX_CHARS),
                      reason: `The sentence reports what ${remark.speaker} said but the paragraph's sourceIds has none of that remark's ids.`,
                  },
              ];
    });
}

/**
 * `인사` used as a standalone title right after a name: it must end the word, or be
 * followed by a particle or plural that itself ends the word. Compounds such as
 * `인사말`, `인사청문회`, `인사이트` and `인사권` continue in Hangul and do not match.
 */
const INVENTED_TITLE_SUFFIX =
    '\\s?인사(?:(?:는|은|가|이|를|을|의|도|들|께서)(?![가-힣])|(?![가-힣]))';

/**
 * A speaker whose input role is not itself `인사` (for example `한국은행 총재`) must
 * not be written as `<name> 인사`: the role is given, so the draft names the speaker
 * with it. A role that ends in `인사` (`연준 인사`) is printed as given and passes.
 * Reported as `other`.
 */
function remarkRoleIssues<W>(
    unit: TextUnit<W>,
    remarks: readonly MarketWrapRemark[]
): TextIssue<W>[] {
    return remarks.flatMap(remark => {
        if (remark.role.includes('인사')) return [];
        const names = speakerNames(remark.speaker);
        const sentence = splitSentences(unit.text).find(candidate =>
            names.some(name =>
                new RegExp(
                    `${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${INVENTED_TITLE_SUFFIX}`
                ).test(candidate)
            )
        );
        return sentence === undefined
            ? []
            : [
                  {
                      where: unit.where,
                      kind: 'other' as const,
                      excerpt: sentence.slice(0, EXCERPT_MAX_CHARS),
                      reason: `The draft calls ${remark.speaker} "인사" but the input gives the role "${remark.role}"; name the speaker with that role.`,
                  },
              ];
    });
}

/**
 * The recap link is for the consumer and is never shown to the writer, so digits
 * in it must not ground a number of the draft.
 */
function withoutPreviousCloseUrl(
    input: MarketWrapPreopenInput
): MarketWrapPreopenInput {
    if (input.previousClose === undefined) return input;
    return {
        ...input,
        previousClose: { summary: input.previousClose.summary },
    };
}

/**
 * Deterministic checks over a draft, before the reviewer sees it.
 *
 * Reports, per summary and paragraph:
 * - numbers the input does not print (`findUngroundedNumbers` against the input as
 *   JSON, so the check sees exactly what the writer was shown; rounding to the
 *   precision the draft states is accepted, and date, year, clock-time,
 *   short-integer and index-name numbers such as `러셀 2000` are ignored by that
 *   function). The magnitude of a negative input number also grounds, because
 *   the draft writes the direction in words, not as a sign;
 * - quotation characters (`“ ” " 「 」 『 』 ‘`);
 * - source ids that are neither article ids nor remark item ids of the input, a
 *   sentence that reports what a remark's speaker said while the paragraph cites none of
 *   that remark's ids and no article that names the speaker, a speaker called `인사` although the input gives a role, an attribution
 *   (`보도됐`, `전했`, `밝혔`, `에 따르면`) in a paragraph with no source id, and one to an outlet none of
 *   whose articles the paragraph cites;
 * - buy/sell/hold advice, predictions and guarantees, exclamation marks, em
 *   dashes and middle dots;
 * - an investor-flow direction word against the printed sign (순매수 beside an
 *   amount printed negative, 순매도 beside one printed positive, in one clause);
 * - 합니다체 sentence endings;
 * - writing rules (`writingIssues`): more than 2 sentences in a line or 5 in a text, a sentence
 *   over 140 characters, a sentence with more than 2 clause connectives, inflated, filler or hedging words;
 * and, for the whole draft, fewer paragraphs than the minimum, a topic that
 * has more than one paragraph, a summary sentence that near-duplicates a
 * paragraph sentence (sentences of 10+ normalized characters; character 3-gram Jaccard of 0.8 or more,
 * or containment where the shorter sentence is at least 60% of the longer), a figure printed in both the
 * summary and a paragraph, a sectors_stocks paragraph naming more than 6 sectors of the input, and a news
 * paragraph with no source id.
 *
 * It does not judge whether a cause is true or an article supports a sentence;
 * that is the reviewer's job.
 *
 * For a pre-open input (`session: 'preopen'`) the minimum is
 * {@link MARKET_PREOPEN_MIN_PARAGRAPHS} paragraphs, only the pre-open topics are
 * allowed (any other topic is an `other` issue, as is a pre-open topic in a
 * close article), the sector-list check does not apply, and `previousClose.url`
 * grounds no number.
 *
 * @param narrative - The draft under check.
 * @param input - The session data the draft was written from.
 * @returns `ok` and the issues, each with its location and offending words.
 */
export function checkMarketWrapDraft(
    narrative: MarketWrapAnyNarrative,
    input: MarketWrapSessionInput
): MarketWrapCheck {
    const preopen = input.session === 'preopen';
    const inputJson = JSON.stringify(
        preopen ? withoutPreviousCloseUrl(input) : input
    );
    const groundTruth = [inputJson, negativeMagnitudes(inputJson)];
    const remarks = input.remarks ?? [];
    const outlets = outletsById(input);
    const knownSourceIds = new Set(outlets.keys());
    const minParagraphs = preopen
        ? MARKET_PREOPEN_MIN_PARAGRAPHS
        : MARKET_WRAP_MIN_PARAGRAPHS;
    const structure: MarketWrapIssue[] =
        narrative.paragraphs.length < minParagraphs
            ? [
                  {
                      where: 'summary',
                      kind: 'other',
                      excerpt: '',
                      reason: `The article has ${narrative.paragraphs.length} paragraphs; it needs at least ${minParagraphs}.`,
                  },
              ]
            : [];
    const duplicateTopics = duplicateTopicIssues(narrative);
    const issues = [
        ...structure,
        ...foreignTopicIssues(
            narrative,
            preopen ? MARKET_PREOPEN_TOPICS : MARKET_WRAP_TOPICS
        ),
        ...duplicateTopics,
        ...uncitedNewsIssues(narrative),
        ...activeIssueIssues(narrative, input),
        ...summaryRepeatIssues(narrative),
        ...repeatedFigureIssues(narrative),
        ...(input.session === 'preopen'
            ? []
            : sectorListIssues(narrative, input)),
        ...toUnits(narrative).flatMap(unit => [
            ...numberIssues(unit, groundTruth),
            ...quoteIssues(unit),
            ...sourceIssues(unit, knownSourceIds),
            ...outletSourceIssues(unit, outlets),
            ...remarkSourceIssues(unit, remarks, input.articles ?? []),
            ...remarkRoleIssues(unit, remarks),
            ...phraseIssues(unit),
            ...wrapPhraseIssues(unit),
            ...flowSignIssues(unit, input.investorFlows ?? []),
            ...formalEndingIssues(unit),
            ...writingIssues(unit),
        ]),
    ];
    return { ok: issues.length === 0, issues };
}
