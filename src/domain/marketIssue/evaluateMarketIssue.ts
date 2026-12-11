import { maxOf } from '@/domain/extent';
import {
    MARKET_ISSUE_KR_ONLY_METRICS,
    MARKET_ISSUE_TOPICS,
} from '@/domain/marketIssue/constants';
import { resolveMarketIssueThresholds } from '@/domain/marketIssue/resolveThresholds';
import type {
    EvaluateMarketIssueInput,
    MarketIssueArticle,
    MarketIssueEvaluation,
    MarketIssueReaction,
    MarketIssueStage,
    MarketIssueThresholdOverrides,
    MarketIssueThresholds,
    MarketIssueVerdict,
} from '@/domain/marketIssue/types';

const HOUR_MS = 60 * 60 * 1000;

/** Absorbs the float error of `0.3 - 0.1` so a value exactly at a threshold passes. */
const EPSILON = 1e-9;

/** How the reaction gate came out. */
type ReactionGate =
    | { readonly kind: 'pass'; readonly reason: string }
    | { readonly kind: 'wait' }
    | { readonly kind: 'fail' };

/**
 * Distinct outlets that reported within the sliding confirmation window: the
 * last `outletWindowHours` ending at `nowMs`. A cluster that opened with one
 * outlet's preview a day ahead still confirms once enough outlets pile in. An
 * article with an unreadable time, no outlet name, or published after `nowMs`
 * does not count.
 */
function confirmingOutlets(
    articles: readonly MarketIssueArticle[],
    nowMs: number,
    thresholds: MarketIssueThresholds
): number {
    const dated = articles
        .map(article => ({
            outlet: article.outlet.trim().toLowerCase(),
            at: Date.parse(article.publishedAt),
        }))
        .filter(
            article =>
                article.outlet !== '' &&
                Number.isFinite(article.at) &&
                article.at <= nowMs
        );
    if (dated.length === 0) return 0;
    // An unreadable `now` (passed as Infinity) anchors the window on the newest article.
    const windowEnd = Number.isFinite(nowMs)
        ? nowMs
        : maxOf(dated.map(article => article.at));
    const windowStart = windowEnd - thresholds.outletWindowHours * HOUR_MS;
    return new Set(
        dated.filter(article => article.at >= windowStart).map(a => a.outlet)
    ).size;
}

/** One reaction as a multiple of its threshold; only a rise counts for `vix`. */
function reactionRatio(
    reaction: MarketIssueReaction,
    thresholds: MarketIssueThresholds
): number {
    if (!Number.isFinite(reaction.value)) return 0;
    const move =
        reaction.metric === 'vix'
            ? Math.max(reaction.value, 0)
            : Math.abs(reaction.value);
    return move / thresholds.reaction[reaction.metric];
}

/**
 * Crypto trades around the clock, so a `crypto` topic issue is never waiting
 * for a market to open: BTC is always measurable.
 */
function effectiveMarketsClosed(input: EvaluateMarketIssueInput): boolean {
    return input.marketsClosed && input.topic !== 'crypto';
}

/**
 * Whether the evaluation reads this reaction: a `'us'` evaluation does not read the
 * Korean cash-market indices, and with no market open only `btc` counts.
 */
function isReadMetric(
    input: EvaluateMarketIssueInput,
    reaction: MarketIssueReaction
): boolean {
    if (input.marketsClosed) return reaction.metric === 'btc';
    if (input.market === 'kr') return true;
    return !MARKET_ISSUE_KR_ONLY_METRICS.includes(reaction.metric);
}

/**
 * The strongest reaction as a multiple of its threshold. With no market open
 * only `btc` is read; a `crypto` topic issue reads only `btc`, against
 * `cryptoBtcReaction`, so an equity move of the same hour cannot confirm it.
 */
