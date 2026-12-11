import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { findForbiddenSchemaKeywords } from '../src/schemas.js';
import { createImagenServer } from '../src/server.js';

describe('MCP tools/list harness JSON Schema compatibility', () => {
  async function listToolsForEnv(env: Record<string, string>) {
    const server = createImagenServer(loadConfig(env));
    const client = new Client({ name: 'schema-audit-client', version: '0.1.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
    try {
      const { tools } = await client.listTools();
      return tools;
    } finally {
      await Promise.all([client.close(), server.close()]);
    }
  }

  it('default mode (IMAGEN_ENABLE_EXTENDED_FORMATS=false): hides gif/svg & frame params, zero forbidden keywords', async () => {
    const tools = await listToolsForEnv({});
    expect(tools.map((t) => t.name).sort()).toEqual(['edit_image', 'generate_image']);

    for (const tool of tools) {
      expect(tool.description).toBeTruthy();
      expect(tool.description).toMatch(/JSON array of absolute file paths/i);
      expect(tool.description).not.toMatch(/codex|!\[/i);
      expect(tool.annotations).toEqual({
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      });

      expect(findForbiddenSchemaKeywords(tool.inputSchema)).toEqual([]);
      expect(tool.outputSchema).toBeDefined();
      expect(findForbiddenSchemaKeywords(tool.outputSchema)).toEqual([]);

      const outSchema = tool.outputSchema as {
        type?: string;
        items?: { type?: string };
        properties?: { result?: { type?: string; items?: { type?: string } } };
      };
      const arraySchema = outSchema.type === 'array' ? outSchema : outSchema.properties?.result;
      expect(arraySchema?.type).toBe('array');
      expect(arraySchema?.items?.type).toBe('string');

      const schema = tool.inputSchema as {
        required?: string[];
        properties?: Record<string, { enum?: string[] }>;
      };
      expect(schema.required).toContain('output_dir');
      const props = schema.properties ?? {};
      expect(props).not.toHaveProperty('model');
      expect(props).not.toHaveProperty('response_format');
      expect(props).not.toHaveProperty('input_fidelity');
      expect(props).not.toHaveProperty('frame_count');
      expect(props).not.toHaveProperty('frame_duration_ms');
      expect(props.output_format?.enum).toEqual(['png', 'jpeg', 'webp']);
      expect(props.quality?.enum).toEqual(['auto', 'low', 'medium', 'high', 'xhigh', 'max']);
      expect(props.complexity?.enum).toEqual(['low', 'medium', 'high']);
    }
  });

  it('extended formats mode (IMAGEN_ENABLE_EXTENDED_FORMATS=true): exposes gif/svg & frame params with zero forbidden keywords', async () => {
    const tools = await listToolsForEnv({ IMAGEN_ENABLE_EXTENDED_FORMATS: 'true' });

    for (const tool of tools) {
      expect(findForbiddenSchemaKeywords(tool.inputSchema)).toEqual([]);
      if (tool.outputSchema) {
        expect(findForbiddenSchemaKeywords(tool.outputSchema)).toEqual([]);
      }

      const props = (tool.inputSchema as { properties?: Record<string, { enum?: string[]; type?: string }> }).properties ?? {};
      expect(props.frame_count?.type).toBe('number');
      expect(props.frame_duration_ms?.type).toBe('number');
      if (tool.name === 'generate_image') {
        expect(props.output_format?.enum).toEqual(['png', 'jpeg', 'webp', 'gif', 'svg']);
      } else {
        expect(props.output_format?.enum).toEqual(['png', 'jpeg', 'webp', 'gif']);
      }
    }
  });
});
