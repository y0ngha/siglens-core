/**
 * @internal
 * Rule blocks shared by the four market-wrap writers and the four reviewers
 * (U.S. and Korean, close and pre-open): what may never be said about missing
 * data or the pipeline, how an active issue may be used, how an outlet is named
 * and what a today's-schedule paragraph may hold. They change only together
 * with the prompt versions of every article type.
 */

/** Writer rule: the article never talks about its own data pipeline. */
export const WRITER_NO_PIPELINE = `# Never expose the data pipeline
- The reader sees an article, not a data feed. Never write that data could not be loaded, is missing, was left out of a table or is still being collected (for example "데이터를 불러오지 못했어요", "표에서 뺐어요", "아직 집계되지 않았어요"), and never mention tables, sections or the page layout.
- When the data for a topic is absent or unavailable, leave that topic out. Do not explain the gap.
- The boundary: a market fact may be stated. A release that genuinely was not published, was delayed or fell on a holiday ("발표가 미뤄졌어요", "휴장이에요") is news about the market, not about this site. Only the site's own loading of data must never be mentioned.`;

/** Writer rule: an active issue is used only when the day's data supports it. */
export const WRITER_ACTIVE_ISSUES = `# Active issues
- An issue of the "Active issues" block is written only when the day's tables or articles support what you say about it. Never state a claim of the issue that a table of the day contradicts: for example, when the issue says a release came in hotter than expected but its table row shows the actual figure equal to the estimate, leave the issue out. When you cannot confirm the claim against the day's data, leave the issue out.
- An issue summary is background, not a sentence to copy. Never restate it verbatim and never write the pattern "…이슈가 있었어요. …라는 내용이었어요." Use an issue only to explain a move of the day in one natural clause, or leave it out.`;

/** Writer rule: an aggregator is not an outlet. */
export const WRITER_OUTLETS = `# Naming an outlet
- Name an outlet only when the outlet printed for the article is a real news outlet. When the printed publisher is an aggregator or portal (for example Naver News, 네이버 뉴스, Daum News, Google News), never name it as the outlet; write "보도에 따르면" or "~라고 보도됐어요" without a name. Still put the article id in "sourceIds".`;

/** Writer rule for the Korean articles: the schedule paragraph and "nothing scheduled". */
export const KR_WRITER_SCHEDULE = `# Schedule paragraphs
- Say that nothing notable is scheduled at most once in the whole article, and never in both a sentence of another paragraph and the schedule paragraph.
- A schedule paragraph (next_session, today_schedule) must hold a real event that the schedule section of the data lists: an economic release, or earnings or an ex-dividend date only when the section lists one. An exchange rate is not a schedule item: a paragraph that would consist only of the exchange rate is not written, and the rate goes into the macro or overnight paragraph or stays out. When the section lists no event and economic releases are not under "Unavailable data", the schedule paragraph is one short sentence that says no notable economic release is scheduled and nothing else; never name earnings or ex-dividend dates in it, never fill it with other topics, and never say it in a second place.`;

/** Writer rule for the pre-open notes: what the summary leads with, no repeat, and the previous session's date. */
export const WRITER_PREOPEN_LEAD = `# Lead and previous session
- The summary opens with the biggest market-relevant move of the input: the index futures (KOSPI 200 futures for the Korean market) or a major index comes first. Something else (an exchange rate, a commodity, one stock) leads only when its printed move is clearly larger and matters to the whole market. A move of a fraction of a percent never goes ahead of a futures move of several percent. Compare the printed sizes; never calculate.
- The summary says in words which way the lead move went. The first paragraph gives its figure once and goes on to what the summary left out (other indexes, the overnight session, investor flows, the previous session). Neither repeats a sentence of the other.
- Whenever you cite the previous regular session (how an index closed), say which session it was by its date as the input prints it, for example N일 정규장. Never write a bare 정규장 for a past session. When the input prints no date for it, write 전 거래일 or 직전 정규장.`;

/** Writer rule for the pre-open notes: relevant articles are used. */
export const WRITER_PREOPEN_NEWS = `# Using the articles
- When the "Articles" section has articles about the market, its indexes or sectors, or the stocks of the tables, use the relevant ones: report what the most relevant article says in the paragraph it belongs to, naming the outlet and putting its id in "sourceIds" as the Causes rules say. Skip an article that has nothing to do with the data of the day, and never stretch an article beyond what it says. A note that ignores relevant articles leaves the reader without the news they need.`;

/** Writer rule for every market article: no raw K, M, B unit after a number. */
export const WRITER_NO_RAW_UNITS = `# Unit abbreviations
- Never write a number with a raw unit letter in the prose (K, M or B after a number, such as <number>K or <number>B). When the input prints a figure that way, leave the figure out of the prose unless the input also prints it in Korean units; then copy the Korean form.`;

