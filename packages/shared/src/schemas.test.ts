import { describe, expect, it } from 'vitest';
import {
  chatRequestSchema,
  createCredentialSchema,
  createProviderSchema,
  createTemplateSchema,
  interpolateTemplate,
  registerSchema,
} from '../src/schemas';

describe('registerSchema', () => {
  it('accepts a valid registration', () => {
    const r = registerSchema.safeParse({
      name: 'Ada',
      email: 'ADA@Example.com',
      password: 'Sup3rSecret!',
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.email).toBe('ada@example.com');
  });

  it('rejects weak passwords', () => {
    const weak = ['short', 'alllettersonly', '12345678901'];
    for (const password of weak) {
      expect(registerSchema.safeParse({ name: 'A', email: 'a@b.co', password }).success).toBe(false);
    }
  });

  it('rejects invalid email', () => {
    expect(
      registerSchema.safeParse({ name: 'A', email: 'not-an-email', password: 'Abcdef1234' })
        .success,
    ).toBe(false);
  });
});

describe('chatRequestSchema', () => {
  it('accepts a plain message', () => {
    expect(chatRequestSchema.safeParse({ conversationId: 'cmx5zt6yc0000bdnz5pe5dlla', content: 'Hello' }).success).toBe(
      true,
    );
  });

  it('rejects empty and oversized content', () => {
    expect(chatRequestSchema.safeParse({ conversationId: 'c', content: '   ' }).success).toBe(false);
    const big = { conversationId: 'c', content: 'x'.repeat(32_001) };
    expect(chatRequestSchema.safeParse(big).success).toBe(false);
  });

  it('rejects out-of-range temperature', () => {
    expect(
      chatRequestSchema.safeParse({
        conversationId: 'c',
        content: 'hi',
        overrides: { temperature: 5 },
      }).success,
    ).toBe(false);
  });
});

describe('createProviderSchema', () => {
  it('requires baseUrl for OPENAI_COMPATIBLE', () => {
    const bad = createProviderSchema.safeParse({ name: 'Local', providerType: 'OPENAI_COMPATIBLE' });
    expect(bad.success).toBe(false);
    const ok = createProviderSchema.safeParse({
      name: 'Local',
      providerType: 'OPENAI_COMPATIBLE',
      baseUrl: 'http://localhost:11434/v1',
    });
    expect(ok.success).toBe(true);
  });

  it('requires baseUrl for AZURE_OPENAI', () => {
    expect(
      createProviderSchema.safeParse({ name: 'Azure', providerType: 'AZURE_OPENAI' }).success,
    ).toBe(false);
  });

  it('accepts OPENAI without baseUrl', () => {
    expect(
      createProviderSchema.safeParse({ name: 'OpenAI', providerType: 'OPENAI' }).success,
    ).toBe(true);
  });
});

describe('createCredentialSchema', () => {
  it('rejects short keys', () => {
    expect(
      createCredentialSchema.safeParse({ name: 'k', apiKey: 'abc' }).success,
    ).toBe(false);
  });

  it('accepts valid key with expiry', () => {
    expect(
      createCredentialSchema.safeParse({
        name: 'k',
        apiKey: 'sk-abcdef123456',
        expiresAt: new Date('2030-01-01T00:00:00Z').toISOString(),
      }).success,
    ).toBe(true);
  });
});

describe('createTemplateSchema', () => {
  it('defaults variables and tags', () => {
    const r = createTemplateSchema.parse({ title: 'T', content: 'Hello {{name}}' });
    expect(r.variables).toEqual([]);
    expect(r.tags).toEqual([]);
  });

  it('rejects invalid variable names', () => {
    expect(
      createTemplateSchema.safeParse({
        title: 'T',
        content: 'x',
        variables: [{ name: '9bad name' }],
      }).success,
    ).toBe(false);
  });
});

describe('interpolateTemplate', () => {
  it('substitutes variables', () => {
    const { result, missing } = interpolateTemplate('Hi {{ name }}, {{x}}!', {
      name: 'Ada',
      x: 'bye',
    });
    expect(result).toBe('Hi Ada, bye!');
    expect(missing).toEqual([]);
  });

  it('reports missing variables', () => {
    const { result, missing } = interpolateTemplate('Hi {{name}}', {});
    expect(result).toBe('Hi {{name}}');
    expect(missing).toEqual(['name']);
  });

  it('leaves unknown patterns intact', () => {
    const { result } = interpolateTemplate('code: {{a-b}} {{1x}}', {});
    expect(result).toBe('code: {{a-b}} {{1x}}');
  });
});
