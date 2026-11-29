import { describe, expect, it } from 'vitest';
import { getProviderForModel } from '@/domain/llm/providers';
import type { ModelId } from '@/domain/types';

describe('getProviderForModel', () => {
    describe('active models resolved via MODEL_SPECS', () => {
        it('returns google for gemini-3.5-flash-lite', () => {
            expect(getProviderForModel('gemini-3.5-flash-lite')).toBe('google');
        });

        it('returns anthropic for claude-haiku-5-5', () => {
            expect(getProviderForModel('claude-haiku-5-5')).toBe('anthropic');
        });

        it('returns openai for gpt-6-luna', () => {
            expect(getProviderForModel('gpt-6-luna')).toBe('openai');
        });

        it.each([
            ['claude-fable-5-2', 'anthropic'],
            ['gpt-6.2-sol', 'openai'],
            ['gpt-6.2-astra', 'openai'],
            ['gemini-4-carbon', 'google'],
            ['gemini-4-neon', 'google'],
            ['gemini-4-hydrogen', 'google'],
        ] as const)('returns the provider for new id %s', (model, provider) => {
            expect(getProviderForModel(model)).toBe(provider);
        });

        it('returns deepseek for deepseek-v4.1-flash', () => {
            expect(getProviderForModel('deepseek-v4.1-flash')).toBe('deepseek');
        });
    });

    describe('deprecated models resolved via prefix fallback', () => {
        it('returns anthropic for deprecated claude-sonnet-4', () => {
            expect(getProviderForModel('claude-sonnet-4' as ModelId)).toBe(
                'anthropic'
            );
        });

        it('returns google for deprecated gemini-1.0-pro', () => {
            expect(getProviderForModel('gemini-1.0-pro' as ModelId)).toBe(
                'google'
            );
        });

        it('returns openai for unknown gpt-prefixed model', () => {
            expect(getProviderForModel('gpt-4-turbo' as ModelId)).toBe(
                'openai'
            );
        });

        it.each([
            ['claude-fable-5-1', 'anthropic'],
            ['gpt-6-astra', 'openai'],
            ['gpt-6.1-sol', 'openai'],
        ] as const)(
            'still resolves retired id %s by prefix',
            (model, provider) => {
                expect(getProviderForModel(model as ModelId)).toBe(provider);
            }
        );

        it('returns deepseek for unknown deepseek-prefixed model', () => {
            expect(getProviderForModel('deepseek-foo' as ModelId)).toBe(
                'deepseek'
            );
        });
    });

    describe('unknown modelId', () => {
        it('throws for a typo that does not match any recognized prefix', () => {
            expect(() =>
                getProviderForModel('glaude-haiku' as ModelId)
            ).toThrow(/unknown modelId/);
        });

        it('throws for an empty string', () => {
            expect(() => getProviderForModel('' as ModelId)).toThrow(
                /unknown modelId/
            );
        });
    });
});
