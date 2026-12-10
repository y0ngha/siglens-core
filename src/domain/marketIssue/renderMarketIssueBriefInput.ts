import type { MarketIssueBriefInput } from '@/domain/marketIssue/briefTypes';

/**
 * Renders the issue data for the writer and the reviewer prompts: the issue line,
 * the measured reactions, then the articles. Both prompts print the same text, so
 * the reviewer sees exactly what the writer saw.
 *
 * @param input - The issue data, display-ready.
 * @returns Plain text with `(none)` for an empty section.
 */
export function renderMarketIssueBriefInput(
    input: MarketIssueBriefInput
): string {
    const lines = [
        '## Issue',
        `- topic: ${input.topic}`,
        `- stage: ${input.stage}`,
        `- first reported: ${input.firstSeenLabel}`,
        `- working title: ${input.titleKo ?? '(none)'}`,
        `- event key: ${input.eventKey ?? '(none)'}`,
        '',
        '## Market reaction',
        ...(input.reactions.length === 0
            ? ['(none)']
            : input.reactions.map(row => `- ${row}`)),
        '',
        '## Articles',
        ...(input.articles.length === 0
            ? ['(none)']
            : input.articles.map(
                  article =>
                      `[${article.id}] ${article.publisher}: ${article.title}\n${article.summary}`
              )),
    ];
    return lines.join('\n');
}
