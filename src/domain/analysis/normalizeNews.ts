import type {
    NewsAnalysisResponse,
    NewsCardAnalysis,
    NewsCardScope,
    NewsCardTopic,
    NewsCategory,
    NewsImpact,
    NewsSentiment,
    RawNewsAnalysisResponse,
    RawNewsCardAnalysis,
} from '@/domain/types';
import { asArray, asEnum, asObject, asString } from './normalizePrimitives';
import { parseLlmPayload } from './promptFormat';

/** Valid values for the {@link NewsSentiment} enum. */
const VALID_NEWS_SENTIMENTS: readonly NewsSentiment[] = [
    'bullish',
    'neutral',
    'bearish',
];

/** Valid values for the {@link NewsImpact} enum. */
const VALID_NEWS_IMPACTS: readonly NewsImpact[] = [
    'high',
    'medium',
    'low',
    'negligible',
];

/** Valid values for the {@link NewsCategory} enum. */
const VALID_NEWS_CATEGORIES: readonly NewsCategory[] = [
    'earnings',
    'm_and_a',
    'guidance',
    'regulation',
    'macro',
    'product',
    'other',
];

/** Valid values for the {@link NewsCardScope} enum. */
const VALID_NEWS_CARD_SCOPES: readonly NewsCardScope[] = [
    'market',
    'sector',
    'single',
];

/** Valid values for the {@link NewsCardTopic} enum. */
const VALID_NEWS_CARD_TOPICS: readonly NewsCardTopic[] = [
    'monetary_policy',
    'macro_surprise',
    'fiscal',
    'trade_sanctions',
    'war_conflict',
    'financial_system',
    'market_structure',
    'megacap',
    'crypto',
    'other',
];

/** Longest `eventKey` kept, in characters. */
const EVENT_KEY_MAX_LENGTH = 48;

/** Input nouns a leading qualifier may qualify. See {@link stripInputMetaLead} for the full trim rules. */
const KO_INPUT_NOUN = '(?:뉴스|기사|자료|정보|본문|데이터)';

/** The noun must end the word (optionally plural `들`) or take a particle: `정보기술`/`데이터센터` are not input nouns. */
const KO_NOUN_BOUNDARY = '(?:들)?(?:[은는이가을를의에와과도]|\\s|$)';

/** Final characters that mark a word as a particle-bearing subject, not a descriptor. */
const KO_DESCRIPTOR_PARTICLES = '는은이가을를에서의도로와과';

/** One descriptor word: up to 10 characters, no sentence punctuation, not ending in a particle. */
const KO_DESCRIPTOR_WORD = `[^\\s.!?,。]{0,9}[^\\s.!?,。${KO_DESCRIPTOR_PARTICLES}]\\s+`;

/** Korean qualifier (+ optional count, + up to two descriptor words) that must be followed by an input noun. */
const KO_INPUT_META_LEAD = new RegExp(
    `^(?:제공된|주어진|입력된)\\s+(?:\\d+\\s*건의\\s+)?(?=(?:${KO_DESCRIPTOR_WORD}){0,2}${KO_INPUT_NOUN}${KO_NOUN_BOUNDARY})`
);

/** English qualifier (+ optional count) that must be followed by an input noun; no descriptor words. */
const EN_INPUT_META_LEAD =
    /^The provided (?:\d+ )?(?=(?:articles|news|headlines|data|information)\b)/;

