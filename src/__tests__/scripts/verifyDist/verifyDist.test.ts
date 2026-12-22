import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    browserEntries,
    entryFiles,
    findUnresolvedAliases,
    inspectBrowserEntry,
    loadErrorWithoutPeers,
    optionalPeers,
} from '../../../../scripts/verifyDist/verifyDist';

describe('findUnresolvedAliases', () => {
    describe('alias가 남은 경우', () => {
        it.each([
            ["export { a } from '@/domain/x';", 'ESM 재노출'],
            ['const b = require("@/infrastructure/y");', 'CommonJS require'],
            ['const c = require ( "@/x" );', '공백이 낀 require'],
            [
                'readonly ids: import("@/domain/types").Id[];',
                '.d.ts 인라인 타입 참조',
            ],
            ["import '@/side-effect';", 'side-effect import'],
        ])('%s 를 잡는다 (%s)', source => {
            expect(
                findUnresolvedAliases([{ path: 'dist/x.js', text: source }])
            ).toEqual(['dist/x.js:1']);
        });
    });

    describe('alias가 해석된 경우', () => {
        it('상대경로 import는 통과한다', () => {
            expect(
                findUnresolvedAliases([
                    {
                        path: 'dist/x.js',
                        text: [
                            'const a = require("./domain/x");',
                            "export { b } from '../infrastructure/y';",
                            'readonly ids: import("../domain/types").Id[];',
                        ].join('\n'),
                    },
                ])
            ).toEqual([]);
        });

        it('주석 속 alias 예시는 통과한다', () => {
            expect(
                findUnresolvedAliases([
                    {
                        path: 'dist/x.js',
                        text: [
                            '/**',
                            " * 예: import { a } from '@/domain/x';",
                            ' */',
                            "// require('@/x')",
                        ].join('\n'),
                    },
                ])
            ).toEqual([]);
        });
    });

    it('남은 줄의 위치를 파일·줄 번호로 돌려준다', () => {
        expect(
            findUnresolvedAliases([
                { path: 'dist/a.js', text: 'ok\nrequire("@/x");' },
                { path: 'dist/b.d.ts', text: 'import("@/y").T' },
            ])
        ).toEqual(['dist/a.js:2', 'dist/b.d.ts:1']);
    });
});

describe('entryFiles', () => {
    it('main과 조건부 exports의 모든 대상을 중복 없이 모은다', () => {
        expect(
            entryFiles({
                main: 'dist/index.js',
                exports: {
                    '.': {
                        types: './dist/index.d.ts',
                        browser: './dist/index.client.js',
                        default: './dist/index.js',
                    },
                },
            })
        ).toEqual(['dist/index.client.js', 'dist/index.d.ts', 'dist/index.js']);
    });

    it('subpath exports도 따라간다', () => {
        expect(
            entryFiles({
                exports: {
                    '.': './dist/index.js',
                    './server': { default: './dist/server.js' },
                },
            })
        ).toEqual(['dist/index.js', 'dist/server.js']);
    });

    it('main·exports가 없으면 빈 목록이다', () => {
        expect(entryFiles({})).toEqual([]);
    });
});

describe('browserEntries', () => {
    it('browser 조건이 가리키는 파일만 고른다', () => {
        expect(
            browserEntries({
                exports: {
                    '.': {
                        types: './dist/index.d.ts',
                        browser: './dist/index.client.js',
                        default: './dist/index.js',
                    },
                },
            })
        ).toEqual(['dist/index.client.js']);
    });

    it('browser 조건 안의 중첩 조건도 따라간다', () => {
        expect(
            browserEntries({
                exports: {
                    '.': {
                        browser: { import: './dist/a.js' },
                        default: './b.js',
                    },
                },
            })
        ).toEqual(['dist/a.js']);
    });

    it('browser 조건이 없으면 빈 목록이다', () => {
        expect(browserEntries({ exports: './dist/index.js' })).toEqual([]);
        expect(browserEntries({})).toEqual([]);
    });
});

