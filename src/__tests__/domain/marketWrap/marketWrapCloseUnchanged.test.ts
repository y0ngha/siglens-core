import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildMarketWrapPrompt } from '@/domain/marketWrap/marketWrapPrompt';
import { buildMarketWrapReviewPrompt } from '@/domain/marketWrap/marketWrapReviewPrompt';
import {
    MARKET_WRAP_RESPONSE_SCHEMA,
    MARKET_WRAP_REVIEW_RESPONSE_SCHEMA,
} from '@/domain/marketWrap/marketWrapSchemas';
import {
    GOOD_NARRATIVE,
    WRAP_INPUT,
    WRAP_INPUT_WITH_EXPECTATIONS,
} from '@/__tests__/domain/marketWrap/marketWrapFixtures';

function sha256(text: string): string {
    return createHash('sha256').update(text).digest('hex');
}

/**
 * The after-the-close prompts and schemas are pinned byte for byte: the pre-open
 * variant is additive, so nothing here may change unless the close prompt
 * version is bumped on purpose. The hashes were taken from the 3.7.1 prompts
 * (MARKET_WRAP_PROMPT_VERSION 2026-12-11.6); the writer and review system
 * hashes were retaken at 2026-12-11.7 (pipeline wording, active issues, outlets)
 * the writer system hash again at 2026-12-11.8 (raw unit letters), the writer
 * system, review system and writer schema hashes at 2026-12-15.1 (news topic),
 * every writer and review hash at 2026-12-16.1 (fewer figures, article
 * figures, released results, earlier-summary and earnings headings), and the
 * review system hash at review version 2026-12-18.1 (tone blocks only register,
 * hype and exclamation marks; filler, hedging and jargon are writing) and again
 * at 2026-12-21.1 (standout rows are not a restated table, attributed news items
 * are not a headline list, a none claim about a loaded source is not an
 * unavailable-source issue) and at 2026-12-23.1 (a printed table figure needs no
 * cited article), and the writer system, review system and review schema hashes at
 * 2026-12-24.1 (a summary in words, an entry for every clause, the reason before
 * the kind and the issues before the verdict).
 */
describe('after-the-close prompts stay byte-identical', () => {
    const rewriteIssues = [
        {
            where: 0 as const,
            kind: 'number' as const,
            excerpt: 'x',
            reason: 'y',
        },
    ];

    it.each([
        [
            'writer system',
            () => buildMarketWrapPrompt(WRAP_INPUT).system,
            '9738cf1d371a555bd324e3e8af4af3911597a793b3e599a35e998896f6ac8af1',
        ],
        [
            'writer dynamic',
            () => buildMarketWrapPrompt(WRAP_INPUT).dynamic,
            'd0d0769446dd14a9a3e3ec819619f885b868e756b0766ecc51e2bc9bfe16a34b',
        ],
        [
            'writer dynamic with expectations',
            () => buildMarketWrapPrompt(WRAP_INPUT_WITH_EXPECTATIONS).dynamic,
            '676acccb7f977f0084e5f595eb8356355b0cd864b87dbf6cafa02706cdd21424',
        ],
        [
            'writer dynamic on a rewrite',
            () =>
                buildMarketWrapPrompt(WRAP_INPUT, rewriteIssues, GOOD_NARRATIVE)
                    .dynamic,
            'e3f350387732a8597cf2e58e9b082e53d38198db038186f303d93781a3d2aa1b',
        ],
        [
            'review system',
            () =>
                buildMarketWrapReviewPrompt(WRAP_INPUT, GOOD_NARRATIVE).system,
            '4e9af913d21d7b0308aa6bb477f08d7f8b85db52fc705dd11b64c7fe54e8a5ef',
        ],
        [
            'review dynamic',
            () =>
                buildMarketWrapReviewPrompt(WRAP_INPUT, GOOD_NARRATIVE).dynamic,
            '8714371a02c4669f5ec1217b1538963752d0113441abb11050e93f3fc274e445',
        ],
        [
            'writer response schema',
            () => JSON.stringify(MARKET_WRAP_RESPONSE_SCHEMA),
            'e362c0e522e6a9f64d72681bab963d10a0a9099356f518b5c972dbef8196f4b5',
        ],
        [
            'review response schema',
            () => JSON.stringify(MARKET_WRAP_REVIEW_RESPONSE_SCHEMA),
            '00df8c559023dd634dd49f627fccaffc81a004257675df874d338929b1a845ea',
        ],
    ])('%s', (_name, build, hash) => {
        expect(sha256(build())).toBe(hash);
    });

    it('renders the same text for an input that names session close', () => {
        expect(
            buildMarketWrapPrompt({ ...WRAP_INPUT, session: 'close' })
        ).toEqual(buildMarketWrapPrompt(WRAP_INPUT));
    });
});