/**
 * @internal Remove a leading input-describing phrase from one generated
 * sentence — phrases that describe the INPUT instead of the market
 * (`제공된 25건의 뉴스는…`, `The provided articles…`). The prompts forbid
 * them, but the model still leaks them now and then, so the normalizer strips
 * the lead as a deterministic backstop.
 *
 * What is trimmed, precisely — all three conditions must hold:
 * 1. the text STARTS with the qualifier (Korean `제공된`/`주어진`/`입력된`
 *    followed by whitespace; English `The provided `), so the same words
 *    mid-sentence stay untouched;
 * 2. an optional count follows (Korean `N건의 `; English `N `);
 * 3. an INPUT noun follows (Korean 뉴스·기사·자료·정보·본문·데이터; English
 *    articles·news·headlines·data·information). In Korean, up to two short
 *    descriptor words (no sentence punctuation, each at most 10 characters)
 *    may sit between the count and the noun — `제공된 암호화폐 카테고리 뉴스`,
 *    `제공된 25건의 암호화폐 뉴스`. A descriptor ending in a case or topic
 *    particle (는·은·이·가·을·를·에·에서·의·도·로·와·과) is a real subject, not a
 *    descriptor, so `제공된 가이던스는 시장 뉴스에…` (company guidance) and
 *    `주어진 환경에서…` (a given environment) stay untouched. English takes no
 *    descriptor words.
 *
 * Only the qualifier (+ count) is removed; the descriptor words, the noun and
 * the rest of the sentence are kept. For English the next character is
 * capitalised so the sentence still starts like one. Returns the text
 * unchanged when it has no such lead, or when stripping it would leave
 * nothing.
 */
export function stripInputMetaLead(text: string): string {
    const koStripped = text.replace(KO_INPUT_META_LEAD, '');
    if (koStripped !== text) return koStripped.length > 0 ? koStripped : text;

    const enStripped = text.replace(EN_INPUT_META_LEAD, '');
    if (enStripped === text || enStripped.length === 0) return text;
    return `${enStripped.charAt(0).toUpperCase()}${enStripped.slice(1)}`;
}

function normalizeStringArray(raw: unknown): string[] {
    return asArray(raw)
        .map(item => asString(item))
        .filter(item => item.length > 0);
}

function normalizeNarrativeArray(raw: unknown): string[] {
    return normalizeStringArray(raw).map(stripInputMetaLead);
}

function normalizeNewsSentiment(value: unknown): NewsSentiment {
    return asEnum(value, VALID_NEWS_SENTIMENTS, 'neutral');
}

/**
 * How much one article's verdict weighs in the aggregate, by the price impact
 * the card model gave it. Every impact counts at least 1, so a run of
 * `negligible` cards still has a direction instead of a tie.
 */
const NEWS_IMPACT_WEIGHT: Readonly<Record<NewsImpact, number>> = {
    high: 4,
    medium: 3,
    low: 2,
    negligible: 1,
};

/**
 * @internal Derives the aggregate sentiment of a news flow from its per-article verdicts:
 * each card's `sentiment` is weighted by its `priceImpact` (high 4, medium 3,
 * low 2, negligible 1), bullish adds and bearish subtracts, and the sign of the
 * net decides. A net of exactly zero (a tie, or only neutral cards) is `neutral`.
 *
 * @param articles - The enriched news the analysis was run on.
 * @returns The derived sentiment, or `null` when there is no article (the caller
 * keeps its default then, since there is no verdict to read).
 */
export function deriveNewsOverallSentiment(
    articles: ReadonlyArray<{
        readonly card: Pick<NewsCardAnalysis, 'sentiment' | 'priceImpact'>;
    }>
): NewsSentiment | null {
    if (articles.length === 0) return null;
    const net = articles.reduce((sum, { card }) => {
        const weight = NEWS_IMPACT_WEIGHT[card.priceImpact] ?? 1;
        if (card.sentiment === 'bullish') return sum + weight;
        if (card.sentiment === 'bearish') return sum - weight;
        return sum;
    }, 0);
    if (net > 0) return 'bullish';
    if (net < 0) return 'bearish';
    return 'neutral';
}

function normalizeNewsCategory(value: unknown): NewsCategory {
    return asEnum(value, VALID_NEWS_CATEGORIES, 'other');
}

function normalizeNewsImpact(value: unknown): NewsImpact {
    return asEnum(value, VALID_NEWS_IMPACTS, 'negligible');
}