/** Reviewer rule: pipeline wording, issue consistency and outlet naming. */
export const REVIEW_PIPELINE_ISSUES_OUTLETS = `# Pipeline wording, active issues and outlets
- Report as other any sentence that exposes the data pipeline: data that could not be loaded, is missing or was left out of a table (for example "데이터를 불러오지 못했어요", "표에서 뺐어요"), or any mention of tables, sections or page layout. Missing data must be left out silently. Do not report a market fact: a release that was not published, was delayed or fell on a holiday, or a company with little public information, is legitimate when the data or an article supports it.
- An active issue the draft names must be consistent with the day's tables and articles. Report as unsupported_fact an issue claim that a table contradicts (for example "hotter than expected" while the table shows the actual figure equal to the estimate) or that nothing of the day supports. Report as writing a sentence that restates an issue summary almost verbatim, or the pattern "…이슈가 있었어요. …라는 내용이었어요."
- Report as unsourced_cause a sentence that names an aggregator or portal (Naver News, 네이버 뉴스, Daum News, Google News) as the outlet; the draft should write "보도에 따르면" without a name.`;

/** Reviewer rule for the Korean articles: duplicated "nothing scheduled" and the FX-only schedule paragraph. */
export const KR_REVIEW_SCHEDULE = `# Schedule paragraphs
- Report as writing a "nothing notable is scheduled" statement made twice (in another paragraph and in the schedule paragraph), and as other a next_session or today_schedule paragraph that holds only the exchange rate or other unrelated content and no release, earnings or ex-dividend date. A paragraph that is one short sentence saying nothing notable is scheduled is correct.`;

/** Writer rule for every market article: the news paragraph and the news window. */
export const WRITER_NEWS_PARAGRAPH = `# News paragraph
- The news paragraph tells the reader the other notable news of the articles: 2 to 4 items on different subjects, from different outlets where the articles allow. Use only articles that no other paragraph of the article used, and never retell a story another paragraph told.
- Each item says what its article reports, names the outlet as the Naming an outlet rules say, and puts the article id in "sourceIds". Write sentences, not a list of headlines, and never stretch an article beyond what it says.
- Never give a cause for a market move in this paragraph; a cause belongs in the paragraph about that move.
- When the input has a "News window" section that says the window spans a weekend or a market holiday, this paragraph gathers what happened while the market was closed: pick items from different days, put them in date order, and name each day as the article's published label prints it. Never write a date or weekday the input does not print.
- Without at least two such articles, leave the paragraph out.`;

/** Reviewer rule for every market article: the news paragraph. */
export const REVIEW_NEWS_PARAGRAPH = `# News paragraph
- A news paragraph is allowed. Report as unsupported_fact an item that no article supports or a date the input does not print, and as writing an item that does not say who reported it (its outlet, or 보도에 따르면 when the outlet is an aggregator), a news paragraph that retells a story another paragraph already told or reads as a bare list of headlines (an item that is a title fragment or does not say what its article reports). Two to four items on different subjects, each a sentence that says what its article reports and names the outlet, is the paragraph the writer is asked for: items on different subjects need no connective, so do not report them as a list of headlines. A news paragraph that gives a cause for a market move is an unsourced_cause issue unless an article says so.`;

/** Writer rule for every market article: a few figures, the standout move and its reason. */
export const WRITER_FOCUS = `# What mattered, not every figure
- The page shows every table beside the article, so the article tells the reader what mattered: the move that stood out (an index, a sector or a stock) and the reason an article gives for it. Open the summary and each paragraph with that move and, when an article supports it, its reason, never with a run of figures.
- The summary says in words what moved which way and why, and leaves the outlet to the paragraph. It has no percentage, index level, price or amount; a date or a time is fine. The paragraphs print the figures, at most 3 in each (a figure is a move, level, amount or probability; dates and times do not count), and each figure is written once in the whole article. A sentence that lists the moves of several rows one after another (sectors, investor groups, exchange rates, yields, commodities, indexes) restates a table: name the one or two rows that stood out and leave the rest to the table.
- Investor flows: name only the group whose buying or selling stood out, in one clause. An exchange rate, a yield or another asset is written only when it moved notably or an article ties it to the day; otherwise leave it out, and never add a sentence that only explains what a rate move means.
- Market expectations: for each line write only the outcome with the highest printed probability and that probability, never every outcome of the line, and write at most 2 lines.`;

/** Writer rule for every market article: a stock's figure comes from an article and keeps its direction. */
export const WRITER_ARTICLE_FIGURES = `# Figures from articles and earlier summaries
- A price, move or level of a stock that no table prints may come only from an article, and it keeps that article's direction: a stock the article says fell is never written as rising. Write it as reported by that outlet and put the article id in "sourceIds". When the article's title and summary disagree on the figure or its direction, or the article does not say whether the figure is the close, leave the figure out and say in words only what the article reports.
- The market briefing, the news digest and the other earlier summaries were written before or during the session, so a price or move they print can be an intraday figure. Never take a price, a move or a level from them, and never write one of their figures as the close.`;

