import {
    MARKET_ISSUE_GENERIC_TITLE_WORDS,
    MARKET_ISSUE_OPPOSING_WORDS,
} from '@/domain/marketIssue/constants';
import type { MarketWrapMarket } from '@/domain/marketWrap/types';

export const GRAM_SIZE = 3;

/** Letters and digits of any script; spaces, punctuation and symbols drop out. */
export const NON_WORD_RE = /[^\p{L}\p{N}]+/gu;

/** Brackets and what they hold: `[속보]`, `(종합)`, `【포토】`, `<사설>`. */
const BRACKET_TAG_RE = /\[[^\]]*\]|\([^)]*\)|【[^】]*】|<[^>]*>|［[^］]*］/gu;

/**
 * A number with the unit stuck to it: `5%`, `4%대`, `720선`, `3분기`, `1,450원`,
 * `0.25%p`. Figures change from article to article and say nothing of the event.
 */
const NUMBER_RE =
    /\d[\d,.]*(?:\s*(?:%p|%|bp|포인트|분기|달러|선|대|조|억|원|배|일|월|년|차|위|명|건|곳|주|개|만|천|p))*/gu;

/** A boundary no gram crosses; replaces every cut-out span. */
const CUT = ' | ';

interface GenericWordPatterns {
    readonly test: RegExp;
    readonly cut: RegExp;
}

const genericWordPatterns = new Map<MarketWrapMarket, GenericWordPatterns>();

const escapeRegExp = (text: string): string =>
    text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

/**
 * The generic words of a market as a RegExp, compiled once per market. A word
 * counts only at the start of a space-separated token (and again right after
 * another generic word, for compounds like "코스피급락마감"): Korean glues
 * particles and suffixes onto the word ("급락세", "코스피는"), so a token prefix
 * is the word boundary, while a word buried inside another one ("종합" in
 * "종합상사") never matches. Spaces may sit between the characters of a word
 * ("뉴욕 증시"). Longest words first.
 */
function patternsOf(market: MarketWrapMarket): GenericWordPatterns {
    const cached = genericWordPatterns.get(market);
    if (cached !== undefined) return cached;
    const alternation = [...MARKET_ISSUE_GENERIC_TITLE_WORDS[market]]
        .sort((a, b) => b.length - a.length)
        .map(word => [...word].map(escapeRegExp).join('\\s*'))
        .join('|');
    const source = `(?<![\\p{L}\\p{N}])(?:${alternation})+`;
    const patterns = {
        test: new RegExp(source, 'u'),
        cut: new RegExp(source, 'gu'),
    };
    genericWordPatterns.set(market, patterns);
    return patterns;
}

export function jaccard(
    a: ReadonlySet<string>,
    b: ReadonlySet<string>
): number {
    if (a.size === 0 || b.size === 0) return 0;
    const [small, large] = a.size <= b.size ? [a, b] : [b, a];
    let shared = 0;
    for (const gram of small) if (large.has(gram)) shared += 1;
    return shared / (a.size + b.size - shared);
}

/** Whether the title carries a generic word of the market at a token start. */
export function hasGenericWord(
    title: string,
    market: MarketWrapMarket
): boolean {
    return patternsOf(market).test.test(title.toLowerCase());
}

/**
 * The character 2- and 3-grams of a title's event words: bracket tags, numbers
 * with their units and the market's generic words are cut out (each cut is a
 * boundary no gram crosses), then spaces and punctuation are ignored like in the
 * plain title comparison. An empty set means the title says nothing but generic
 * words and figures.
 */
export function eventGrams(
    title: string,
    market: MarketWrapMarket
): Set<string> {
    const cut = title
        .toLowerCase()
        .replace(BRACKET_TAG_RE, CUT)
        .replace(NUMBER_RE, CUT)
        .replace(patternsOf(market).cut, CUT)
        .replace(/\s+/gu, '');
    const grams = new Set<string>();
    for (const segment of cut.split(NON_WORD_RE)) {
        const chars = [...segment];
        for (const size of [2, GRAM_SIZE]) {
            for (let i = 0; i + size <= chars.length; i += 1) {
                grams.add(chars.slice(i, i + size).join(''));
            }
        }
    }
    return grams;
}

/**
 * The sides of the opposing pairs (`MARKET_ISSUE_OPPOSING_WORDS`) a title
 * carries, as the words themselves. A title carrying both sides of a pair is
 * mixed and takes no side of it.
 */
export function directionWords(title: string): ReadonlySet<string> {
    const compact = title.toLowerCase().replace(/\s+/gu, '');
    const sides = new Set<string>();
    for (const [left, right] of MARKET_ISSUE_OPPOSING_WORDS) {
        const hasLeft = compact.includes(left);
        const hasRight = compact.includes(right);
        if (hasLeft !== hasRight) sides.add(hasLeft ? left : right);
    }
    return sides;
}

/**
 * Whether two direction sets are opposite on some pair: one holds one side of
 * the pair and the other holds the other side.
 */
export function directionsOppose(
    a: ReadonlySet<string>,
    b: ReadonlySet<string>
): boolean {
    return MARKET_ISSUE_OPPOSING_WORDS.some(
        ([left, right]) =>
            (a.has(left) && b.has(right)) || (a.has(right) && b.has(left))
    );
}

/**
 * The direction of several titles together: a side counts only when none of the
 * titles carries the other side of its pair, so a cluster that reports both a
 * 매수 and a 매도 sidecar opposes neither.
 */
export function combineDirections(
    sets: readonly ReadonlySet<string>[]
): ReadonlySet<string> {
    const all = new Set(sets.flatMap(set => [...set]));
    for (const [left, right] of MARKET_ISSUE_OPPOSING_WORDS) {
        if (all.has(left) && all.has(right)) {
            all.delete(left);
            all.delete(right);
        }
    }
    return all;
}