function strongestReaction(
    input: EvaluateMarketIssueInput,
    thresholds: MarketIssueThresholds
): number {
    if (input.topic === 'crypto') {
        return input.reactions
            .filter(reaction => reaction.metric === 'btc')
            .reduce(
                (max, reaction) =>
                    Number.isFinite(reaction.value)
                        ? Math.max(
                              max,
                              Math.abs(reaction.value) /
                                  thresholds.cryptoBtcReaction
                          )
                        : max,
                0
            );
    }
    return input.reactions
        .filter(reaction => isReadMetric(input, reaction))
        .reduce(
            (max, reaction) =>
                Math.max(max, reactionRatio(reaction, thresholds)),
            0
        );
}

function surpriseExceeded(
    input: EvaluateMarketIssueInput,
    thresholds: MarketIssueThresholds
): boolean {
    const { surprise } = input;
    if (input.topic !== 'macro_surprise' || surprise === undefined) {
        return false;
    }
    return (
        Number.isFinite(surprise.diff) &&
        Math.abs(surprise.diff) + EPSILON >=
            thresholds.surprise[surprise.indicator]
    );
}

function reactionGate(
    input: EvaluateMarketIssueInput,
    strength: number,
    thresholds: MarketIssueThresholds
): ReactionGate {
    if (input.previous !== undefined && input.previous.stage !== 'end') {
        return { kind: 'pass', reason: 'continuing_issue' };
    }
    if (input.scheduled) {
        return { kind: 'pass', reason: 'scheduled_event' };
    }
    if (input.topic === 'market_structure' && input.officialSource) {
        return { kind: 'pass', reason: 'official_source' };
    }
    if (surpriseExceeded(input, thresholds)) {
        return { kind: 'pass', reason: 'surprise_over_threshold' };
    }
    if (strength + EPSILON >= 1) {
        return { kind: 'pass', reason: 'reaction_over_threshold' };
    }
    return effectiveMarketsClosed(input) ? { kind: 'wait' } : { kind: 'fail' };
}

interface StageStep {
    readonly stage: MarketIssueStage;
    readonly stageChanged: boolean;
    readonly reason: string | null;
}

/**
 * The stage after a passing evaluation. A first pass is `start`. After that the
 * strongest reaction against the previous peak decides: at least
 * `escalateRatio` times it is `escalate`, below `easeRatio` times it is `ease`
 * (not judged while no market is open: nothing but `btc` is measured then).
 * An issue that ended and passes again starts over.
 */
function nextStage(
    input: EvaluateMarketIssueInput,
    strength: number,
    thresholds: MarketIssueThresholds
): StageStep {
    const { previous } = input;
    if (previous === undefined || previous.stage === 'end') {
        return { stage: 'start', stageChanged: true, reason: 'stage_start' };
    }
    const { peak } = previous;
    const escalating =
        peak > 0
            ? strength + EPSILON >= peak * thresholds.escalateRatio
            : strength + EPSILON >= 1;
    const easing =
        !effectiveMarketsClosed(input) &&
        peak > 0 &&
        strength < peak * thresholds.easeRatio;
    const stage: MarketIssueStage = escalating
        ? 'escalate'
        : easing
          ? 'ease'
          : previous.stage;
    return {
        stage,
        stageChanged: stage !== previous.stage,
        reason: stage === previous.stage ? null : `stage_${stage}`,
    };
}

