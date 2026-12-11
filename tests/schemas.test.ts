import { describe, expect, it } from 'vitest';
import * as z from 'zod/v4';
import {
  FORBIDDEN_SCHEMA_KEYWORDS,
  createEditImageInputSchema,
  createGenerateImageInputSchema,
  findForbiddenSchemaKeywords,
  imageToolOutputSchema,
  validateEditInput,
  validateGenerateInput,
} from '../src/schemas.js';

describe('harness-safe JSON schemas (gpt-image-2.6)', () => {
  it('emits zero forbidden JSON Schema keywords for both default and extended-formats schemas', () => {
    for (const enableExtendedFormats of [false, true]) {
      const genJson = z.toJSONSchema(createGenerateImageInputSchema({ enableExtendedFormats }));
      const editJson = z.toJSONSchema(createEditImageInputSchema({ enableExtendedFormats }));
      expect(findForbiddenSchemaKeywords(genJson)).toEqual([]);
      expect(findForbiddenSchemaKeywords(editJson)).toEqual([]);
    }
    const outJson = z.toJSONSchema(imageToolOutputSchema);
    expect(findForbiddenSchemaKeywords(outJson)).toEqual([]);
  });

  it('requires output_dir on both tools and defines outputSchema as a string array of file paths', () => {
    const genJson = z.toJSONSchema(createGenerateImageInputSchema()) as { required?: string[] };
    const editJson = z.toJSONSchema(createEditImageInputSchema()) as { required?: string[] };
    const outJson = z.toJSONSchema(imageToolOutputSchema) as {
      type?: string;
      items?: { type?: string };
      description?: string;
    };

    expect(genJson.required).toEqual(expect.arrayContaining(['prompt', 'output_dir']));
    expect(editJson.required).toEqual(expect.arrayContaining(['prompt', 'images', 'output_dir']));
    expect(outJson.type).toBe('array');
    expect(outJson.items?.type).toBe('string');
    expect(outJson.description).toMatch(/path/i);
  });

  it('toggles gif, svg, and frame_count/frame_duration_ms together under enableExtendedFormats', () => {
    const genOff = z.toJSONSchema(
      createGenerateImageInputSchema({ enableExtendedFormats: false }),
    ) as {
      properties: Record<string, { enum?: string[] }>;
    };
    expect(genOff.properties).not.toHaveProperty('frame_count');
    expect(genOff.properties).not.toHaveProperty('frame_duration_ms');
    expect(genOff.properties.output_format?.enum).toEqual(['png', 'jpeg', 'webp']);

    const editOff = z.toJSONSchema(
      createEditImageInputSchema({ enableExtendedFormats: false }),
    ) as {
      properties: Record<string, { enum?: string[] }>;
    };
    expect(editOff.properties).not.toHaveProperty('frame_count');
    expect(editOff.properties).not.toHaveProperty('frame_duration_ms');
    expect(editOff.properties.output_format?.enum).toEqual(['png', 'jpeg', 'webp']);

    const genOn = z.toJSONSchema(
      createGenerateImageInputSchema({ enableExtendedFormats: true }),
    ) as {
      properties: Record<string, { enum?: string[] }>;
    };
    expect(genOn.properties).toHaveProperty('frame_count');
    expect(genOn.properties).toHaveProperty('frame_duration_ms');
    expect(genOn.properties.output_format?.enum).toEqual(['png', 'jpeg', 'webp', 'gif', 'svg']);

    const editOn = z.toJSONSchema(
      createEditImageInputSchema({ enableExtendedFormats: true }),
    ) as {
      properties: Record<string, { enum?: string[] }>;
    };
    expect(editOn.properties).toHaveProperty('frame_count');
    expect(editOn.properties).toHaveProperty('frame_duration_ms');
    expect(editOn.properties.output_format?.enum).toEqual(['png', 'jpeg', 'webp', 'gif']);
  });

  it('excludes parameters unsupported by gpt-image-2.6 (response_format, input_fidelity, model)', () => {
    const gen = z.toJSONSchema(
      createGenerateImageInputSchema({ enableExtendedFormats: true }),
    ) as {
      properties: Record<string, unknown>;
    };
    const edit = z.toJSONSchema(
      createEditImageInputSchema({ enableExtendedFormats: true }),
    ) as {
      properties: Record<string, unknown>;
    };

    for (const props of [gen.properties, edit.properties]) {
      expect(props).not.toHaveProperty('response_format');
      expect(props).not.toHaveProperty('input_fidelity');
      expect(props).not.toHaveProperty('model');
      expect(props).toHaveProperty('complexity');
      expect(props).toHaveProperty('quality');
    }
    expect(edit.properties).toHaveProperty('markup');
    expect(edit.properties).toHaveProperty('mask');
    expect(gen.properties).not.toHaveProperty('markup');
  });

  it('detects forbidden keywords including nested minimum/maximum/pattern/anyOf', () => {
    const badSchema = {
      type: 'object',
      properties: {
        n: { type: 'integer', minimum: 1, maximum: 10 },
        name: { type: 'string', minLength: 1, pattern: '^[a-z]+$' },
        nested: { anyOf: [{ type: 'string' }, { type: 'null' }] },
      },
    };
    const hits = findForbiddenSchemaKeywords(badSchema);
    expect(hits).toEqual(
      expect.arrayContaining([
        expect.stringContaining('minimum'),
        expect.stringContaining('maximum'),
        expect.stringContaining('minLength'),
        expect.stringContaining('pattern'),
        expect.stringContaining('anyOf'),
      ]),
    );
    expect(FORBIDDEN_SCHEMA_KEYWORDS).toContain('minimum');
    expect(FORBIDDEN_SCHEMA_KEYWORDS).toContain('maximum');
  });
});

