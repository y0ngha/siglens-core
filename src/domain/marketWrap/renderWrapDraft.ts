import type {
    MarketWrapIssue,
    MarketWrapAnyNarrative,
} from '@/domain/marketWrap/types';

/** @internal The previous draft as the rewrite prompt shows it. */
export function renderDraft(draft: MarketWrapAnyNarrative): string[] {
    return [
        `summary: ${draft.summary}`,
        ...draft.paragraphs.map(
            (paragraph, index) =>
                `paragraphs[${index}] (topic: ${paragraph.topic}, sourceIds: ${
                    paragraph.sourceIds.length === 0
                        ? 'none'
                        : paragraph.sourceIds.join(', ')
                }): ${paragraph.body}`
        ),
    ];
}

/** @internal One found problem as the rewrite prompt lists it. */
export function renderIssue(issue: MarketWrapIssue): string {
    const where =
        issue.where === 'summary' ? 'summary' : `paragraphs[${issue.where}]`;
    return `- ${where} (${issue.kind}): ${issue.excerpt} | ${issue.reason}`;
}