/** English month names (and `sept`) a model writes in place of a month number. */
const EVENT_KEY_MONTHS: Readonly<Record<string, string>> = {
    jan: '01',
    january: '01',
    feb: '02',
    february: '02',
    mar: '03',
    march: '03',
    apr: '04',
    april: '04',
    may: '05',
    jun: '06',
    june: '06',
    jul: '07',
    july: '07',
    aug: '08',
    august: '08',
    sep: '09',
    sept: '09',
    september: '09',
    oct: '10',
    october: '10',
    nov: '11',
    november: '11',
    dec: '12',
    december: '12',
};

/** The `YYYY-MM` tail an event key must end in. */
const EVENT_KEY_DATE_TAIL_RE = /^(.+)-(20\d{2})-(0[1-9]|1[0-2])$/;

/**
 * Event types that run for months, so one year-only key
 * (`us-government-shutdown-2026`) names the whole event instead of splitting it
 * into one issue per month.
 */
const YEAR_ONLY_EVENT_TYPES: ReadonlySet<string> = new Set([
    'shutdown',
    'war',
    'sanctions',
]);

/** A `-YYYY` tail with no month. */
const EVENT_KEY_YEAR_TAIL_RE = /^(.+)-(20\d{2})$/;

/**
 * Brings the date tail of a slug into `YYYY-MM`: `-2026-11-13` drops the day,
 * `-november-2026` and `-2026-november` become `-2026-11`, `-2026-9` pads the
 * month. Anything else is left for the shape check to reject.
 */
function coerceEventKeyDate(slug: string): string {
    const withDay = /^(.+)-(20\d{2})-(\d{1,2})-(\d{1,2})$/.exec(slug);
    const stripped = withDay
        ? `${withDay[1]}-${withDay[2]}-${withDay[3]}`
        : slug;
    const padded = /^(.+)-(20\d{2})-(\d)$/.exec(stripped);
    if (padded) return `${padded[1]}-${padded[2]}-0${padded[3]}`;
    const monthFirst = /^(.+)-([a-z]+)-(20\d{2})$/.exec(stripped);
    if (monthFirst && EVENT_KEY_MONTHS[monthFirst[2]] !== undefined) {
        return `${monthFirst[1]}-${monthFirst[3]}-${EVENT_KEY_MONTHS[monthFirst[2]]}`;
    }
    const yearFirst = /^(.+)-(20\d{2})-([a-z]+)$/.exec(stripped);
    if (yearFirst && EVENT_KEY_MONTHS[yearFirst[3]] !== undefined) {
        return `${yearFirst[1]}-${yearFirst[2]}-${EVENT_KEY_MONTHS[yearFirst[3]]}`;
    }
    return stripped;
}

/**
 * Reads the model's `eventKey` as `<region>-<event-type>[-<qualifier>]-<YYYY-MM>`
 * (`us-cpi-2026-11`): lowercased, every run of characters outside `a-z0-9`
 * becomes one hyphen, edge hyphens are dropped, and a date tail written with a
 * day or a month name is brought into `YYYY-MM`. Returns `null` for anything
 * that is not a string, leaves nothing (a Korean key has no ASCII letters), has
 * no `YYYY-MM` tail (a `-YYYY` tail is accepted only for a long-running event
 * type: `shutdown`, `war`, `sanctions`) or fewer than two words before it (region and event type),
 * or is longer than {@link EVENT_KEY_MAX_LENGTH} (cutting a key would make it
 * match a different event).
 */
function normalizeEventKey(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const slug = coerceEventKeyDate(
        value
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
    );
    if (slug.length === 0 || slug.length > EVENT_KEY_MAX_LENGTH) return null;
    const match = EVENT_KEY_DATE_TAIL_RE.exec(slug);
    if (match !== null) {
        return match[1].split('-').length < 2 ? null : slug;
    }
    const yearOnly = EVENT_KEY_YEAR_TAIL_RE.exec(slug);
    if (yearOnly === null) return null;
    const words = yearOnly[1].split('-');
    return words.length >= 2 &&
        words.some(word => YEAR_ONLY_EVENT_TYPES.has(word))
        ? slug
        : null;
}

