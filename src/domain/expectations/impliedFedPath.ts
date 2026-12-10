import type {
    FedFundsContract,
    FedPathMeeting,
    FedPathOutcome,
    ImpliedFedPathInput,
} from '@/domain/expectations/types';

/** One policy step in percent: the target range is 25bp wide. */
const STEP = 0.25;
/** A meeting with fewer days left in its month than this reads the next month's contract. */
const LATE_MEETING_DAYS = 7;
/** Probabilities below this are dropped from the tree (float noise). */
const MIN_PROB = 1e-9;
/** Rounds a rate to this many decimals so range bounds stay exact multiples of a step. */
const BOUND_DECIMALS = 1e6;

const MONTH_RE = /^(\d{4})-(\d{2})$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

interface MeetingDate {
    readonly text: string;
    readonly month: string;
    /** Day of the month on which the decision is made. */
    readonly day: number;
    readonly daysInMonth: number;
}

function parseMeeting(text: string): MeetingDate | null {
    const match = DATE_RE.exec(text);
    if (match === null) return null;
    const [year, month, day] = [match[1], match[2], match[3]].map(Number);
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (month < 1 || month > 12 || day < 1 || day > daysInMonth) return null;
    return { text, month: text.slice(0, 7), day, daysInMonth };
}

function nextMonth(month: string): string {
    const match = MONTH_RE.exec(month);
    if (match === null) return month;
    const year = Number(match[1]);
    const index = Number(match[2]);
    return index === 12
        ? `${year + 1}-01`
        : `${year}-${String(index + 1).padStart(2, '0')}`;
}

function previousMonth(month: string): string {
    const match = MONTH_RE.exec(month);
    if (match === null) return month;
    const year = Number(match[1]);
    const index = Number(match[2]);
    return index === 1
        ? `${year - 1}-12`
        : `${year}-${String(index - 1).padStart(2, '0')}`;
}

/** Month → average rate in percent (`100 - price`), from the usable contracts; the first quote of a month wins. */
function monthlyRates(
    contracts: readonly FedFundsContract[]
): ReadonlyMap<string, number> {
    const rates = new Map<string, number>();
    for (const { month, price } of contracts) {
        if (!MONTH_RE.test(month) || !Number.isFinite(price)) continue;
        if (!rates.has(month)) rates.set(month, 100 - price);
    }
    return rates;
}

/**
 * The rate a meeting leaves in force, or `null` when it cannot be derived
 * reliably: a late meeting (`N - d < 7`, including one on the last day of
 * the month) whose next month has no contract or holds a meeting itself
 * (dividing by a few days would turn a price tick into percents), a missing
 * own-month contract, or a non-finite result. `monthlyRates` already drops
 * non-finite prices, and a late meeting never reaches the division, so the
 * divisor is at least `LATE_MEETING_DAYS` days.
 */
function postMeetingRate(
    meeting: MeetingDate,
    preRate: number,
    rates: ReadonlyMap<string, number>,
    meetingMonths: ReadonlySet<string>
): number | null {
    const daysAfter = meeting.daysInMonth - meeting.day;
    if (daysAfter < LATE_MEETING_DAYS) {
        const following = nextMonth(meeting.month);
        const followingRate = rates.get(following);
        if (followingRate === undefined || meetingMonths.has(following)) {
            return null;
        }
        return followingRate;
    }
    const monthRate = rates.get(meeting.month);
    if (monthRate === undefined) return null;
    const post =
        (monthRate * meeting.daysInMonth - preRate * meeting.day) / daysAfter;
    return Number.isFinite(post) ? post : null;
}

/**
 * The rate in force before the first meeting. A known EFFR is used as is;
 * without one, the implied average of the month before the first meeting's
 * month (no undecided meeting falls in it, so its average is the rate in force).
 */
function anchorRate(
    effr: number | null,
    first: MeetingDate,
    rates: ReadonlyMap<string, number>
): number | null {
    if (effr !== null) return Number.isFinite(effr) ? effr : null;
    return rates.get(previousMonth(first.month)) ?? null;
}

/** Splits an expected change in steps between its two neighbouring whole steps. */
function stepSplit(expectedSteps: number): ReadonlyMap<number, number> {
    const low = Math.floor(expectedSteps);
    const high = expectedSteps - low;
    return new Map([
        [low, 1 - high],
        [low + 1, high],
    ]);
}

