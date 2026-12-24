/**
 * Types of the market wrap-up article (a daily after-the-close write-up of one
 * market). The consumer builds a {@link MarketWrapInput} from its own table
 * snapshot, so every number here is a finished display string: the model copies
 * numbers from it and never computes any.
 */

/** Which article of the day: the after-the-close wrap-up or the short pre-open one. */
export type MarketWrapSession = 'close' | 'preopen';

/** Which market an article is about. Absent on an input means `'us'`. */
export type MarketWrapMarket = 'us' | 'kr';

/** What one paragraph of the after-the-close article is about. */
export type MarketWrapTopic =
    | 'drivers'
    | 'sectors_stocks'
    | 'news'
    | 'macro'
    | 'expectations'
    | 'next_session';

/**
 * What one paragraph of the pre-open article is about. `expectations` is shared
 * with {@link MarketWrapTopic}.
 */
export type MarketWrapPreopenTopic =
    | 'overnight_futures'
    | 'news'
    | 'premarket'
    | 'today_schedule'
    | 'expectations';

/** One table row: an index, a sector, an asset or a rate. */
export interface MarketWrapRow {
    /** Korean display name, e.g. the index or sector name. */
    readonly label: string;
    /** Level or rate, already formatted for display. */
    readonly value: string;
    /** Day change with sign and percent sign as displayed, or `null` when the source has none. */
    readonly changePct: string | null;
    /** Free qualifier shown beside the row (an as-of date), or `null`. */
    readonly note: string | null;
}

/** One sector group of the market page (e.g. 성장, 경기민감, 방어) and its members' average day change. */
export interface MarketWrapSectorGroupMove {
    /** Korean group name as the market page shows it. */
    readonly label: string;
    /** Korean names of the sector rows in the group, in table order. */
    readonly members: readonly string[];
    /** Average day change of the members, with sign and percent sign as displayed. */
    readonly averageChangePct: string;
}

/**
 * How the session moved across the sector table, computed by the consumer from
 * the same sector ETFs the market page shows: how many rose or fell, and each
 * page group's average. It lets the article say in words where the market
 * leaned (growth, cyclical or defensive) instead of going through every row.
 */
export interface MarketWrapSectorFlow {
    readonly advancing: number;
    readonly declining: number;
    readonly unchanged: number;
    /** Empty when the market page shows no groups. */
    readonly groups: readonly MarketWrapSectorGroupMove[];
}

/** An economic release published during the session. */
export interface MarketWrapReleasedEvent {
    readonly name: string;
    /** Released value, already formatted. */
    readonly actual: string;
    readonly estimate: string | null;
    readonly previous: string | null;
    /** One-line interpretation the consumer already holds, or `null`. */
    readonly interpretation: string | null;
}

/** One entry of the next-session schedule. */
export interface MarketWrapScheduleItem {
    readonly label: string;
    /** Time, timing or estimate, already formatted, or `null`. */
    readonly detail: string | null;
}

/** What is scheduled for the next trading day. */
export interface MarketWrapNextSession {
    /** Date label of the next trading day, e.g. `12월 10일`. */
    readonly dateLabel: string;
    readonly economic: readonly MarketWrapScheduleItem[];
    readonly earnings: readonly MarketWrapScheduleItem[];
    readonly exDividends: readonly MarketWrapScheduleItem[];
}

/** A news article the writer may cite for a cause. */
export interface MarketWrapArticle {
    /** Id the writer returns in `sourceIds`. */
    readonly id: string;
    /** Outlet name, as the writer should name it. */
    readonly publisher: string;
    readonly title: string;
    readonly summary: string;
    /**
     * When the article was published, as the article may write it, for example
     * `12월 13일(토) 09:10`. Absent: not printed. Lets the news paragraph name the
     * day of an item when the news window spans a weekend or holiday.
     */
    readonly publishedLabel?: string;
    /**
     * `true` when the article was published before the session's regular close,
     * so its levels, moves and investor amounts describe the session as it stood
     * then, not the close. Absent or `false`: nothing is printed.
     */
    readonly beforeClose?: boolean;
}

