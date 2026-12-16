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
- A schedule paragraph (next_session, today_schedule) must hold a real event: an economic release, earnings or an ex-dividend date. An exchange rate is not a schedule item: a paragraph that would consist only of the exchange rate is not written, and the rate goes into the macro or overnight paragraph or stays out. When nothing is scheduled, the schedule paragraph is one short sentence that says so (for example that no notable release, earnings or ex-dividend date is scheduled) and nothing else; never fill it with other topics, and never say it in a second place.`;

/** Writer rule for the pre-open notes: what the summary leads with, no repeat, and the previous session's date. */
export const WRITER_PREOPEN_LEAD = `# Lead and previous session
- The summary opens with the biggest market-relevant move of the input: the index futures (KOSPI 200 futures for the Korean market) or a major index comes first. Something else (an exchange rate, a commodity, one stock) leads only when its printed move is clearly larger and matters to the whole market. A move of a fraction of a percent never goes ahead of a futures move of several percent. Compare the printed sizes; never calculate.
- The summary and the first paragraph must not say the same thing twice. When the summary states the futures move, the first paragraph does not open with that fact again in other words: it starts with what the summary left out (other indexes, the overnight session, investor flows, the previous session), or the summary leaves that fact to the paragraph.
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
- A news paragraph is allowed. Report as unsourced_cause a news item that names no outlet (or writes 보도에 따르면 for an aggregator) or whose article id is not in "sourceIds", as unsupported_fact an item the cited article does not support or a date the input does not print, and as writing a news paragraph that retells a story another paragraph already told or reads as a bare list of headlines. A news paragraph that gives a cause for a market move is an unsourced_cause issue unless the cited article says so.`;
