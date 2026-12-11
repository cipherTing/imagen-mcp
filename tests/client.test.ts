import { describe, expect, it } from 'vitest';
import { OpenAIImagesClient } from '../src/client.js';
import { loadConfig } from '../src/config.js';

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const GIF_BYTES = Buffer.from('GIF89a\x01\x00\x01\x00', 'latin1');

describe('OpenAIImagesClient (powered by official openai SDK)', () => {
  it('calls {baseUrl}/images/generations via openai SDK with 2.6 fields and decodes b64_json', async () => {
    let capturedUrl = '';
    let capturedInit: RequestInit | undefined;

    const mockFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedInit = init;
      return new Response(
        JSON.stringify({
          created: 1733800000,
          output_format: 'png',
          data: [{ b64_json: PNG_BYTES.toString('base64'), revised_prompt: 'A refined red fox' }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    const config = loadConfig({
      IMAGEN_API_KEY: 'sk-secret-key',
      IMAGEN_BASE_URL: 'https://relay.example.com/v1/',
      IMAGEN_MODEL: 'gpt-image-2.6-sunburst',
    });
    const client = new OpenAIImagesClient(config, mockFetch);

    const result = await client.generate({
      prompt: 'A red fox',
      n: 1,
      size: '1024x1024',
      quality: 'xhigh',
      complexity: 'medium',
    });

    expect(capturedUrl).toBe('https://relay.example.com/v1/images/generations');
    expect(capturedInit?.method).toBe('POST');
    const headers = new Headers(capturedInit?.headers);
    expect(headers.get('authorization')).toBe('Bearer sk-secret-key');

    const sentBody = JSON.parse(String(capturedInit?.body));
    expect(sentBody).toEqual({
      model: 'gpt-image-2.6-sunburst',
      prompt: 'A red fox',
      n: 1,
      size: '1024x1024',
      quality: 'xhigh',
      complexity: 'medium',
    });
    expect(sentBody).not.toHaveProperty('response_format');

    expect(result.model).toBe('gpt-image-2.6-sunburst');
    expect(result.images).toHaveLength(1);
    expect(result.images[0]!.bytes.equals(PNG_BYTES)).toBe(true);
    expect(result.images[0]!.mimeType).toBe('image/png');
    expect(result.images[0]!.ext).toBe('png');
    expect(result.revisedPrompts).toEqual(['A refined red fox']);
  });

  it('forwards GIF parameters (frame_count, frame_duration_ms) when generating GIFs', async () => {
    let sentBody: Record<string, unknown> = {};

    const mockFetch: typeof fetch = async (_input, init) => {
      sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          output_format: 'gif',
          data: [{ b64_json: GIF_BYTES.toString('base64') }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    const config = loadConfig({
      IMAGEN_API_KEY: 'sk-test',
      IMAGEN_MODEL: 'gpt-image-2.6-sunburst',
      IMAGEN_ENABLE_EXTENDED_FORMATS: 'true',
    });
    const client = new OpenAIImagesClient(config, mockFetch);

    const result = await client.generate({
      prompt: 'A glowing paper lantern',
      output_format: 'gif',
      frame_count: 9,
      frame_duration_ms: 200,
    });

    expect(sentBody.output_format).toBe('gif');
    expect(sentBody.frame_count).toBe(9);
    expect(sentBody.frame_duration_ms).toBe(200);
    expect(result.images[0]!.ext).toBe('gif');
    expect(result.images[0]!.mimeType).toBe('image/gif');
  });

  it('downloads image bytes when a relay returns url instead of b64_json', async () => {
    const calls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith('/images/generations')) {
        return new Response(
          JSON.stringify({
            data: [{ url: 'https://cdn.example.com/generated/1.jpg' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JPEG_BYTES, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      });
    };

    const config = loadConfig({ IMAGEN_API_KEY: 'sk-test', IMAGEN_MODEL: 'custom-model' });
    const client = new OpenAIImagesClient(config, mockFetch);

    const result = await client.generate({ prompt: 'A sunset' });
    expect(calls).toEqual([
      'https://api.openai.com/v1/images/generations',
      'https://cdn.example.com/generated/1.jpg',
    ]);
    expect(result.model).toBe('custom-model');
    expect(result.images[0]!.bytes.equals(JPEG_BYTES)).toBe(true);
    expect(result.images[0]!.ext).toBe('jpg');
    expect(result.images[0]!.mimeType).toBe('image/jpeg');
  });

  it('sends multipart form-data via openai SDK with single "image", optional "mask" or "markup", and "complexity"', async () => {
    let capturedForm: FormData | undefined;
    let capturedUrl = '';

    const mockFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedForm = init?.body as FormData;
      return new Response(
        JSON.stringify({ data: [{ b64_json: PNG_BYTES.toString('base64') }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    const config = loadConfig({
      IMAGEN_API_KEY: 'sk-test',
      IMAGEN_BASE_URL: 'https://relay.example.com/v1',
      IMAGEN_MODEL: 'gpt-image-2.6-flare',
    });
    const client = new OpenAIImagesClient(config, mockFetch);

    await client.edit({
      prompt: 'Recolor the circled vase to cobalt blue',
      images: [{ filename: 'kitchen.png', mimeType: 'image/png', bytes: PNG_BYTES }],
      markup: { filename: 'markup.png', mimeType: 'image/png', bytes: PNG_BYTES },
      quality: 'max',
      complexity: 'low',
    });

    expect(capturedUrl).toBe('https://relay.example.com/v1/images/edits');
    expect(capturedForm).toBeInstanceOf(FormData);
    expect(capturedForm!.get('model')).toBe('gpt-image-2.6-flare');
    expect(capturedForm!.get('prompt')).toBe('Recolor the circled vase to cobalt blue');
    expect(capturedForm!.get('quality')).toBe('max');
    expect(capturedForm!.get('complexity')).toBe('low');
    expect(capturedForm!.getAll('image')).toHaveLength(1);
    expect(capturedForm!.getAll('image[]')).toHaveLength(0);
    expect(capturedForm!.get('markup')).toBeTruthy();
  });

  it('sends multipart field "image[]" when editing with multiple reference images', async () => {
    let capturedForm: FormData | undefined;

    const mockFetch: typeof fetch = async (_input, init) => {
      capturedForm = init?.body as FormData;
      return new Response(
        JSON.stringify({ data: [{ b64_json: PNG_BYTES.toString('base64') }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    const config = loadConfig({ IMAGEN_API_KEY: 'sk-test' });
    const client = new OpenAIImagesClient(config, mockFetch);

    await client.edit({
      prompt: 'Combine into a gift basket',
      images: [
        { filename: 'a.png', mimeType: 'image/png', bytes: PNG_BYTES },
        { filename: 'b.jpg', mimeType: 'image/jpeg', bytes: JPEG_BYTES },
      ],
    });

    expect(capturedForm!.getAll('image[]')).toHaveLength(2);
    expect(capturedForm!.getAll('image')).toHaveLength(0);
  });

  it('extracts OpenAI APIError details without leaking apiKey', async () => {
    const secret = 'sk-super-secret-value';
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: {
            message: `Invalid key ${secret} rejected by upstream`,
            code: 'invalid_api_key',
          },
        }),
        { status: 401, headers: { 'content-type': 'application/json' } },
      );

    const config = loadConfig({ IMAGEN_API_KEY: secret });
    const client = new OpenAIImagesClient(config, mockFetch);

    await expect(client.generate({ prompt: 'test' })).rejects.toThrow(/401/);
    try {
      await client.generate({ prompt: 'test' });
    } catch (err) {
      expect(String(err)).not.toContain(secret);
    }
  });

  it('does not silently retry upstream 5xx/504 errors on billable image requests', async () => {
    let attempts = 0;
    const mockFetch: typeof fetch = async () => {
      attempts += 1;
      return new Response(JSON.stringify({ error: { message: 'Gateway timeout' } }), {
        status: 504,
        headers: { 'content-type': 'application/json' },
      });
    };

    const config = loadConfig({ IMAGEN_API_KEY: 'sk-test' });
    const client = new OpenAIImagesClient(config, mockFetch);

    await expect(client.generate({ prompt: 'test' })).rejects.toThrow(/504/);
    expect(attempts).toBe(1);
  });
});