/**
 * The period the articles cover. Absent: no news-window section, and the news
 * paragraph is written as the news of the day.
 */
export interface MarketWrapNewsWindow {
    /** Where the window starts, as the article may write it, for example `12월 12일(금) 장 마감`. */
    readonly sinceLabel: string;
    /**
     * `true` when the window spans a weekend or a market holiday; the news
     * paragraph then gathers what happened while the market was closed, by day.
     */
    readonly spansBreak: boolean;
}

/** The consumer's existing news digest for the market. */
export interface MarketWrapNewsDigest {
    readonly currentDriver: string;
    readonly keyEvents: readonly string[];
}

/**
 * Where an expectation comes from. Only `'futures'` prices a view in, so only
 * it may be called priced in; the others are what participants expect.
 */
export type MarketWrapExpectationSourceKind =
    'futures' | 'prediction_market' | 'bond_market' | 'cftc' | 'derivatives';

/** What one source says the market expects about one subject, as display text. */
export interface MarketWrapExpectation {
    /** Korean name of the subject, e.g. the meeting or release. */
    readonly label: string;
    readonly sourceKind: MarketWrapExpectationSourceKind;
    /** Outcomes with their probabilities, already rendered, e.g. `동결 25%, 25bp 인상 75%`. */
    readonly outcomes: string;
    /** When the figures were taken, already formatted. */
    readonly asOf: string;
    /** How much the market already reflects, already phrased, or `null`. Only for `'futures'`. */
    readonly reflection: string | null;
    /**
     * The calendar consensus of a macro release (what economists expect, for
     * example `0.3%`), already formatted, or absent. The article writes it as
     * 시장 예상치 beside the odds; it is not a probability, not what the odds
     * imply and never priced in.
     */
    readonly estimate?: string | null;
    /**
     * How often the top bucket of this kind of expectation turned out right, as one
     * finished line (for example `지난 6번 중 4번 가장 높은 구간이 맞았어요`), or absent.
     * Counted by the consumer from its own stored results; the article may quote it
     * and never computes, extends or applies it to this time.
     */
    readonly trackRecord?: string | null;
}

/** What the US session did overnight, as context for the Korean market. */
export interface MarketWrapUsOvernight {
    /** One-line recap of the US session, already phrased (numbers as displayed), or `null`. */
    readonly summary: string | null;
    /** US index and rate rows (S&P 500, 나스닥, 미국 10년 국채 금리...). */
    readonly rows: readonly MarketWrapRow[];
}

/** An ongoing major market issue the consumer already tracks. */
export interface MarketWrapActiveIssue {
    readonly title: string;
    /** The only facts the article may state about the issue. */
    readonly summary: string;
    /** Issue category, as the consumer names it. */
    readonly topic: string;
    /** When the issue was first seen, already formatted. */
    readonly firstSeenAt: string;
}

/** A company's result reported during the session, as finished display text. */
export interface MarketWrapEarningsResult {
    /** Korean company name as the article should write it. */
    readonly label: string;
    /**
     * The result as one finished line: figures against their estimates and the
     * share-price reaction, every number already formatted (for example
     * `주당순이익 <값>(예상 <값>), 매출 <값>(예상 <값>), 정규장 <변동률>`). The
     * article copies these numbers and computes none.
     */
    readonly detail: string;
}

/** One stored article summary of a remark, citable by its `sourceId`. */
export interface MarketWrapRemarkItem {
    /** What the article says the person said, as stored. The only facts the article may state. */
    readonly summary: string;
    /** Outlet name, as the writer should name it. */
    readonly outlet: string;
    /** Id the writer returns in `sourceIds`; same role as {@link MarketWrapArticle.id}. */
    readonly sourceId: string;
}

/** What one official (a central banker, a minister, a president) said during the session. */
export interface MarketWrapRemark {
    /** The person's name as the article should write it. */
    readonly speaker: string;
    /** The person's title, for example `연준 의장`. */
    readonly role: string;
    /** Name of the scheduled event the remark belongs to, or `null` when it came without one. */
    readonly event: string | null;
    readonly items: readonly MarketWrapRemarkItem[];
}

