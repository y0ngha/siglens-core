/** The region vocabulary of the card prompt; only a leading one counts as a region. */
export const EVENT_KEY_REGIONS: ReadonlySet<string> = new Set([
    'us',
    'kr',
    'eu',
    'jp',
    'cn',
    'uk',
    'global',
    'crypto',
]);

/** The leading region token of an event key (`kr-cpi-2026-11` -> `kr`), or `null`. */
export function leadingRegion(key: string): string | null {
    const [first] = key.toLowerCase().split('-');
    return first !== undefined && EVENT_KEY_REGIONS.has(first) ? first : null;
}

/** The distinct leading regions of a set of event keys (keys without one add nothing). */
export function regionsOf(
    keys: readonly (string | null | undefined)[]
): ReadonlySet<string> {
    const regions = new Set<string>();
    for (const key of keys) {
        if (key === null || key === undefined || key === '') continue;
        const region = leadingRegion(key);
        if (region !== null) regions.add(region);
    }
    return regions;
}

/**
 * Whether two region sets rule out one event: both name a region and share
 * none (`kr-cpi` against `us-cpi`). A side without any region never conflicts.
 */
export function regionsConflict(
    a: ReadonlySet<string>,
    b: ReadonlySet<string>
): boolean {
    return a.size > 0 && b.size > 0 && ![...a].some(region => b.has(region));
}
