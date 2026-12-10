import type {
    MacroExplainerDraft,
    MacroExplainerInput,
    MacroExplainerSentence,
} from '@/domain/macroExplainer/types';
import { splitDraftSentences } from '@/domain/macroExplainer/splitDraftSentences';

/** A term explainer input: one central-bank document and one code-made Korean time. */
export const EXPLAINER_INPUT: MacroExplainerInput = {
    kind: 'term',
    topic: { titleKo: '기준금리', slug: 'base-rate' },
    sources: [
        {
            id: 's1',
            publisher: '한국은행',
            url: 'https://www.bok.or.kr/example/base-rate',
            title: '기준금리 결정 안내',
            publishedAt: '2026-11-27',
            text: '금융통화위원회는 기준금리를 연 2.50%로 유지했어요. 금융통화위원회는 연 8회 정기 회의를 열어요. 기준금리는 금융기관 사이 거래의 기준이 되는 금리예요.',
        },
        {
            id: 's2',
            publisher: '금융감독원',
            url: 'https://www.fss.or.kr/example',
            title: '금리와 대출 안내',
            text: '기준금리가 바뀌면 대출금리도 영향을 받아요.',
        },
    ],
    computed: [
        { label: '다음 금융통화위원회 한국 시간', value: '1월 15일 오전 10시' },
    ],
};

/** A draft that passes the deterministic check and, with a clean verifier, is verified. */
export const GOOD_DRAFT: MacroExplainerDraft = {
    titleKo: '기준금리',
    summaryKo: '기준금리는 금융기관 사이 거래의 기준이 되는 금리예요.',
    sections: [
        {
            heading: '왜 중요한가요',
            body: '한국은행은 금융통화위원회가 기준금리를 연 2.50%로 유지했다고 밝혔어요.\n금융통화위원회는 연 8회 정기 회의를 열어요.',
            sourceIds: ['s1'],
        },
        {
            heading: '다음 일정',
            body: '다음 금융통화위원회는 1월 15일 오전 10시예요.',
            sourceIds: ['s1'],
        },
    ],
    sourcesUsed: [],
};

/** The writer's JSON reply for a draft. */
export function draftReply(draft: MacroExplainerDraft = GOOD_DRAFT): string {
    return JSON.stringify(draft);
}

/** The seven numbered units of {@link GOOD_DRAFT}: title, summary, heading, two body sentences, heading, body sentence. */
export function goodSentences(): MacroExplainerSentence[] {
    return splitDraftSentences(GOOD_DRAFT);
}

interface VerdictOverride {
    readonly verdict?: 'supported' | 'unsupported';
    readonly sourceIds?: readonly string[];
    readonly reason?: string;
}

/**
 * The verifier's JSON reply for `count` sentences: all supported by `s1`,
 * except the given overrides by index. An index set to `null` is left out.
 */
export function verifyReply(
    count: number,
    overrides: Readonly<Record<number, VerdictOverride | null>> = {}
): string {
    const sentences = Array.from({ length: count }, (_, index) => {
        const override = overrides[index];
        if (override === null) return null;
        const verdict = override?.verdict ?? 'supported';
        return {
            index,
            verdict,
            sourceIds:
                override?.sourceIds ?? (verdict === 'supported' ? ['s1'] : []),
            reason: override?.reason ?? '',
        };
    }).filter(entry => entry !== null);
    return JSON.stringify({ sentences });
}