/** Convolves the lower-bound distribution (keyed by step offset) with one meeting's step split. */
function advance(
    distribution: ReadonlyMap<number, number>,
    split: ReadonlyMap<number, number>
): Map<number, number> {
    const next = new Map<number, number>();
    let total = 0;
    for (const [offset, prob] of distribution) {
        for (const [change, changeProb] of split) {
            const joint = prob * changeProb;
            if (joint < MIN_PROB) continue;
            next.set(offset + change, (next.get(offset + change) ?? 0) + joint);
            total += joint;
        }
    }
    // Renormalise after dropping noise so the outcomes sum to 1.
    for (const [offset, prob] of next) next.set(offset, prob / total);
    return next;
}

function toOutcomes(
    distribution: ReadonlyMap<number, number>,
    lower: number
): FedPathOutcome[] {
    return [...distribution]
        .sort(([a], [b]) => a - b)
        .map(([offset, prob]) => {
            const bound =
                Math.round((lower + offset * STEP) * BOUND_DECIMALS) /
                BOUND_DECIMALS;
            return {
                lower: bound,
                upper:
                    Math.round((bound + STEP) * BOUND_DECIMALS) /
                    BOUND_DECIMALS,
                prob,
            };
        });
}

/**
 * Reads the fed funds path the futures prices imply, meeting by meeting, as a
 * probability tree over 25bp target ranges (the standard fed-funds-futures
 * method).
 *
 * A contract settles on the month's average effective rate, so
 * `r_month = 100 - price`. For a meeting on day `d` of a month with `N` days
 * (the new rate applies from day `d + 1`, so `N - d` days) the rate the meeting
 * leaves in force is
 *
 *     r_post = (r_month * N - r_pre * d) / (N - d)
 *
 * where `r_pre` is the rate in force entering the month: the previous
 * meeting's `r_post`, or for the first meeting the EFFR (with no EFFR, the
 * implied average of the month before the first meeting's month). A late
 * meeting (`N - d < 7`) would divide by a few days and amplify price noise, so
 * its `r_post` is the next month's average instead (`100 - price` of the next
 * month). When that month has no contract or holds a meeting itself, the
 * post-meeting rate cannot be derived reliably and the result is `null`. The
 * own-month formula therefore always divides by at least 7 days.
 *
 * The expected change of a meeting in steps is `(r_post - r_pre) / 0.25`, split
 * between its two neighbouring whole steps (an expected +0.76 step is a 76%
 * chance of +1 and 24% of 0). The splits of the meetings are chained into a tree
 * over target ranges, each meeting applying its split to every range reached
 * before it; the expected rate after each meeting is therefore the futures'
 * `r_post`. This is the futures' unconditional expectation; it does not model
 * a change that depends on the previous decision. Probabilities are not rounded.
 *
 * The result is `null` when a needed contract month is missing, a late meeting
 * has no usable next month (above), a meeting date or the EFFR is invalid, two
 * meetings fall in the same month, or any arithmetic result is not finite.
 * Probabilities below 1e-9 are dropped and each meeting's outcomes renormalised. An empty
 * `meetings` gives an empty path.
 *
 * @param input - Contracts, undecided meeting dates, the current target range and the EFFR.
 * @returns One entry per meeting in date order, or `null` when the path cannot be read.
 */
export function impliedFedPath({
    contracts,
    meetings,
    currentTarget,
    effr,
}: ImpliedFedPathInput): FedPathMeeting[] | null {
    const parsed = meetings.map(parseMeeting);
    const valid = parsed.filter(
        (meeting): meeting is MeetingDate => meeting !== null
    );
    if (valid.length !== meetings.length) return null;
    const dated = valid.toSorted((a, b) => a.text.localeCompare(b.text));
    if (dated.length === 0) return [];
    const meetingMonths = new Set(dated.map(meeting => meeting.month));
    if (meetingMonths.size !== dated.length) return null;

    const rates = monthlyRates(contracts);
    let preRate = anchorRate(effr, dated[0], rates);
    if (preRate === null) return null;

    let distribution: ReadonlyMap<number, number> = new Map([[0, 1]]);
    const path: FedPathMeeting[] = [];
    for (const meeting of dated) {
        const postRate = postMeetingRate(
            meeting,
            preRate,
            rates,
            meetingMonths
        );
        if (postRate === null) return null;
        const expectedSteps = (postRate - preRate) / STEP;
        if (!Number.isFinite(expectedSteps)) return null;
        distribution = advance(distribution, stepSplit(expectedSteps));
        path.push({
            meeting: meeting.text,
            outcomes: toOutcomes(distribution, currentTarget.lower),
            expectedRate: postRate,
        });
        preRate = postRate;
    }
    return path;
}