/** Reviewer rule for every market article: a restated table, an outcome dump and an article figure's direction. */
export const REVIEW_FOCUS_FIGURES = `# Restated tables and article figures
- Report as writing a sentence that only lists the moves of several table rows one after another (sectors, investor groups, exchange rates, yields, commodities), a paragraph with more than 3 figures (moves, levels, amounts or probabilities; dates and times do not count), a sentence that only explains what an exchange-rate move means, and an expectations sentence that goes through every outcome of a line instead of the one with the highest printed probability.
- Naming the rows that stood out with their figures (the 2 or 3 biggest gainers or losers, the investor group whose flow stood out), as the writer is asked to, is not a restated table, even in one sentence. Report a sentence as a restated table only when it goes through 4 or more rows, or through rows none of which stood out.
- A figure that a table of the data prints (an index or sector move, investor flows, an exchange rate, a yield) is supported by that table, whatever the paragraph's sourceIds. sourceIds back only what an article says (a cause, an event, a figure no table prints). Never report a printed table figure because the cited article does not print it, and never ask for a table figure to be cited.
- A stock price, move or level that no table prints must come from an article. Report as unsupported_fact one whose direction or figure differs from that article (for example 올랐어요 when the article says the stock fell), and as number one taken from the market briefing or the news digest or that only an earlier summary prints.`;

/** The polite-ending fault of the reviewer kind `tone`, for every article. */
export const REVIEW_POLITE_ENDING = `a sentence that ends in 합니다체 or plain 한다체 (an ending in 요, 예요 and 이에요 included, is 해요체, and ~한다고 or 밝혔다고 inside a sentence is no ending)`;

/**
 * Reviewer kinds `tone` and `writing` for every market article, so the four
 * reviewer prompts cannot drift apart. Only a wrong register, hype words and an
 * exclamation mark block: filler, hedging and jargon are `writing` (soft), as in
 * `ARTICLE_REVIEWER_WRITING_RULES`. Banned punctuation (em dash, middle dot,
 * quotation marks) is no reviewer kind: `normalizeMarketWrap` replaces it before
 * the check and the review see the draft.
 */
export const REVIEW_TONE_WRITING_KINDS = `- tone: ${REVIEW_POLITE_ENDING}, hype, inflated or dramatic words (see Writing quality below), or an exclamation mark.
- writing: a soft writing-quality problem: filler or hedging wording, jargon an ordinary investor would not know, over-explaining, a choppy paragraph, a run-on sentence, unrelated facts chained together, or a missing line break at a subject shift (see Writing quality below). Report only clear cases; when in doubt, do not report.`;

/** Reviewer rule for every article: the kind follows from the reason, and an entry can be taken back. */
export const REVIEW_KIND_LAST = `- Choose kind last, from the reason you just wrote. When the data supports the sentence, or you cannot name what the draft gets wrong, kind is none and the entry is dropped. Never give another kind to words your own reason calls supported, correct or acceptable.`;

/** Closing reviewer rule for every article: the verdict sums up the entries. */
export const REVIEW_VERDICT_LAST = `- List the entries first and the verdict last: "pass" when no entry is left or every kind is none, otherwise "fail".`;

/** Closing reviewer rule for every article: what an entry's excerpt and reason hold. */
export const REVIEW_EXCERPT_REASON = `- excerpt: the words of the draft the entry is about, copied exactly (the wrong ones when something is wrong), 60 characters at most.
- reason: one or two short English sentences, what the data prints first and what is wrong second.`;

/**
 * Reviewer rule for every market article: an entry for every clause, how it is written, what makes a
 * cause sourced and what is never an issue. The reviewer runs without reasoning, so the entries are its
 * only room to look a claim up before it judges it; the order of their fields is that of
 * `MARKET_WRAP_REVIEW_RESPONSE_SCHEMA`. The unit is the clause: asked for one entry per sentence, it
 * looked up the first claim of a sentence and passed a wrong move in the second.
 */
export const REVIEW_ENTRIES = `# Entries
- Write one entry for every clause of the draft that states a move, a cause or a report, right or wrong, the summary first. A sentence joined by ~고, ~지만 or ~가운데 has two. Fill an entry in this order: where, excerpt, reason, kind.
- Open the reason with what the data prints about the clause: the row of every index, sector and stock it names, or the article id with its outlet and what its title or summary says. Compare the figure, the direction, the order of size and the outlet the sentence names. Then say what the draft gets wrong, if anything.
${REVIEW_KIND_LAST}
- Before you report a cause, read the title and summary of every article. One article that says it, in whatever words and whichever market it covers, makes the cause sourced, even where the tables print only the figures.
- The summary has no sourceIds and names no outlet by design. A cause in it is correct when any article says it, and unsourced_cause when none does. In a paragraph, a cause that an article says but the sentence attributes to no one is writing.
- Saying that a sector or a stock led the rise or the fall (이끌었어요, 두드러졌어요) describes the table when that row is among the biggest moves in that direction. It is not a cause.
- What the data lists under a speaker is what that person said, apart from an index level or a price change the item reports beside it. A unit the item is quoted in (달러 for oil and gold) may be written although the row prints only the number.
- What a sentence leaves out is not an issue: a second cause, a figure, an amount, a time, a role, or other rows of a list.
- Leave sourceIds, paragraph topics and figures repeated between the summary and a paragraph alone: never report them.`;
