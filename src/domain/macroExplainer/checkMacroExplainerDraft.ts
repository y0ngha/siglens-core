import {
    englishGlossIssues,
    writingIssues,
} from '@/domain/articleWriting/writingRules';
import {
    MACRO_EXPLAINER_MAX_HEADING_LENGTH,
    MACRO_EXPLAINER_MAX_SECTIONS,
    MACRO_EXPLAINER_MAX_TITLE_LENGTH,
    MACRO_EXPLAINER_MIN_SECTIONS,
} from '@/domain/macroExplainer/constants';
import { macroExplainerGroundTruth } from '@/domain/macroExplainer/renderMacroExplainerInput';
import type {
    MacroExplainerCheck,
    MacroExplainerDraft,
    MacroExplainerInput,
    MacroExplainerIssue,
    MacroExplainerIssueKind,
    MacroExplainerLocation,
} from '@/domain/macroExplainer/types';
import {
    formalEndingIssues,
    numberIssues,
    phraseIssues,
    quoteIssues,
    sourceIssues,
    type TextIssue,
    type TextUnit,
} from '@/domain/marketWrap/checkMarketWrapDraft';
import type { MarketWrapIssueKind } from '@/domain/marketWrap/types';

/**
 * Wording that forecasts or recommends, on top of the shared phrase rules. A
 * documented schedule ("다음 회의는 ~일이에요") is not matched.
 */
const FORECAST_RULES: readonly { pattern: RegExp; reason: string }[] = [
    {
        pattern:
            /(?:오를|내릴|올라갈|떨어질|상승할|하락할|인상할|인하할)\s?(?:것|듯|수도|가능성)/g,
        reason: 'A forecast is not allowed; say only what the documents state.',
    },
    {
        pattern: /(?:예상|예측|전망)(?:돼요|되어요|해요|이에요|이라고)/g,
        reason: 'A forecast is not allowed; say only what the documents state.',
    },
    {
        pattern: /(?:좋은|나쁜)\s?(?:신호|소식|결정)(?:이에요|예요)/g,
        reason: 'An opinion on whether something is good or bad is not allowed.',
    },
    {
        pattern: /(?:유리|불리)(?:해요|할 거예요|한 편이에요)/g,
        reason: 'An opinion on who gains or loses is not allowed.',
    },
    {
        pattern: /(?:챙겨|살펴|지켜)\s?(?:보세요|보시|봐야)/g,
        reason: 'Telling readers what to watch is not allowed.',
    },
];

const MONTH_EN =
    'Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?';

const STALE_REASON =
    'A term article must stay true over time; do not state a specific date, a latest reading, an update or next-release date, or a preliminary/revised flag.';

/**
 * Wording that ties a term (glossary) article to one moment. A term article is
 * evergreen: it explains what the indicator is, how it is made and how to read
 * it, never its latest value or a calendar. A four-digit year with no month
 * ("2000년대 초부터", "2004년부터 발표해요") is allowed, since a start year of a
 * series does not go stale; a year with a month or day, a full date, an English
 * month with a year, a quarter of a year, the e-나라지표 update fields, the
 * `(p)` / `(r)` preliminary and revised flags and raw English amounts are not.
 * Issue articles are not checked with these rules.
 */
const STALE_RULES: readonly RegExp[] = [
    /\d{4}년\s?\d{1,2}월(?:\s?\d{1,2}일)?/g,
    /\d{4}년\s?(?:[1-4]분기|[1-4]\/4분기)/g,
    /\d{4}-\d{2}-\d{2}/g,
    /\d{1,2}\/\d{1,2}\/\d{4}/g,
    new RegExp(`\\b(?:${MONTH_EN})\\.?\\s+(?:\\d{1,2},?\\s+)?\\d{4}\\b`, 'g'),
    /최근\s?갱신일|입력\s?예정일|다음\s?발표(?:일|\s?예정)/g,
    /\((?:p|r)\)/gi,
    /\$\s?[\d,.]+\s?(?:billion|million|trillion)\b/gi,
];

/**
 * A bare English unit word outside parentheses. Text in parentheses is an
 * official English name kept at first mention ("(Percent Change from Preceding
 * Period)", "(Million Dollars)"), which the prompt allows, so it is stripped
 * before this match. A `$N billion` amount is blocked wherever it stands.
 */
const BARE_UNIT_WORD = /\b(?:billion|million|trillion|percent)\b/gi;
const PARENTHETICAL = /\([^)]*\)/g;

