/**
 * Themes the agent's theme-snapshot tool summarises. SIGLENS curates the baskets: each holds the pure plays that a
 * question about the theme means (3–8 names), not every company that touches it. A user never passes a
 * basket of their own. Symbols use SIGLENS form (Korean stocks carry `.KS` / `.KQ`).
 */
export interface AgentTheme {
    id: string;
    /** Korean name the answer uses for a Korean reader. */
    nameKo: string;
    nameEn: string;
    market: 'us' | 'kr';
    symbols: readonly string[];
}

export const AGENT_THEMES = [
    {
        id: 'quantum',
        nameKo: '양자컴퓨팅',
        nameEn: 'Quantum computing',
        market: 'us',
        symbols: ['IONQ', 'RGTI', 'QBTS', 'QUBT', 'ARQQ', 'LAES'],
    },
    {
        id: 'neocloud',
        nameKo: '네오클라우드와 AI 데이터센터',
        nameEn: 'Neocloud and AI data centers',
        market: 'us',
        symbols: ['CRWV', 'NBIS', 'IREN', 'APLD', 'CORZ', 'WULF', 'CIFR'],
    },
    {
        id: 'ai_semis',
        nameKo: 'AI 반도체',
        nameEn: 'AI semiconductors',
        market: 'us',
        symbols: ['NVDA', 'AMD', 'AVGO', 'TSM', 'MU', 'MRVL', 'ARM', 'ASML'],
    },
    {
        id: 'nuclear',
        nameKo: '원자력과 SMR',
        nameEn: 'Nuclear power and SMRs',
        market: 'us',
        symbols: ['OKLO', 'SMR', 'CEG', 'VST', 'CCJ', 'NNE', 'LEU', 'BWXT'],
    },
    {
        id: 'space',
        nameKo: '우주항공',
        nameEn: 'Space',
        market: 'us',
        symbols: ['RKLB', 'ASTS', 'LUNR', 'PL', 'RDW', 'BKSY'],
    },
    {
        id: 'crypto_stocks',
        nameKo: '코인 관련주',
        nameEn: 'Crypto-related stocks',
        market: 'us',
        symbols: ['COIN', 'MSTR', 'HOOD', 'MARA', 'RIOT', 'CLSK'],
    },
    {
        id: 'ev',
        nameKo: '전기차',
        nameEn: 'Electric vehicles',
        market: 'us',
        symbols: ['TSLA', 'RIVN', 'LCID', 'NIO', 'XPEV', 'LI'],
    },
    {
        id: 'kr_semis',
        nameKo: '국내 반도체',
        nameEn: 'Korean semiconductors',
        market: 'kr',
        symbols: ['005930.KS', '000660.KS', '042700.KS'],
    },
    {
        id: 'kr_battery',
        nameKo: '국내 2차전지',
        nameEn: 'Korean batteries',
        market: 'kr',
        symbols: [
            '373220.KS',
            '006400.KS',
            '247540.KQ',
            '086520.KQ',
            '003670.KS',
        ],
    },
    {
        id: 'kr_defense',
        nameKo: '국내 방산',
        nameEn: 'Korean defense',
        market: 'kr',
        symbols: ['012450.KS', '047810.KS', '064350.KS', '079550.KS'],
    },
    {
        id: 'kr_shipbuilding',
        nameKo: '국내 조선',
        nameEn: 'Korean shipbuilding',
        market: 'kr',
        symbols: ['009540.KS', '010140.KS', '042660.KS', '329180.KS'],
    },
    // The ten entries from here on: on 2026-12-31 each of their 63 symbols (49 KRX codes with the suffix
    // written here, 14 US tickers) returned daily bars from Yahoo Finance's public chart endpoint, the
    // source the consumer uses for KRX bars.
    {
        id: 'kr_robot',
        nameKo: '국내 로봇',
        nameEn: 'Korean robotics',
        market: 'kr',
        symbols: [
            '277810.KQ',
            '454910.KS',
            '108490.KQ',
            '058610.KQ',
            '056080.KQ',
            '348340.KQ',
            '455900.KQ',
            '466100.KQ',
        ],
    },
    {
        id: 'kr_bio',
        nameKo: '국내 바이오',
        nameEn: 'Korean biotech',
        market: 'kr',
        symbols: [
            '207940.KS',
            '068270.KS',
            '196170.KQ',
            '000100.KS',
            '326030.KS',
            '141080.KQ',
            '028300.KQ',
            '298380.KQ',
        ],
    },
    {
        id: 'kr_auto',
        nameKo: '국내 자동차',
        nameEn: 'Korean automakers and parts',
        market: 'kr',
        symbols: [
            '005380.KS',
            '000270.KS',
            '012330.KS',
            '204320.KS',
            '018880.KS',
        ],
    },
    {
        id: 'kr_finance',
        nameKo: '국내 금융지주',
        nameEn: 'Korean financial holding companies',
        market: 'kr',
        symbols: [
            '105560.KS',
            '055550.KS',
            '086790.KS',
            '316140.KS',
            '138040.KS',
        ],
    },
    {
        id: 'kr_power',
        nameKo: '국내 전력기기',
        nameEn: 'Korean power equipment',
        market: 'kr',
        symbols: [
            '267260.KS',
            '010120.KS',
            '298040.KS',
            '103590.KS',
            '062040.KS',
        ],
    },
    {
        id: 'kr_entertainment',
        nameKo: '국내 엔터',
        nameEn: 'Korean entertainment',
        market: 'kr',
        symbols: [
            '352820.KS',
            '035900.KQ',
            '041510.KQ',
            '122870.KQ',
            '182360.KQ',
        ],
    },
    {
        id: 'kr_cosmetics',
        nameKo: '국내 화장품',
        nameEn: 'Korean cosmetics',
        market: 'kr',
        symbols: [
            '090430.KS',
            '051900.KS',
            '192820.KS',
            '161890.KS',
            '278470.KS',
            '257720.KQ',
        ],
    },
    {
        id: 'kr_game',
        nameKo: '국내 게임',
        nameEn: 'Korean games',
        market: 'kr',
        symbols: [
            '259960.KS',
            '036570.KS',
            '251270.KS',
            '263750.KQ',
            '293490.KQ',
            '112040.KQ',
            '462870.KS',
        ],
    },
    {
        id: 'cybersecurity',
        nameKo: '사이버 보안',
        nameEn: 'Cybersecurity',
        market: 'us',
        symbols: ['CRWD', 'PANW', 'ZS', 'FTNT', 'S', 'OKTA', 'NET'],
    },
    {
        id: 'big_tech',
        nameKo: '미국 빅테크 7',
        nameEn: 'US big tech (Magnificent Seven)',
        market: 'us',
        symbols: ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA'],
    },
] as const satisfies readonly AgentTheme[];

/** One of the theme ids in {@link AGENT_THEMES}. */
export type AgentThemeId = (typeof AGENT_THEMES)[number]['id'];

export const AGENT_THEME_IDS: readonly AgentThemeId[] = AGENT_THEMES.map(
    theme => theme.id
);

/**
 * The theme with this id, or `undefined`.
 *
 * @param id - Theme id.
 * @returns The theme, or `undefined` when no theme has this id.
 */
export function findAgentTheme(id: string): AgentTheme | undefined {
    return AGENT_THEMES.find(theme => theme.id === id);
}