describe('validateGenerateInput', () => {
  it('accepts valid minimal, full 2.6, SVG, and GIF arguments', () => {
    expect(validateGenerateInput({ prompt: 'A red fox in snow', output_dir: '/tmp/out' })).toBeNull();
    expect(
      validateGenerateInput({
        prompt: 'A minimalist icon',
        output_dir: '/tmp/out',
        n: 4,
        size: '1536x1024',
        quality: 'xhigh',
        complexity: 'high',
        background: 'transparent',
        output_format: 'png',
        moderation: 'auto',
      }),
    ).toBeNull();
    expect(
      validateGenerateInput({
        prompt: 'Compressed photo',
        output_dir: '/tmp/out',
        output_format: 'jpeg',
        output_compression: 85,
      }),
    ).toBeNull();
    expect(
      validateGenerateInput(
        {
          prompt: 'Vector logo',
          output_dir: '/tmp/out',
          output_format: 'svg',
          background: 'transparent',
          n: 1,
        },
        { enableExtendedFormats: true },
      ),
    ).toBeNull();
    expect(
      validateGenerateInput(
        {
          prompt: 'Looping lantern animation',
          output_dir: '/tmp/out',
          output_format: 'gif',
          frame_count: 9,
          frame_duration_ms: 200,
        },
        { enableExtendedFormats: true },
      ),
    ).toBeNull();
  });

  it('rejects empty or whitespace-only prompt or output_dir', () => {
    expect(validateGenerateInput({ prompt: '', output_dir: '/tmp/out' })).toMatch(/prompt/i);
    expect(validateGenerateInput({ prompt: '   \n\t ', output_dir: '/tmp/out' })).toMatch(/prompt/i);
    expect(validateGenerateInput({ prompt: 'ok', output_dir: '' })).toMatch(/output_dir/i);
    expect(validateGenerateInput({ prompt: 'ok', output_dir: '   ' })).toMatch(/output_dir/i);
  });

  it('rejects non-integer or out-of-range n, and n > 1 with svg', () => {
    expect(validateGenerateInput({ prompt: 'ok', output_dir: '/tmp/out', n: 0 })).toMatch(/n\b/);
    expect(validateGenerateInput({ prompt: 'ok', output_dir: '/tmp/out', n: 11 })).toMatch(/n\b/);
    expect(validateGenerateInput({ prompt: 'ok', output_dir: '/tmp/out', n: 1.5 })).toMatch(
      /integer/i,
    );
    expect(
      validateGenerateInput(
        { prompt: 'ok', output_dir: '/tmp/out', output_format: 'svg', n: 2 },
        { enableExtendedFormats: true },
      ),
    ).toMatch(/svg/i);
  });

  it('rejects invalid output_compression range or incompatible format', () => {
    expect(
      validateGenerateInput({
        prompt: 'ok',
        output_dir: '/tmp/out',
        output_format: 'jpeg',
        output_compression: -1,
      }),
    ).toMatch(/output_compression/);
    expect(
      validateGenerateInput({
        prompt: 'ok',
        output_dir: '/tmp/out',
        output_format: 'webp',
        output_compression: 101,
      }),
    ).toMatch(/output_compression/);
    expect(
      validateGenerateInput({
        prompt: 'ok',
        output_dir: '/tmp/out',
        output_format: 'jpeg',
        output_compression: 50.5,
      }),
    ).toMatch(/integer/i);
    expect(
      validateGenerateInput({
        prompt: 'ok',
        output_dir: '/tmp/out',
        output_format: 'png',
        output_compression: 80,
      }),
    ).toMatch(/jpeg|webp/i);
    expect(
      validateGenerateInput(
        { prompt: 'ok', output_dir: '/tmp/out', output_format: 'svg', output_compression: 80 },
        { enableExtendedFormats: true },
      ),
    ).toMatch(/jpeg|webp/i);
    expect(
      validateGenerateInput(
        { prompt: 'ok', output_dir: '/tmp/out', output_format: 'gif', output_compression: 80 },
        { enableExtendedFormats: true },
      ),
    ).toMatch(/jpeg|webp/i);
  });

  it('rejects transparent background with jpeg output_format', () => {
    expect(
      validateGenerateInput({
        prompt: 'ok',
        output_dir: '/tmp/out',
        background: 'transparent',
        output_format: 'jpeg',
      }),
    ).toMatch(/transparent/i);
  });

  it('gates both gif and svg behind enableExtendedFormats and validates GIF frame bounds', () => {
    expect(
      validateGenerateInput(
        { prompt: 'ok', output_dir: '/tmp/out', output_format: 'gif' },
        { enableExtendedFormats: false },
      ),
    ).toMatch(/IMAGEN_ENABLE_EXTENDED_FORMATS/i);
    expect(
      validateGenerateInput(
        { prompt: 'ok', output_dir: '/tmp/out', output_format: 'svg' },
        { enableExtendedFormats: false },
      ),
    ).toMatch(/IMAGEN_ENABLE_EXTENDED_FORMATS/i);
    expect(
      validateGenerateInput(
        { prompt: 'ok', output_dir: '/tmp/out', frame_count: 9 },
        { enableExtendedFormats: true },
      ),
    ).toMatch(/gif/i);
    expect(
      validateGenerateInput(
        { prompt: 'ok', output_dir: '/tmp/out', frame_duration_ms: 200 },
        { enableExtendedFormats: true },
      ),
    ).toMatch(/gif/i);
    expect(
      validateGenerateInput(
        { prompt: 'ok', output_dir: '/tmp/out', output_format: 'gif', frame_count: 1 },
        { enableExtendedFormats: true },
      ),
    ).toMatch(/frame_count/);
    expect(
      validateGenerateInput(
        { prompt: 'ok', output_dir: '/tmp/out', output_format: 'gif', frame_count: 17 },
        { enableExtendedFormats: true },
      ),
    ).toMatch(/frame_count/);
    expect(
      validateGenerateInput(
        { prompt: 'ok', output_dir: '/tmp/out', output_format: 'gif', frame_duration_ms: 10 },
        { enableExtendedFormats: true },
      ),
    ).toMatch(/frame_duration_ms/);
    expect(
      validateGenerateInput(
        { prompt: 'ok', output_dir: '/tmp/out', output_format: 'gif', frame_duration_ms: 2500 },
        { enableExtendedFormats: true },
      ),
    ).toMatch(/frame_duration_ms/);
  });
});