function staleIssues(unit: SectionUnit): MacroExplainerIssue[] {
    const outsideParentheses = unit.text.replace(PARENTHETICAL, ' ');
    return [
        ...STALE_RULES.flatMap(pattern => [...unit.text.matchAll(pattern)]),
        ...outsideParentheses.matchAll(BARE_UNIT_WORD),
    ].map(match => ({
        where: unit.where,
        sectionIndex: unit.sectionIndex,
        kind: 'other' as const,
        excerpt: match[0],
        reason: STALE_REASON,
    }));
}

const KIND_MAP: Readonly<Record<MarketWrapIssueKind, MacroExplainerIssueKind>> =
    {
        unsupported_fact: 'unsupported_sentence',
        unsourced_cause: 'missing_source',
        number: 'ungrounded_number',
        advice_or_prediction: 'advice_or_prediction',
        tone: 'tone',
        writing: 'writing',
        other: 'other',
    };

type SectionUnit = TextUnit<MacroExplainerLocation> & {
    readonly sectionIndex: number | null;
};

/**
 * `sourceIssues` reports both an id that is not an input document (its excerpt
 * is the id, which the unit lists) and an attribution with no id at all.
 */
function isUnknownSourceIssue(
    unit: SectionUnit,
    issue: TextIssue<MacroExplainerLocation>
): boolean {
    return (
        issue.kind === 'unsourced_cause' &&
        unit.sourceIds?.includes(issue.excerpt) === true
    );
}

function toIssue(
    unit: SectionUnit,
    issue: TextIssue<MacroExplainerLocation>
): MacroExplainerIssue {
    return {
        where: issue.where,
        sectionIndex: unit.sectionIndex,
        kind: isUnknownSourceIssue(unit, issue)
            ? 'unknown_source'
            : KIND_MAP[issue.kind],
        excerpt: issue.excerpt,
        reason: issue.reason,
    };
}

function forecastIssues(unit: SectionUnit): MacroExplainerIssue[] {
    return FORECAST_RULES.flatMap(rule =>
        [...unit.text.matchAll(rule.pattern)].map(match => ({
            where: unit.where,
            sectionIndex: unit.sectionIndex,
            kind: 'advice_or_prediction' as const,
            excerpt: match[0],
            reason: rule.reason,
        }))
    );
}

function unitIssues(
    unit: SectionUnit,
    groundTruth: readonly string[],
    knownSourceIds: ReadonlySet<string>,
    withWriting: boolean,
    evergreen: boolean
): MacroExplainerIssue[] {
    const shared: TextIssue<MacroExplainerLocation>[] = [
        ...numberIssues(unit, groundTruth),
        ...quoteIssues(unit),
        ...sourceIssues(unit, knownSourceIds),
        ...phraseIssues(unit),
        ...formalEndingIssues(unit),
    ];
    return [
        ...shared.map(issue => toIssue(unit, issue)),
        ...forecastIssues(unit),
        ...(evergreen ? staleIssues(unit) : []),
        ...(withWriting
            ? writingIssues(unit).map(issue => toIssue(unit, issue))
            : []),
    ];
}

/** English glosses across the whole article (title, summary and bodies), soft. */
function glossIssues(
    lead: readonly SectionUnit[],
    bodies: readonly SectionUnit[]
): MacroExplainerIssue[] {
    const units = [...lead, ...bodies];
    return englishGlossIssues(units).map(issue => ({
        where: issue.where,
        sectionIndex:
            units.find(
                unit =>
                    unit.where === issue.where &&
                    unit.text.includes(issue.excerpt)
            )?.sectionIndex ?? null,
        kind: issue.kind,
        excerpt: issue.excerpt,
        reason: issue.reason,
    }));
}

function structureIssue(
    where: MacroExplainerLocation,
    sectionIndex: number | null,
    kind: MacroExplainerIssueKind,
    excerpt: string,
    reason: string
): MacroExplainerIssue {
    return { where, sectionIndex, kind, excerpt: excerpt.slice(0, 40), reason };
}

