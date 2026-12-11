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
 * and the writer system hash again at 2026-12-11.8 (raw unit letters).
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
            '6f41660cd54c2d2501c85e4a89c7f8bdde00e959c44e4e96620bd7167e0c02ae',
        ],
        [
            'writer dynamic',
            () => buildMarketWrapPrompt(WRAP_INPUT).dynamic,
            'f7b80017fd5b2231e5c79bdede33a339838f8bfe4e963eddd87a198497a589be',
        ],
        [
            'writer dynamic with expectations',
            () => buildMarketWrapPrompt(WRAP_INPUT_WITH_EXPECTATIONS).dynamic,
            '7ff5c5b42a15f0ecf1ea9f2c2e00dd0a113a8009d51151700d4460040051e6e3',
        ],
        [
            'writer dynamic on a rewrite',
            () =>
                buildMarketWrapPrompt(WRAP_INPUT, rewriteIssues, GOOD_NARRATIVE)
                    .dynamic,
            'ce24bd42a0455d6ea1b63011000a9db43063eb316d317e8921668dcec2e57161',
        ],
        [
            'review system',
            () =>
                buildMarketWrapReviewPrompt(WRAP_INPUT, GOOD_NARRATIVE).system,
            '39bcec38cd215230c61118a3536787049a573b742fb47ee8f50a5177b59b319b',
        ],
        [
            'review dynamic',
            () =>
                buildMarketWrapReviewPrompt(WRAP_INPUT, GOOD_NARRATIVE).dynamic,
            '2d26a3be488f6cafb9ad4d6f380646a0a13ea7f77c1b648cabd96d6b17b54294',
        ],
        [
            'writer response schema',
            () => JSON.stringify(MARKET_WRAP_RESPONSE_SCHEMA),
            'a0363a9cc5a440a658ac56d086d5807fc3d905b60cbc674db0191f0b52b3e1cd',
        ],
        [
            'review response schema',
            () => JSON.stringify(MARKET_WRAP_REVIEW_RESPONSE_SCHEMA),
            '81ff8083fc624c314967f51da0a281ecc0f7dde5095490f9c3602cb459abd306',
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