describe('validateEditInput', () => {
  it('accepts valid edit arguments with mask or markup', () => {
    expect(
      validateEditInput({
        prompt: 'Add snow',
        output_dir: '/tmp/out',
        images: ['/tmp/source.png'],
        mask: '/tmp/mask.png',
        complexity: 'low',
        quality: 'max',
      }),
    ).toBeNull();
    expect(
      validateEditInput({
        prompt: 'Recolor circled vase',
        output_dir: '/tmp/out',
        images: ['/tmp/source.png'],
        markup: '/tmp/markup.png',
      }),
    ).toBeNull();
  });

  it('rejects empty images array, more than 16 images, or blank entry', () => {
    expect(validateEditInput({ prompt: 'edit', output_dir: '/tmp/out', images: [] })).toMatch(
      /images/i,
    );
    expect(validateEditInput({ prompt: 'edit', output_dir: '/tmp/out', images: ['   '] })).toMatch(
      /images/i,
    );
    const seventeen = Array.from({ length: 17 }, (_, i) => `/tmp/img-${i}.png`);
    expect(validateEditInput({ prompt: 'edit', output_dir: '/tmp/out', images: seventeen })).toMatch(
      /16/,
    );
  });

  it('rejects mutually exclusive mask + markup, blank mask/markup, and mask with gif', () => {
    expect(
      validateEditInput({
        prompt: 'edit',
        output_dir: '/tmp/out',
        images: ['/a.png'],
        mask: '/mask.png',
        markup: '/markup.png',
      }),
    ).toMatch(/mask.*markup|markup.*mask/i);
    expect(
      validateEditInput({ prompt: 'edit', output_dir: '/tmp/out', images: ['/a.png'], mask: '  ' }),
    ).toMatch(/mask/i);
    expect(
      validateEditInput({
        prompt: 'edit',
        output_dir: '/tmp/out',
        images: ['/a.png'],
        markup: '  ',
      }),
    ).toMatch(/markup/i);
    expect(
      validateEditInput(
        {
          prompt: 'edit',
          output_dir: '/tmp/out',
          images: ['/a.png'],
          mask: '/mask.png',
          output_format: 'gif',
        },
        { enableExtendedFormats: true },
      ),
    ).toMatch(/mask.*gif|gif.*mask/i);
  });

  it('rejects svg output_format on edit_image even when extended formats are enabled', () => {
    const parsed = createEditImageInputSchema({ enableExtendedFormats: true }).safeParse({
      prompt: 'edit',
      output_dir: '/tmp/out',
      images: ['/a.png'],
      output_format: 'svg',
    });
    expect(parsed.success).toBe(false);
  });
});