/**
 * Decides whether a cluster of news about one event is a major market issue, and
 * which stage it is in. Pure: the caller measures the reactions and passes them in.
 *
 * Gates, all of which must pass:
 * 1. Topic: one of the nine market-wide categories, never `other`.
 * 2. Confirmation: at least `MARKET_ISSUE_THRESHOLDS.minOutlets` distinct outlets
 *    within a sliding window of the last `outletWindowHours` ending at `now`
 *    (not the window after the first article: a cluster that opened with one
 *    outlet's preview a day ahead must still be able to confirm).
 * 3. Reaction: any one of the `MARKET_ISSUE_THRESHOLDS.reaction` moves, which the
 *    following replace: a scheduled event, an `officialSource` for
 *    `market_structure`, a `macro_surprise` whose `surprise` is over its
 *    threshold, or the cluster already being an issue (`previous` set
 *    and not at stage `end`: an ended issue needs a reaction again). The
 *    outlet gate still applies to all of them.
 *
 * `reject` on a cluster that already is an issue (`previous` set) means a
 * coverage lull (too few outlets in the window, or no reaction left), not that
 * the event ended: the verdict holds the previous stage, and only the caller's
 * 48-hours-without-articles rule retires the issue.
 *
 * `input.market: 'kr'` swaps the reaction thresholds for the Korean ones (KOSPI and
 * KOSDAQ 1.0% and 1.5%, KOSPI 200 futures 0.8%, won 0.5%; see
 * `MARKET_ISSUE_KR_REACTION_THRESHOLDS`) and also reads the `kospi` and `kosdaq`
 * reactions, which a `'us'` evaluation ignores. Topics, the outlet gate, the
 * scheduled-event pass-through (a 금통위 meeting) and the stages are the same.
 *
 * A `crypto` topic reads only `btc`, against `cryptoBtcReaction`, and is never
 * held back by `marketsClosed` (BTC trades around the clock).
 *
 * With `marketsClosed` only `btc` is read; without a passing `btc` and with no
 * replacement for the reaction, the verdict is `candidate`, not `reject`: the
 * caller keeps it off the screen and evaluates again after the next open.
 *
 * Stages: a first `pass` is `start`; later `escalate` when `strength` reaches
 * `escalateRatio` times `previous.peak`, `ease` when it falls below `easeRatio`
 * times it. `end` is never returned: the caller retires an issue after 48 hours
 * without new articles. The caller stores `strength` as the new `peak` when it is higher.
 *
 * @param input - The cluster, its measured reactions and its previous state.
 * @param thresholdOverrides - Optional override of `MARKET_ISSUE_THRESHOLDS`
 *   (`reaction` and `surprise` may be partial), for replays and tests.
 * @returns The verdict, stage, whether the stage changed, strength and reason codes.
 */
export function evaluateMarketIssue(
    input: EvaluateMarketIssueInput,
    thresholdOverrides?: MarketIssueThresholdOverrides
): MarketIssueEvaluation {
    const thresholds = resolveMarketIssueThresholds(
        thresholdOverrides,
        input.market
    );
    const strength = strongestReaction(input, thresholds);
    const reasons: string[] = [];
    const held = (verdict: MarketIssueVerdict): MarketIssueEvaluation => ({
        verdict,
        stage: input.previous?.stage ?? 'start',
        stageChanged: false,
        strength,
        reasons,
    });

    if (!MARKET_ISSUE_TOPICS.some(topic => topic === input.topic)) {
        reasons.push('topic_not_market_wide');
        return held('reject');
    }
    const nowMs = Date.parse(input.now);
    const outlets = confirmingOutlets(
        input.articles,
        Number.isFinite(nowMs) ? nowMs : Infinity,
        thresholds
    );
    if (outlets < thresholds.minOutlets) {
        reasons.push(`outlets_below_minimum:${outlets}`);
        return held('reject');
    }
    reasons.push(`outlets_confirmed:${outlets}`);

    const gate = reactionGate(input, strength, thresholds);
    if (gate.kind === 'fail') {
        reasons.push('reaction_below_threshold');
        return held('reject');
    }
    if (gate.kind === 'wait') {
        reasons.push('markets_closed_awaiting_open');
        return held('candidate');
    }
    reasons.push(gate.reason);

    const step = nextStage(input, strength, thresholds);
    if (step.reason !== null) reasons.push(step.reason);
    return {
        verdict: 'pass',
        stage: step.stage,
        stageChanged: step.stageChanged,
        strength,
        reasons,
    };
}