function structureIssues(draft: MacroExplainerDraft): MacroExplainerIssue[] {
    const issues: MacroExplainerIssue[] = [];
    if (draft.titleKo.length > MACRO_EXPLAINER_MAX_TITLE_LENGTH) {
        issues.push(
            structureIssue(
                'title',
                null,
                'structure',
                draft.titleKo,
                `The title has ${draft.titleKo.length} characters; it may have at most ${MACRO_EXPLAINER_MAX_TITLE_LENGTH}.`
            )
        );
    }
    const count = draft.sections.length;
    if (
        count < MACRO_EXPLAINER_MIN_SECTIONS ||
        count > MACRO_EXPLAINER_MAX_SECTIONS
    ) {
        issues.push(
            structureIssue(
                'section',
                null,
                'structure',
                '',
                `The article has ${count} sections; it needs ${MACRO_EXPLAINER_MIN_SECTIONS} to ${MACRO_EXPLAINER_MAX_SECTIONS}.`
            )
        );
    }
    draft.sections.forEach((section, index) => {
        if (section.heading.length > MACRO_EXPLAINER_MAX_HEADING_LENGTH) {
            issues.push(
                structureIssue(
                    'heading',
                    index,
                    'structure',
                    section.heading,
                    `The heading has ${section.heading.length} characters; it may have at most ${MACRO_EXPLAINER_MAX_HEADING_LENGTH}.`
                )
            );
        }
        if (section.sourceIds.length === 0) {
            issues.push(
                structureIssue(
                    'section',
                    index,
                    'missing_source',
                    section.heading,
                    'The section has no source id; every section must cite the documents it relies on.'
                )
            );
        }
    });
    return issues;
}

/**
 * Deterministic checks over an explainer draft, before the verifier runs. A
 * blocking issue is anything but kind `writing`; `ok` is `true` when there is
 * none. Checks:
 * - numbers that neither the official documents nor the computed values print
 *   (the shared grounded-number check; dates, clock times and short integers are
 *   ignored by it);
 * - quotation characters, buy/sell/hold advice, predictions and guarantees,
 *   `! — ·`, 합니다체, and forecast or opinion wording (`오를 것`, `전망이에요`,
 *   `유리해요`, telling readers what to watch);
 * - source ids that are not input documents (in a section or in
 *   `sourcesUsed`), a section with no source id (so every sentence has at least
 *   one source id in its section), and an attribution (`밝혔`, `에 따르면`) in a
 *   section with no source id;
 * - for a term article only: wording tied to one moment (a date with a month
 *   or day, `YYYY-MM-DD`, an English month with a year, `최근 갱신일`,
 *   `입력예정일`, `다음 발표일` / `다음 발표 예정`, `(p)` / `(r)`, English amounts); a bare year is
 *   allowed;
 * - more than one English gloss in parentheses across the article, such as
 *   `연방기금금리(federal funds rate)` (soft kind `writing`; an all-caps
 *   abbreviation is not a gloss);
 * - the shared writing rules on the title, summary and each body (soft kind
 *   `writing`, except the inflated words, which block as `tone`);
 * - a title or heading over its length limit and a section count outside
 *   {@link MACRO_EXPLAINER_MIN_SECTIONS} to {@link MACRO_EXPLAINER_MAX_SECTIONS}.
 *
 * It does not judge whether a sentence is true; the verifier call does.
 *
 * @param draft - The draft under check.
 * @param input - The input the draft was written from.
 * @returns `ok` and every issue found, each with its location and offending words.
 */
export function checkMacroExplainerDraft(
    draft: MacroExplainerDraft,
    input: MacroExplainerInput
): MacroExplainerCheck {
    const groundTruth = [macroExplainerGroundTruth(input)];
    const knownSourceIds = new Set(input.sources.map(source => source.id));
    const evergreen = input.kind === 'term';
    const lead: SectionUnit[] = [
        {
            where: 'title',
            sectionIndex: null,
            text: draft.titleKo,
            sourceIds: null,
        },
        {
            where: 'summary',
            sectionIndex: null,
            text: draft.summaryKo,
            sourceIds: null,
        },
    ];
    const headings: SectionUnit[] = draft.sections.map((section, index) => ({
        where: 'heading',
        sectionIndex: index,
        text: section.heading,
        sourceIds: null,
    }));
    const bodies: SectionUnit[] = draft.sections.map((section, index) => ({
        where: 'section',
        sectionIndex: index,
        text: section.body,
        sourceIds: section.sourceIds,
    }));
    const unknownUsed: MacroExplainerIssue[] = draft.sourcesUsed
        .filter(id => !knownSourceIds.has(id))
        .map(id =>
            structureIssue(
                'section',
                null,
                'unknown_source',
                id,
                `The source id ${id} in sourcesUsed is not a document id in the input.`
            )
        );
    const issues: MacroExplainerIssue[] = [
        ...structureIssues(draft),
        ...unknownUsed,
        ...lead.flatMap(unit =>
            unitIssues(unit, groundTruth, knownSourceIds, true, evergreen)
        ),
        ...headings.flatMap(unit =>
            unitIssues(unit, groundTruth, knownSourceIds, false, evergreen)
        ),
        ...bodies.flatMap(unit =>
            unitIssues(unit, groundTruth, knownSourceIds, true, evergreen)
        ),
        ...glossIssues(lead, bodies),
    ];
    return { ok: issues.every(issue => issue.kind === 'writing'), issues };
}