/** Everything the writer is allowed to know about one session. */
export interface MarketWrapInput {
    /** Absent or `'close'`: the after-the-close wrap-up. The pre-open article takes {@link MarketWrapPreopenInput}. */
    readonly session?: 'close';
    /**
     * Absent or `'us'`: the U.S. wrap-up. `'kr'`: the Korean (KRX) wrap-up, written
     * with its own prompts. `fx`, `investorFlows`, `futures` and `usOvernight` are
     * for `'kr'` only (see `validateMarketWrapInput`). For `'kr'` the `indices`
     * hold 코스피 and 코스닥 (and 코스피 200), the `sectors` the KRX sectors, the
     * `treasury` the Korean bond yields when the consumer has them, the
     * `releasedEvents` and `nextSession.economic` the Korean calendar.
     */
    readonly market?: MarketWrapMarket;
    /** Date label of the session, e.g. `12월 9일`. */
    readonly dateLabel: string;
    /** `true` when the regular session ended early. */
    readonly earlyClose: boolean;
    readonly indices: readonly MarketWrapRow[];
    readonly sectors: readonly MarketWrapRow[];
    /** Breadth and group averages of the sector table. Absent: no flow lines under the sectors. */
    readonly sectorFlow?: MarketWrapSectorFlow;
    /**
     * Closing price and day change of the market's largest companies, as the
     * market page lists them (for example `- 애플: 251.30달러 (+1.20%)`). Each
     * `label` is the company's Korean name and `note` may name its sector. Absent
     * or empty: no block, and the prompts render as they always did. The article
     * may name the notable ones in `sectors_stocks`, with a reason only from an
     * article.
     */
    readonly stockMoves?: readonly MarketWrapRow[];
    /** Non-index assets such as gold. */
    readonly assets: readonly MarketWrapRow[];
    /** Treasury yields. */
    readonly treasury: readonly MarketWrapRow[];
    readonly releasedEvents: readonly MarketWrapReleasedEvent[];
    readonly nextSession: MarketWrapNextSession;
    /** Earlier machine summary of the market, or `null`. Not a source for causes. */
    readonly briefingSummary: string | null;
    /** Earlier news digest, or `null`. Not a source for causes. */
    readonly newsDigest: MarketWrapNewsDigest | null;
    /** The only sources a cause may come from. */
    readonly articles: readonly MarketWrapArticle[];
    /** The period the articles cover. Absent: no news-window section. */
    readonly newsWindow?: MarketWrapNewsWindow;
    /** What markets expect, by source. Absent or empty: no expectations paragraph. */
    readonly expectations?: readonly MarketWrapExpectation[];
    /**
     * Names of data sources the consumer could not load (`'earnings'`,
     * `'ex_dividend'`, `'treasury'`, `'briefing'`, `'news'`, `'gold'`,
     * `'expectations'`...). An empty section of the input for such a source means
     * unknown, not none, so the writer must not say nothing is scheduled. Absent
     * or empty: every source loaded.
     */
    readonly missing?: readonly string[];
    /**
     * Ongoing major issues. Absent or empty: no issues block. The article may
     * name at most 2 by title (the drivers paragraph of a close article, the
     * today_schedule paragraph of a pre-open one), with only the facts of the
     * issue's `summary`.
     */
    readonly activeIssues?: readonly MarketWrapActiveIssue[];
    /**
     * Results of companies that reported during the session. For the U.S. article
     * these are earnings against estimates with the share-price reaction; for the
     * Korean one (`market: 'kr'`) they are provisional results (잠정 실적) filed on
     * DART on the session date, with no estimate and no known filing time. Absent
     * or empty: no block. The article may state only what each `detail` prints.
     */
    readonly todayEarnings?: readonly MarketWrapEarningsResult[];
    /**
     * What officials said during the session, from stored article summaries
     * (either market). Absent, empty, or with no items: no block. The article
     * attributes each remark to its outlet and cites the item's `sourceId`.
     */
    readonly remarks?: readonly MarketWrapRemark[];
    /** `'kr'` only. Exchange rates (원/달러, 원/엔...) with the day change. Absent or empty: no section. */
    readonly fx?: readonly MarketWrapRow[];
    /**
     * `'kr'` only. Net buying by investor group (외국인, 기관, 개인) as the day's
     * signed amount, for example `-3,200억원` (negative: net selling). Absent or
     * empty: no section; the consumer may not have it.
     */
    readonly investorFlows?: readonly MarketWrapRow[];
    /** `'kr'` only. KOSPI 200 futures against the previous close. Absent or empty: no section. */
    readonly futures?: readonly MarketWrapRow[];
    /** `'kr'` only. What the U.S. session did, as context (never a source for a cause). Absent: no section. */
    readonly usOvernight?: MarketWrapUsOvernight;
}