describe('inspectBrowserEntry', () => {
    const inspect = (
        files: Readonly<Record<string, string>>
    ): ReturnType<typeof inspectBrowserEntry> =>
        inspectBrowserEntry('dist/entry.js', new Map(Object.entries(files)));

    it('상대 경로 require를 끝까지 따라가고 순환에서도 끝난다', () => {
        expect(
            inspect({
                'dist/entry.js': 'const a = require("./domain/a");',
                'dist/domain/a.js': "const b = require('../shared');",
                'dist/shared/index.js':
                    'require("../domain/a"); require("..");',
                'dist/index.js': 'exports.x = 1;',
                'dist/server.js': 'const a = /(?<!x)y/;',
            })
        ).toEqual({
            files: [
                'dist/entry.js',
                'dist/domain/a.js',
                'dist/shared/index.js',
                'dist/index.js',
            ],
            lookbehinds: [],
            unchecked: [],
        });
    });

    it('닿은 파일의 후방 탐색을 찾는다', () => {
        expect(
            inspect({
                'dist/entry.js': 'require("./a");',
                'dist/a.js': 'const A = /(?<!\\d)원/;',
            }).lookbehinds
        ).toEqual(['dist/a.js: /(?<!\\d)원/']);
    });

    it.each([
        ['긍정형 리터럴', 'const A = /(?<=\\s)원/u;'],
        ['생성자에 넘긴 문자열', 'const A = new RegExp("(?<!x)y");'],
        ['String.raw', 'const A = new RegExp(String.raw`(?<!x)y`);'],
        ['값이 끼어든 템플릿의 앞', 'const A = `(?<!x)${B}`;'],
        ['값이 끼어든 템플릿의 가운데', 'const A = `${B}(?<!x)${C}`;'],
        ['값이 끼어든 템플릿의 뒤', 'const A = `${B}(?<!x)`;'],
        [
            '주석 기호가 든 문자열 뒤',
            'const G = "src/**"; const A = /(?<!x)y/; /* */',
        ],
    ])('%s 안의 후방 탐색을 찾는다', (_label, text) => {
        expect(inspect({ 'dist/entry.js': text }).lookbehinds).toHaveLength(1);
    });

    it('주석, 전방 탐색, 이름 붙인 그룹은 지나친다', () => {
        expect(
            inspect({
                'dist/entry.js': [
                    '/** `(?<!x)`를 쓰지 않는다. */',
                    '// (?<=x)',
                    'const A = /(?!x)(?=y)(?<year>\\d{4})/;',
                ].join('\n'),
            }).lookbehinds
        ).toEqual([]);
    });

    it.each([
        ['없는 경로', 'require("./b");', './b'],
        ['외부 패키지', 'require("jsonrepair");', 'jsonrepair'],
        ['값으로 만든 이름', 'require(name);', 'name'],
    ])('검사하지 못한 require를 돌려준다: %s', (_label, text, name) => {
        expect(inspect({ 'dist/entry.js': text }).unchecked).toEqual([
            `dist/entry.js → ${name}`,
        ]);
    });
});

describe('optionalPeers', () => {
    it('optional: true인 peer만 이름순으로 고른다', () => {
        expect(
            optionalPeers({
                peerDependenciesMeta: {
                    zeta: { optional: true },
                    alpha: { optional: true },
                    required: { optional: false },
                    bare: {},
                },
            })
        ).toEqual(['alpha', 'zeta']);
    });

    it('peerDependenciesMeta가 없으면 빈 목록이다', () => {
        expect(optionalPeers({})).toEqual([]);
    });
});

describe('loadErrorWithoutPeers', () => {
    const tempDirs: string[] = [];
    afterEach(() => {
        tempDirs
            .splice(0)
            .forEach(dir => rmSync(dir, { recursive: true, force: true }));
    });

    // 임시 디렉터리에 가짜 패키지를 실제로 설치해 둔다. 그래야 실패가 "막아서" 난 것인지
    // "원래 없어서" 난 것인지 구분된다(막지 않으면 로드가 성공해야 한다).
    const entryRequiring = (specifier: string): string => {
        const dir = mkdtempSync(join(tmpdir(), 'verify-dist-'));
        tempDirs.push(dir);
        for (const name of ['fake-peer', '@scope/pkg']) {
            const pkgDir = join(dir, 'node_modules', name);
            mkdirSync(join(pkgDir, 'sub'), { recursive: true });
            writeFileSync(join(pkgDir, 'index.js'), 'module.exports = 1;\n');
            writeFileSync(
                join(pkgDir, 'sub', 'index.js'),
                'module.exports = 2;\n'
            );
        }
        const entry = join(dir, 'index.js');
        writeFileSync(entry, `require(${JSON.stringify(specifier)});\n`);
        return entry;
    };

    it('막은 peer를 최상위에서 require하는 진입점은 실패를 돌려준다', () => {
        expect(
            loadErrorWithoutPeers(entryRequiring('fake-peer'), ['fake-peer'])
        ).toMatch(/Cannot find module 'fake-peer'/);
    });

    it('막은 peer의 하위 경로도 막는다', () => {
        expect(
            loadErrorWithoutPeers(entryRequiring('@scope/pkg/sub'), [
                '@scope/pkg',
            ])
        ).toMatch(/Cannot find module '@scope\/pkg\/sub'/);
    });

    it('소스 발췌 줄이 아니라 오류 메시지 줄을 돌려준다', () => {
        const dir = mkdtempSync(join(tmpdir(), 'verify-dist-'));
        tempDirs.push(dir);
        const entry = join(dir, 'index.js');
        writeFileSync(entry, "throw new TypeError('broken entry');\n");
        expect(loadErrorWithoutPeers(entry, [])).toBe(
            'TypeError: broken entry'
        );
    });

    it('막지 않은 패키지는 그대로 로드된다', () => {
        expect(
            loadErrorWithoutPeers(entryRequiring('fake-peer'), [
                '@upstash/redis',
            ])
        ).toBeNull();
    });
});
