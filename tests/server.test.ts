import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OpenAIImagesClient } from '../src/client.js';
import { loadConfig } from '../src/config.js';
import { createImagenServer } from '../src/server.js';

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const GIF_BYTES = Buffer.from('GIF89a\x01\x00\x01\x00', 'latin1');

describe('imagen-mcp end-to-end tool calls', () => {
  let workDir: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'imagen-mcp-e2e-'));
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  async function setup(mockFetch: typeof fetch, env: Record<string, string> = {}) {
    const config = loadConfig({
      IMAGEN_API_KEY: 'sk-test-key',
      IMAGEN_BASE_URL: 'https://relay.example.com/v1',
      IMAGEN_MODEL: 'gpt-image-2.6-flare',
      ...env,
    });
    const apiClient = new OpenAIImagesClient(config, mockFetch);
    const server = createImagenServer(config, apiClient);
    const mcpClient = new Client({ name: 'test-client', version: '0.1.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([mcpClient.connect(clientTransport), server.connect(serverTransport)]);
    return {
      mcpClient,
      cleanup: () => Promise.all([mcpClient.close(), server.close()]),
    };
  }

  function extractStructuredPaths(structuredContent: unknown): string[] {
    if (Array.isArray(structuredContent)) {
      return structuredContent as string[];
    }
    if (
      structuredContent !== null &&
      typeof structuredContent === 'object' &&
      'result' in structuredContent &&
      Array.isArray((structuredContent as { result?: unknown }).result)
    ) {
      return (structuredContent as { result: string[] }).result;
    }
    throw new Error(`Unexpected structuredContent shape: ${JSON.stringify(structuredContent)}`);
  }

  it('saves a generated image to output_dir and returns a JSON array of saved file paths', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          data: [{ b64_json: PNG_BYTES.toString('base64') }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );

    const { mcpClient, cleanup } = await setup(mockFetch);
    try {
      const saveDir = join(workDir, 'single');
      const result = await mcpClient.callTool({
        name: 'generate_image',
        arguments: {
          prompt: 'A calm mountain lake',
          output_dir: saveDir,
          quality: 'xhigh',
          complexity: 'high',
        },
      });

      expect(result.isError).toBeFalsy();
      const content = result.content as Array<{ type: string; text?: string }>;
      expect(content).toHaveLength(1);
      expect(content[0]!.type).toBe('text');

      const parsedPaths = JSON.parse(content[0]!.text ?? '') as string[];
      const structuredPaths = extractStructuredPaths(result.structuredContent);

      expect(parsedPaths).toHaveLength(1);
      expect(parsedPaths[0]).toMatch(/\.png$/);
      expect(structuredPaths).toEqual(parsedPaths);
      expect((await readFile(parsedPaths[0]!)).equals(PNG_BYTES)).toBe(true);
    } finally {
      await cleanup();
    }
  });

  it('saves multiple images to output_dir and returns all saved file paths as a JSON array', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          data: [
            { b64_json: PNG_BYTES.toString('base64') },
            { b64_json: JPEG_BYTES.toString('base64') },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );

    const { mcpClient, cleanup } = await setup(mockFetch);
    try {
      const saveDir = join(workDir, 'batch');
      const result = await mcpClient.callTool({
        name: 'generate_image',
        arguments: { prompt: 'Two variations', n: 2, output_dir: saveDir },
      });

      expect(result.isError).toBeFalsy();
      const content = result.content as Array<{ type: string; text?: string }>;
      expect(content).toHaveLength(1);
      expect(content.some((c) => c.type === 'image')).toBe(false);

      const parsedPaths = JSON.parse(content[0]!.text ?? '') as string[];
      const structuredPaths = extractStructuredPaths(result.structuredContent);

      expect(parsedPaths).toHaveLength(2);
      expect(structuredPaths).toEqual(parsedPaths);
      expect((await readFile(parsedPaths[0]!)).equals(PNG_BYTES)).toBe(true);
      expect((await readFile(parsedPaths[1]!)).equals(JPEG_BYTES)).toBe(true);
    } finally {
      await cleanup();
    }
  });

  it('edits a local image with markup overlay and returns a JSON array with the saved file path', async () => {
    const srcImg = join(workDir, 'src.png');
    const markupImg = join(workDir, 'markup.png');
    await writeFile(srcImg, PNG_BYTES);
    await writeFile(markupImg, PNG_BYTES);

    let receivedUrl = '';
    const mockFetch: typeof fetch = async (input) => {
      receivedUrl = String(input);
      return new Response(
        JSON.stringify({ data: [{ b64_json: PNG_BYTES.toString('base64') }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    const { mcpClient, cleanup } = await setup(mockFetch);
    try {
      const outDir = join(workDir, 'edited');
      const result = await mcpClient.callTool({
        name: 'edit_image',
        arguments: {
          prompt: 'Recolor circled region',
          images: [srcImg],
          markup: markupImg,
          complexity: 'low',
          output_dir: outDir,
        },
      });

      expect(receivedUrl).toBe('https://relay.example.com/v1/images/edits');
      expect(result.isError).toBeFalsy();
      const content = result.content as Array<{ type: string; text?: string }>;
      expect(content).toHaveLength(1);
      expect(content[0]!.type).toBe('text');
      const parsedPaths = JSON.parse(content[0]!.text ?? '') as string[];
      const structuredPaths = extractStructuredPaths(result.structuredContent);
      expect(parsedPaths).toHaveLength(1);
      expect(structuredPaths).toEqual(parsedPaths);
    } finally {
      await cleanup();
    }
  });

  it('gates both GIF and SVG under IMAGEN_ENABLE_EXTENDED_FORMATS', async () => {
    const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8');
    const mockFetch: typeof fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { output_format?: string };
      const isSvg = body.output_format === 'svg';
      return new Response(
        JSON.stringify({
          output_format: isSvg ? 'svg' : 'gif',
          data: [{ b64_json: (isSvg ? svgBytes : GIF_BYTES).toString('base64') }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    const saveDir = join(workDir, 'ext');

    const disabled = await setup(mockFetch);
    try {
      const gifRes = await disabled.mcpClient.callTool({
        name: 'generate_image',
        arguments: { prompt: 'Looping flame', output_dir: saveDir, output_format: 'gif' },
      });
      expect(gifRes.isError).toBe(true);

      const svgRes = await disabled.mcpClient.callTool({
        name: 'generate_image',
        arguments: { prompt: 'Vector icon', output_dir: saveDir, output_format: 'svg' },
      });
      expect(svgRes.isError).toBe(true);
    } finally {
      await disabled.cleanup();
    }

    const enabled = await setup(mockFetch, { IMAGEN_ENABLE_EXTENDED_FORMATS: 'true' });
    try {
      const gifRes = await enabled.mcpClient.callTool({
        name: 'generate_image',
        arguments: {
          prompt: 'Looping flame',
          output_dir: saveDir,
          output_format: 'gif',
          frame_count: 8,
          frame_duration_ms: 150,
        },
      });
      expect(gifRes.isError).toBeFalsy();
      const gifPaths = extractStructuredPaths(gifRes.structuredContent);
      expect(gifPaths).toHaveLength(1);
      expect(gifPaths[0]).toMatch(/\.gif$/);
      expect(JSON.parse((gifRes.content as Array<{ text?: string }>)[0]!.text ?? '')).toEqual(
        gifPaths,
      );

      const svgRes = await enabled.mcpClient.callTool({
        name: 'generate_image',
        arguments: { prompt: 'Vector icon', output_dir: saveDir, output_format: 'svg' },
      });
      expect(svgRes.isError).toBeFalsy();
      const svgPaths = extractStructuredPaths(svgRes.structuredContent);
      expect(svgPaths).toHaveLength(1);
      expect(svgPaths[0]).toMatch(/\.svg$/);
      expect(JSON.parse((svgRes.content as Array<{ text?: string }>)[0]!.text ?? '')).toEqual(
        svgPaths,
      );
    } finally {
      await enabled.cleanup();
    }
  });

  it('rejects missing output_dir and runtime validation failures with isError: true', async () => {
    const mockFetch: typeof fetch = async () => {
      throw new Error('fetch should not be called on validation error');
    };

    const { mcpClient, cleanup } = await setup(mockFetch);
    try {
      const missingDir = await mcpClient.callTool({
        name: 'generate_image',
        arguments: { prompt: 'A cat' },
      });
      expect(missingDir.isError).toBe(true);

      const badN = await mcpClient.callTool({
        name: 'generate_image',
        arguments: { prompt: 'A cat', output_dir: workDir, n: 1.5 },
      });
      expect(badN.isError).toBe(true);

      const badDir = await mcpClient.callTool({
        name: 'generate_image',
        arguments: { prompt: 'A cat', output_dir: join(workDir, 'cat.png') },
      });
      expect(badDir.isError).toBe(true);
      const text = (badDir.content as Array<{ text?: string }>)[0]?.text ?? '';
      expect(text).toMatch(/directory/i);

      const conflict = await mcpClient.callTool({
        name: 'edit_image',
        arguments: {
          prompt: 'edit',
          output_dir: workDir,
          images: ['/a.png'],
          mask: '/mask.png',
          markup: '/markup.png',
        },
      });
      expect(conflict.isError).toBe(true);
    } finally {
      await cleanup();
    }
  });
});