/** Where the previous session closed, as one recap line. */
export interface MarketWrapPreviousClose {
    /** One-line recap of the previous session, already phrased (numbers as displayed). */
    readonly summary: string;
    /** Link to the recap article. For the consumer; the model never sees it. */
    readonly url?: string;
}

/**
 * Everything the pre-open writer is allowed to know before the regular session
 * of one day opens. Same convention as {@link MarketWrapInput}: every number is a
 * finished display string.
 */
export interface MarketWrapPreopenInput {
    readonly session: 'preopen';
    /**
     * Absent or `'us'`: the U.S. pre-open note. `'kr'`: the Korean one, written
     * about 08:00 KST before the 09:00 open. For `'kr'`, `futures` are the KOSPI 200
     * futures (night session or pre-open), `premarketMovers` the 08:00 pre-market
     * movers when the consumer has them, and `today` the Korean schedule.
     * `fx`, `investorFlows` and `usOvernight` are for `'kr'` only.
     */
    readonly market?: MarketWrapMarket;
    /** Date label of the session that is about to open, e.g. `12월 10일`. */
    readonly dateLabel: string;
    /** `true` when today's regular session ends early. */
    readonly earlyClose: boolean;
    /** Index futures (ES, NQ, YM, RTY) against the previous close. */
    readonly futures: readonly MarketWrapRow[];
    /** Pre-market movers. A cause may be written only from `articles`. */
    readonly premarketMovers?: readonly MarketWrapRow[];
    /** Today's schedule: economic releases in Korean time, earnings before the open, ex-dividends. `dateLabel` is today's date. */
    readonly today: MarketWrapNextSession;
    /** One-line recap of the previous session, or absent. */
    readonly previousClose?: MarketWrapPreviousClose;
    /** What markets expect, by source. Absent or empty: no expectations paragraph. */
    readonly expectations?: readonly MarketWrapExpectation[];
    /** The only sources a cause may come from. Absent: none. */
    readonly articles?: readonly MarketWrapArticle[];
    /** The period the articles cover. Same meaning as {@link MarketWrapInput.newsWindow}. */
    readonly newsWindow?: MarketWrapNewsWindow;
    /** Names of data sources the consumer could not load; same meaning as {@link MarketWrapInput.missing}. */
    readonly missing?: readonly string[];
    /**
     * Ongoing major issues. Absent or empty: no issues block. The article may
     * name at most 2 by title (the drivers paragraph of a close article, the
     * today_schedule paragraph of a pre-open one), with only the facts of the
     * issue's `summary`.
     */
    readonly activeIssues?: readonly MarketWrapActiveIssue[];
    /**
     * Results reported after the previous close: overnight earnings for the U.S.
     * note, provisional results (잠정 실적) filed on DART since the previous
     * session for the Korean one. Same meaning as {@link MarketWrapInput.todayEarnings}.
     */
    readonly todayEarnings?: readonly MarketWrapEarningsResult[];
    /** What officials said overnight. Same meaning as {@link MarketWrapInput.remarks}. */
    readonly remarks?: readonly MarketWrapRemark[];
    /** `'kr'` only. Exchange rates with the change against the previous close. Absent or empty: no section. */
    readonly fx?: readonly MarketWrapRow[];
    /** `'kr'` only. Net buying of the previous session by investor group, signed. Absent or empty: no section. */
    readonly investorFlows?: readonly MarketWrapRow[];
    /** `'kr'` only. What the U.S. session did overnight, as context (never a source for a cause). Absent: no section. */
    readonly usOvernight?: MarketWrapUsOvernight;
}

