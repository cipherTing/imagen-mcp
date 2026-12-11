import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BASE_URL,
  DEFAULT_ENABLE_EXTENDED_FORMATS,
  DEFAULT_MODEL,
  DEFAULT_TIMEOUT_MS,
  loadConfig,
  requireApiKey,
} from '../src/config.js';

describe('loadConfig', () => {
  it('uses defaults when no environment variables are set', () => {
    const config = loadConfig({});
    expect(config.apiKey).toBeUndefined();
    expect(config.baseUrl).toBe(DEFAULT_BASE_URL);
    expect(config.model).toBe(DEFAULT_MODEL);
    expect(config.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
    expect(config.timeoutMs).toBe(120_000);
    expect(config.enableExtendedFormats).toBe(DEFAULT_ENABLE_EXTENDED_FORMATS);
    expect(config.enableExtendedFormats).toBe(false);
  });

  it('prefers IMAGEN_* variables over OPENAI_* fallbacks', () => {
    const config = loadConfig({
      IMAGEN_API_KEY: 'sk-imagen',
      OPENAI_API_KEY: 'sk-openai',
      IMAGEN_BASE_URL: 'https://relay.example.com/v1///',
      OPENAI_BASE_URL: 'https://fallback.example.com/v1',
      IMAGEN_MODEL: 'gpt-image-2.6-flare',
      OPENAI_IMAGE_MODEL: 'gpt-image-2.6-sunburst',
      IMAGEN_TIMEOUT_MS: '60000',
      IMAGEN_ENABLE_EXTENDED_FORMATS: 'true',
    });

    expect(config.apiKey).toBe('sk-imagen');
    expect(config.baseUrl).toBe('https://relay.example.com/v1');
    expect(config.model).toBe('gpt-image-2.6-flare');
    expect(config.timeoutMs).toBe(60_000);
    expect(config.enableExtendedFormats).toBe(true);
  });

  it('falls back to OPENAI_* variables when IMAGEN_* variables are unset or blank', () => {
    const config = loadConfig({
      IMAGEN_API_KEY: '   ',
      OPENAI_API_KEY: 'sk-openai-only',
      OPENAI_BASE_URL: 'https://gateway.example.com/openai/v1/',
      OPENAI_IMAGE_MODEL: 'gpt-image-2.6-flare',
    });

    expect(config.apiKey).toBe('sk-openai-only');
    expect(config.baseUrl).toBe('https://gateway.example.com/openai/v1');
    expect(config.model).toBe('gpt-image-2.6-flare');
    expect(config.enableExtendedFormats).toBe(false);
  });

  it('parses IMAGEN_ENABLE_EXTENDED_FORMATS truthy/falsy values and rejects invalid values', () => {
    expect(loadConfig({ IMAGEN_ENABLE_EXTENDED_FORMATS: 'true' }).enableExtendedFormats).toBe(true);
    expect(loadConfig({ IMAGEN_ENABLE_EXTENDED_FORMATS: 'TRUE' }).enableExtendedFormats).toBe(true);
    expect(loadConfig({ IMAGEN_ENABLE_EXTENDED_FORMATS: '1' }).enableExtendedFormats).toBe(true);
    expect(loadConfig({ IMAGEN_ENABLE_EXTENDED_FORMATS: 'yes' }).enableExtendedFormats).toBe(true);
    expect(loadConfig({ IMAGEN_ENABLE_EXTENDED_FORMATS: 'on' }).enableExtendedFormats).toBe(true);

    expect(loadConfig({ IMAGEN_ENABLE_EXTENDED_FORMATS: 'false' }).enableExtendedFormats).toBe(false);
    expect(loadConfig({ IMAGEN_ENABLE_EXTENDED_FORMATS: '0' }).enableExtendedFormats).toBe(false);
    expect(loadConfig({ IMAGEN_ENABLE_EXTENDED_FORMATS: 'no' }).enableExtendedFormats).toBe(false);
    expect(loadConfig({ IMAGEN_ENABLE_EXTENDED_FORMATS: 'off' }).enableExtendedFormats).toBe(false);
    expect(loadConfig({ IMAGEN_ENABLE_EXTENDED_FORMATS: '   ' }).enableExtendedFormats).toBe(false);

    expect(() => loadConfig({ IMAGEN_ENABLE_EXTENDED_FORMATS: 'maybe' })).toThrow(
      /IMAGEN_ENABLE_EXTENDED_FORMATS/,
    );
  });

  it('preserves custom baseUrl path without blindly appending /v1', () => {
    const config = loadConfig({
      IMAGEN_BASE_URL: 'http://127.0.0.1:8080/custom-prefix/',
    });
    expect(config.baseUrl).toBe('http://127.0.0.1:8080/custom-prefix');
  });

  it('rejects invalid or non-http(s) baseUrl values', () => {
    expect(() => loadConfig({ IMAGEN_BASE_URL: 'not-a-url' })).toThrow(/baseUrl|IMAGEN_BASE_URL/i);
    expect(() => loadConfig({ IMAGEN_BASE_URL: 'ftp://example.com/v1' })).toThrow(/http/i);
  });

  it('rejects invalid IMAGEN_TIMEOUT_MS values', () => {
    expect(() => loadConfig({ IMAGEN_TIMEOUT_MS: 'abc' })).toThrow(/IMAGEN_TIMEOUT_MS/);
    expect(() => loadConfig({ IMAGEN_TIMEOUT_MS: '0' })).toThrow(/IMAGEN_TIMEOUT_MS/);
    expect(() => loadConfig({ IMAGEN_TIMEOUT_MS: '-500' })).toThrow(/IMAGEN_TIMEOUT_MS/);
  });
});

describe('requireApiKey', () => {
  it('returns the configured api key when present', () => {
    const config = loadConfig({ IMAGEN_API_KEY: 'sk-test' });
    expect(requireApiKey(config)).toBe('sk-test');
  });

  it('throws an actionable error when api key is missing', () => {
    const config = loadConfig({});
    expect(() => requireApiKey(config)).toThrow(/IMAGEN_API_KEY.*OPENAI_API_KEY/);
  });
});
