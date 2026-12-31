import type { Bar, OverlayCandidate, OverlayFormat } from '@/domain/types';
import { findRsiDivergences } from '@/domain/signals/anticipation';
import { formatOverlayPoint } from '@/domain/overlays/format';

/**
 * @internal
 * The divergences of {@link findRsiDivergences} as drawable candidates — the same rule that
 * fires `rsi_*_divergence`, so the divergence skill's gate and the candidate list always agree.
 */
export function buildDivergenceCandidates(
    bars: readonly Bar[],
    rsi: readonly (number | null)[],
    fmt: OverlayFormat
): OverlayCandidate[] {
    return findRsiDivergences(bars, rsi).map(({ kind, first, second }) => {
        const from = { time: first.time, price: first.price };
        const to = { time: second.time, price: second.price };
        return {
            id: `div:rsi_${kind}:${to.time}`,
            kind: 'divergence' as const,
            skill: 'divergence',
            promptLine: `RSI ${kind} divergence: price ${formatOverlayPoint(from, fmt)} → ${formatOverlayPoint(to, fmt)}, RSI ${first.rsi.toFixed(1)} → ${second.rsi.toFixed(1)}`,
            segments: [
                {
                    from,
                    to,
                    role: 'price',
                    style: 'solid' as const,
                    pane: 'price' as const,
                },
                {
                    from: { time: from.time, price: first.rsi },
                    to: { time: to.time, price: second.rsi },
                    role: 'rsi',
                    style: 'solid' as const,
                    pane: 'rsi' as const,
                },
            ],
            levels: [],
            labels: [],
        };
    });
}