/** The input of either article. */
export type MarketWrapSessionInput = MarketWrapInput | MarketWrapPreopenInput;

/** One paragraph of the article. */
export interface MarketWrapParagraph<
    T extends MarketWrapTopic | MarketWrapPreopenTopic = MarketWrapTopic,
> {
    readonly topic: T;
    readonly body: string;
    /** Ids of the input articles this paragraph relies on (empty when none). */
    readonly sourceIds: readonly string[];
}

/** The article text the model writes. The title is built by the consumer, never by the model. */
export interface MarketWrapNarrative<
    T extends MarketWrapTopic | MarketWrapPreopenTopic = MarketWrapTopic,
> {
    /** At most 5 sentences, at most 2 per line (single newline). */
    readonly summary: string;
    /** 3 to 6 paragraphs (2 to 5 for the pre-open article). */
    readonly paragraphs: readonly MarketWrapParagraph<T>[];
}

/** @internal A paragraph of either article. */
export type MarketWrapAnyParagraph = MarketWrapParagraph<
    MarketWrapTopic | MarketWrapPreopenTopic
>;

/** @internal A narrative of either article; the public result types narrow it by session. */
export type MarketWrapAnyNarrative = MarketWrapNarrative<
    MarketWrapTopic | MarketWrapPreopenTopic
>;

/** The paragraph topics of one session's article. */
export type MarketWrapTopicOf<S extends MarketWrapSession> = S extends 'preopen'
    ? MarketWrapPreopenTopic
    : MarketWrapTopic;

/**
 * What kind of defect an issue reports. `writing` is soft (sentence count,
 * length, connectives, line breaks, choppiness, over-explaining): it triggers a
 * rewrite but never keeps text from being published. A sentence with any other kind of
 * issue is never published.
 */
export type MarketWrapIssueKind =
    | 'unsupported_fact'
    | 'unsourced_cause'
    | 'number'
    | 'advice_or_prediction'
    | 'tone'
    | 'writing'
    | 'other';

/** One defect found in a draft, by the deterministic check or by the reviewer. */
export interface MarketWrapIssue {
    /** `'summary'` or the zero-based paragraph index. */
    readonly where: 'summary' | number;
    readonly kind: MarketWrapIssueKind;
    /** The offending words of the draft. */
    readonly excerpt: string;
    /** What is wrong, in one sentence. */
    readonly reason: string;
}

/** Verdict of the reviewer pass over a draft. */
export interface MarketWrapReview {
    readonly verdict: 'pass' | 'fail';
    readonly issues: readonly MarketWrapIssue[];
    /** Set when the reply listed an issue that is not in `issues` (unreadable, or past the cap). */
    readonly incomplete?: boolean;
}

/** Result of the deterministic check over a draft. */
export interface MarketWrapCheck {
    /** `true` when {@link MarketWrapCheck.issues} is empty. */
    readonly ok: boolean;
    readonly issues: readonly MarketWrapIssue[];
}

/** What `validateMarketWrapInput` found wrong with an input, before any model call. */
export interface MarketWrapInputProblem {
    /** Dotted path of the field, e.g. `indices` or `fx`. */
    readonly field: string;
    readonly reason: string;
    /**
     * `'invalid_input'`: a mistake in the caller's code (a Korean-only field on a
     * U.S. input, a blank `estimate` or `trackRecord`); `runMarketWrap` throws.
     * `'missing_data'`: the day's data is incomplete (no index row, an empty row
     * label or value); `runMarketWrap` returns `data_only` without a model call.
     */
    readonly kind: 'invalid_input' | 'missing_data';
}

/** @internal What to do with a checked and reviewed draft. */
export type MarketWrapOutcome = 'publish' | 'rewrite' | 'data_only';

/** @internal A prompt split for prefix caching: the fixed rules and the per-call data. */
export interface MarketWrapPrompt {
    /** Fixed rules. Identical on every call of one prompt version. */
    readonly system: string;
    /** Per-call text, with the data last. */
    readonly dynamic: string;
}
