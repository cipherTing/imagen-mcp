export const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
export const DEFAULT_MODEL = 'gpt-image-2.6-sunburst';
export const DEFAULT_TIMEOUT_MS = 120_000;
export const DEFAULT_ENABLE_EXTENDED_FORMATS = false;

export interface ImagenConfig {
  readonly apiKey: string | undefined;
  readonly baseUrl: string;
  readonly model: string;
  readonly timeoutMs: number;
  readonly enableExtendedFormats: boolean;
}

function readFirstNonEmpty(
  env: Record<string, string | undefined>,
  keys: readonly string[],
): string | undefined {
  for (const key of keys) {
    const value = env[key]?.trim();
    if (value) {
      return value;
    }
  }
  return undefined;
}

function normalizeBaseUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(
      `Invalid IMAGEN_BASE_URL / OPENAI_BASE_URL: "${raw}". Provide a valid http:// or https:// URL (e.g. https://api.openai.com/v1).`,
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `Unsupported protocol "${parsed.protocol}" in baseUrl "${raw}". Only http:// and https:// URLs are allowed.`,
    );
  }

  return raw.replace(/\/+$/, '');
}

function parseTimeoutMs(raw: string | undefined): number {
  if (raw === undefined) {
    return DEFAULT_TIMEOUT_MS;
  }

  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(
      `Invalid IMAGEN_TIMEOUT_MS: "${raw}". Expected a positive integer in milliseconds (e.g. 120000).`,
    );
  }
  return parsed;
}

function parseBooleanFlag(raw: string | undefined, name: string, fallback: boolean): boolean {
  if (raw === undefined) {
    return fallback;
  }

  switch (raw.toLowerCase()) {
    case '1':
    case 'true':
    case 'yes':
    case 'on':
      return true;
    case '0':
    case 'false':
    case 'no':
    case 'off':
      return false;
    default:
      throw new Error(
        `Invalid ${name}: "${raw}". Expected a boolean value ("true"/"false", "1"/"0", "yes"/"no", or "on"/"off").`,
      );
  }
}

export function loadConfig(env: Record<string, string | undefined> = process.env): ImagenConfig {
  const apiKey = readFirstNonEmpty(env, ['IMAGEN_API_KEY', 'OPENAI_API_KEY']);
  const rawBaseUrl = readFirstNonEmpty(env, ['IMAGEN_BASE_URL', 'OPENAI_BASE_URL']);
  const model = readFirstNonEmpty(env, ['IMAGEN_MODEL', 'OPENAI_IMAGE_MODEL']) ?? DEFAULT_MODEL;
  const rawTimeout = readFirstNonEmpty(env, ['IMAGEN_TIMEOUT_MS']);
  const rawEnableExtendedFormats = readFirstNonEmpty(env, ['IMAGEN_ENABLE_EXTENDED_FORMATS']);

  return {
    apiKey,
    baseUrl: rawBaseUrl ? normalizeBaseUrl(rawBaseUrl) : DEFAULT_BASE_URL,
    model,
    timeoutMs: parseTimeoutMs(rawTimeout),
    enableExtendedFormats: parseBooleanFlag(
      rawEnableExtendedFormats,
      'IMAGEN_ENABLE_EXTENDED_FORMATS',
      DEFAULT_ENABLE_EXTENDED_FORMATS,
    ),
  };
}

export function requireApiKey(config: ImagenConfig): string {
  if (!config.apiKey) {
    throw new Error(
      'Missing API key. Set IMAGEN_API_KEY (or fallback OPENAI_API_KEY) in the MCP server environment configuration.',
    );
  }
  return config.apiKey;
}