/**
 * @internal Normalizes a single news-card LLM response.
 *
 * Normalize a raw LLM response string into a typed {@link NewsCardAnalysis}.
 *
 * Strips optional markdown code fences, parses JSON, and defensively normalizes
 * every field. Missing strings become `''`, missing body becomes `null`, and
 * invalid enum values fall back to conservative defaults. The market-issue
 * fields never fail the card: a missing or invalid `scope` is `single`, `topic`
 * is `other`, and `eventKey` is `null` unless the scope is `market` and the key
 * is a kebab-case slug of at most 48 characters in the form
 * `<region>-<event-type>[-<qualifier>]-<YYYY-MM>`.
 *
 * @param raw - Raw string/object from the LLM worker or cache.
 * @returns A fully-typed {@link NewsCardAnalysis}.
 * @throws {SyntaxError} When the string is not valid JSON after fence removal.
 */
export function normalizeNewsCardAnalysis(raw: unknown): NewsCardAnalysis {
    const parsed = parseLlmPayload(raw);
    const o = (asObject(parsed) ?? {}) as RawNewsCardAnalysis;

    const bodyKo =
        o.bodyKo === null || o.bodyKo === undefined
            ? null
            : typeof o.bodyKo === 'string'
              ? o.bodyKo
              : null;

    const scope = asEnum(o.scope, VALID_NEWS_CARD_SCOPES, 'single');

    return {
        titleKo: asString(o.titleKo),
        bodyKo,
        summaryKo: stripInputMetaLead(asString(o.summaryKo)),
        sentiment: normalizeNewsSentiment(o.sentiment),
        category: normalizeNewsCategory(o.category),
        priceImpact: normalizeNewsImpact(o.priceImpact),
        scope,
        topic: asEnum(o.topic, VALID_NEWS_CARD_TOPICS, 'other'),
        eventKey: scope === 'market' ? normalizeEventKey(o.eventKey) : null,
    };
}

/**
 * @internal Normalizes the news-analysis LLM response.
 *
 * Normalize a raw LLM response string into a typed {@link NewsAnalysisResponse}.
 *
 * Strips optional markdown code fences, parses JSON, and defensively normalizes
 * every field. Missing strings become `''`, missing arrays become `[]`, and
 * invalid sentiment values fall back to `"neutral"`.
 *
 * A missing or invalid `overallSentiment` takes `fallbackSentiment` (the
 * sentiment derived from the per-article verdicts, see
 * {@link deriveNewsOverallSentiment}) instead of a blind `"neutral"`; a valid
 * model value always stands. Without a fallback it is still `"neutral"`.
 *
 * @param raw - Raw string/object from the LLM worker or cache.
 * @param fallbackSentiment - Sentiment to use when the reply has no valid one.
 * @returns A fully-typed {@link NewsAnalysisResponse}.
 * @throws {SyntaxError} When the string is not valid JSON after fence removal.
 */
export function normalizeNewsAnalysisResponse(
    raw: unknown,
    fallbackSentiment: NewsSentiment = 'neutral'
): NewsAnalysisResponse {
    const parsed = parseLlmPayload(raw);
    const o = (asObject(parsed) ?? {}) as RawNewsAnalysisResponse;

    return {
        currentDriverKo: stripInputMetaLead(asString(o.currentDriverKo)),
        keyEventsKo: normalizeNarrativeArray(o.keyEventsKo),
        upcomingEventsKo: normalizeStringArray(o.upcomingEventsKo),
        overallSentiment: asEnum(
            o.overallSentiment,
            VALID_NEWS_SENTIMENTS,
            fallbackSentiment
        ),
    };
}
