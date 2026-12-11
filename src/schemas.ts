import * as z from 'zod/v4';

/**
 * JSON Schema keywords that commonly break or degrade tool declarations
 * across coding harnesses and LLM providers (Gemini, OpenAI, Cursor, OpenCode, etc.).
 */
export const FORBIDDEN_SCHEMA_KEYWORDS = [
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minLength',
  'maxLength',
  'pattern',
  'format',
  'minItems',
  'maxItems',
  'uniqueItems',
  'prefixItems',
  'anyOf',
  'oneOf',
  'allOf',
  'not',
  '$ref',
  '$defs',
  'default',
  'const',
] as const;

const FORBIDDEN_KEYWORD_SET = new Set<string>(FORBIDDEN_SCHEMA_KEYWORDS);

export interface SchemaFeatureOptions {
  readonly enableExtendedFormats?: boolean;
}

export function findForbiddenSchemaKeywords(schema: unknown, currentPath = '$'): string[] {
  const violations: string[] = [];

  if (Array.isArray(schema)) {
    schema.forEach((item, index) => {
      violations.push(...findForbiddenSchemaKeywords(item, `${currentPath}[${index}]`));
    });
    return violations;
  }

  if (schema !== null && typeof schema === 'object') {
    for (const [key, value] of Object.entries(schema)) {
      const nextPath = `${currentPath}.${key}`;
      if (FORBIDDEN_KEYWORD_SET.has(key)) {
        violations.push(nextPath);
      }
      violations.push(...findForbiddenSchemaKeywords(value, nextPath));
    }
  }

  return violations;
}

function buildCommonImageFields(enableExtendedFormats: boolean) {
  return {
    output_dir: z
      .string()
      .describe(
        'Target directory path (without a filename) where generated image file(s) will be saved with auto-generated filenames (imagen-YYYYMMDD-HHmmss-<id>[-index].<ext>).',
      ),
    n: z
      .number()
      .optional()
      .describe(
        enableExtendedFormats
          ? 'Number of images to generate. Must be an integer from 1 to 10 (default: 1). Must be 1 when output_format is "svg".'
          : 'Number of images to generate. Must be an integer from 1 to 10 (default: 1).',
      ),
    size: z
      .string()
      .optional()
      .describe(
        'Image dimensions in pixels. Standard values: "auto", "1024x1024", "1536x1024", "1024x1536". GPT-Image-2.6 also supports custom "WIDTHxHEIGHT" strings where both width and height are divisible by 16 (aspect ratio 1:3 to 3:1, max 3840x2160). Omit to use "auto".',
      ),
    quality: z
      .enum(['auto', 'low', 'medium', 'high', 'xhigh', 'max'])
      .optional()
      .describe(
        'Rendering detail quality for GPT-Image-2.6: "auto" (default), "low", "medium", "high", "xhigh", or "max". Controls visual detail such as texture and small lettering.',
      ),
    complexity: z
      .enum(['low', 'medium', 'high'])
      .optional()
      .describe(
        'Planning computation spent before rendering on GPT-Image-2.6: "low", "medium", or "high" (default: "high"). Independent of quality and carries no extra fee; use "low" for focused edits and "high" for dense text or intricate layouts.',
      ),
    background: z
      .enum(['auto', 'opaque', 'transparent'])
      .optional()
      .describe(
        enableExtendedFormats
          ? 'Background transparency mode: "auto" (default), "opaque", or "transparent". Transparent backgrounds work with "png", "webp", or "svg" (not "jpeg").'
          : 'Background transparency mode: "auto" (default), "opaque", or "transparent". Transparent backgrounds require "png" or "webp" (not "jpeg").',
      ),
    output_compression: z
      .number()
      .optional()
      .describe(
        enableExtendedFormats
          ? 'Compression level for "jpeg" or "webp" output. Must be an integer from 0 to 100 (default: 100). Do not pass for "png", "gif", or "svg".'
          : 'Compression level for "jpeg" or "webp" output. Must be an integer from 0 to 100 (default: 100). Do not pass for "png".',
      ),
    moderation: z
      .enum(['auto', 'low'])
      .optional()
      .describe('Content moderation level: "auto" (default) or "low" for less restrictive filtering.'),
  };
}

const gifOnlyFields = {
  frame_count: z
    .number()
    .optional()
    .describe(
      'Number of frames for animated GIF output. Must be an integer from 2 to 16 (default: 9). Only valid when output_format is "gif".',
    ),
  frame_duration_ms: z
    .number()
    .optional()
    .describe(
      'Duration per GIF frame in milliseconds (rounded to 10 ms). Must be an integer from 20 to 2000 (default: 200). Only valid when output_format is "gif".',
    ),
};

export function createGenerateImageInputSchema(options: SchemaFeatureOptions = {}) {
  const enableExtended = options.enableExtendedFormats ?? false;
  const promptField = z
    .string()
    .describe(
      'Detailed text description of the image to generate. Must be non-empty (recommended length: up to 32,000 characters).',
    );
  const commonFields = buildCommonImageFields(enableExtended);

  if (enableExtended) {
    return z.object({
      prompt: promptField,
      output_format: z
        .enum(['png', 'jpeg', 'webp', 'gif', 'svg'])
        .optional()
        .describe(
          'Output image format: "png" (default), "jpeg", "webp", "gif" (animated loop), or "svg" (vector, requires n=1).',
        ),
      ...commonFields,
      ...gifOnlyFields,
    });
  }

  return z.object({
    prompt: promptField,
    output_format: z
      .enum(['png', 'jpeg', 'webp'])
      .optional()
      .describe('Output image format: "png" (default), "jpeg", or "webp".'),
    ...commonFields,
  });
}

export function createEditImageInputSchema(options: SchemaFeatureOptions = {}) {
  const enableExtended = options.enableExtendedFormats ?? false;
  const commonFields = buildCommonImageFields(enableExtended);
  const baseEditFields = {
    prompt: z
      .string()
      .describe(
        'Text instruction describing how to edit, restyle, or combine the input image(s). Must be non-empty (recommended length: up to 32,000 characters).',
      ),
    images: z
      .array(z.string())
      .describe(
        'One or more source/reference images to edit or compose (1 to 16 entries). Each entry may be a local file path or an http(s):// image URL (PNG, JPEG, or WebP, max 50MB each).',
      ),
    mask: z
      .string()
      .optional()
      .describe(
        enableExtended
          ? 'Optional local file path or http(s):// URL to a PNG mask image with an alpha channel (fully transparent areas indicate regions to edit; same dimensions as the first input image). Cannot be combined with markup or output_format="gif".'
          : 'Optional local file path or http(s):// URL to a PNG mask image with an alpha channel (fully transparent areas indicate regions to edit; same dimensions as the first input image). Cannot be combined with markup.',
      ),
    markup: z
      .string()
      .optional()
      .describe(
        'Optional local file path or http(s):// URL to a transparent PNG annotation overlay (e.g. circles or arrows drawn over the first input image to guide edits; same dimensions as the first input image). Cannot be combined with mask.',
      ),
  };

  if (enableExtended) {
    return z.object({
      ...baseEditFields,
      output_format: z
        .enum(['png', 'jpeg', 'webp', 'gif'])
        .optional()
        .describe(
          'Output image format: "png" (default), "jpeg", "webp", or "gif" (animated GIF guided by reference image(s); incompatible with mask).',
        ),
      ...commonFields,
      ...gifOnlyFields,
    });
  }

  return z.object({
    ...baseEditFields,
    output_format: z
      .enum(['png', 'jpeg', 'webp'])
      .optional()
      .describe('Output image format: "png" (default), "jpeg", or "webp".'),
    ...commonFields,
  });
}

export const generateImageInputSchema = createGenerateImageInputSchema({
  enableExtendedFormats: false,
});
export const editImageInputSchema = createEditImageInputSchema({
  enableExtendedFormats: false,
});

export const imageToolOutputSchema = z
  .array(z.string())
  .describe('JSON array of absolute file paths to the saved image file(s).');

export type ImageQuality = 'auto' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export type ImageComplexity = 'low' | 'medium' | 'high';
export type ImageBackground = 'auto' | 'opaque' | 'transparent';
export type ImageModeration = 'auto' | 'low';
export type GenerateOutputFormat = 'png' | 'jpeg' | 'webp' | 'gif' | 'svg';
export type EditOutputFormat = 'png' | 'jpeg' | 'webp' | 'gif';

export interface GenerateImageInput {
  prompt: string;
  output_dir: string;
  n?: number | undefined;
  size?: string | undefined;
  quality?: ImageQuality | undefined;
  complexity?: ImageComplexity | undefined;
  background?: ImageBackground | undefined;
  output_format?: GenerateOutputFormat | undefined;
  output_compression?: number | undefined;
  moderation?: ImageModeration | undefined;
  frame_count?: number | undefined;
  frame_duration_ms?: number | undefined;
}

export interface EditImageInput extends Omit<GenerateImageInput, 'output_format'> {
  images: string[];
  mask?: string | undefined;
  markup?: string | undefined;
  output_format?: EditOutputFormat | undefined;
}

export type ImageToolOutput = z.infer<typeof imageToolOutputSchema>;

function validateCommonFields(
  input: GenerateImageInput,
  options: SchemaFeatureOptions = {},
): string | null {
  const enableExtended = options.enableExtendedFormats ?? false;

  if (!input.prompt.trim()) {
    return 'Invalid "prompt": must be a non-empty string describing the desired image.';
  }

  if (!input.output_dir.trim()) {
    return 'Invalid "output_dir": must be a non-empty directory path.';
  }

  if (input.n !== undefined) {
    if (!Number.isFinite(input.n) || !Number.isInteger(input.n) || input.n < 1 || input.n > 10) {
      return `Invalid "n" (${String(input.n)}): must be an integer between 1 and 10.`;
    }
  }

  if ((input.output_format === 'gif' || input.output_format === 'svg') && !enableExtended) {
    return `Extended output format "${input.output_format}" is disabled. Set IMAGEN_ENABLE_EXTENDED_FORMATS=true in the MCP server environment to enable GIF and SVG output.`;
  }

  if (input.frame_count !== undefined || input.frame_duration_ms !== undefined) {
    if (!enableExtended) {
      return 'GIF parameters (frame_count / frame_duration_ms) are disabled. Set IMAGEN_ENABLE_EXTENDED_FORMATS=true to enable GIF and SVG output.';
    }
    if (input.output_format !== 'gif') {
      return 'Invalid GIF parameters: "frame_count" and "frame_duration_ms" require output_format="gif".';
    }
  }

  if (input.frame_count !== undefined) {
    if (
      !Number.isFinite(input.frame_count) ||
      !Number.isInteger(input.frame_count) ||
      input.frame_count < 2 ||
      input.frame_count > 16
    ) {
      return `Invalid "frame_count" (${String(input.frame_count)}): must be an integer between 2 and 16.`;
    }
  }

  if (input.frame_duration_ms !== undefined) {
    if (
      !Number.isFinite(input.frame_duration_ms) ||
      !Number.isInteger(input.frame_duration_ms) ||
      input.frame_duration_ms < 20 ||
      input.frame_duration_ms > 2000
    ) {
      return `Invalid "frame_duration_ms" (${String(input.frame_duration_ms)}): must be an integer between 20 and 2000.`;
    }
  }

  if (input.output_format === 'svg' && input.n !== undefined && input.n !== 1) {
    return 'Invalid option combination: output_format="svg" requires n=1.';
  }

  if (input.output_compression !== undefined) {
    if (
      !Number.isFinite(input.output_compression) ||
      !Number.isInteger(input.output_compression) ||
      input.output_compression < 0 ||
      input.output_compression > 100
    ) {
      return `Invalid "output_compression" (${String(input.output_compression)}): must be an integer between 0 and 100.`;
    }

    if (
      input.output_format !== undefined &&
      input.output_format !== 'jpeg' &&
      input.output_format !== 'webp'
    ) {
      return `Invalid "output_compression" with output_format="${input.output_format}": output_compression is only supported for "jpeg" or "webp".`;
    }
  }

  if (input.background === 'transparent' && input.output_format === 'jpeg') {
    return enableExtended
      ? 'Invalid option combination: background="transparent" requires an alpha-capable output_format ("png", "webp", or "svg"), not "jpeg".'
      : 'Invalid option combination: background="transparent" requires an alpha-capable output_format ("png" or "webp"), not "jpeg".';
  }

  return null;
}

export function validateGenerateInput(
  input: GenerateImageInput,
  options: SchemaFeatureOptions = {},
): string | null {
  return validateCommonFields(input, options);
}

export function validateEditInput(
  input: EditImageInput,
  options: SchemaFeatureOptions = {},
): string | null {
  const commonError = validateCommonFields(input, options);
  if (commonError) {
    return commonError;
  }

  if (input.images.length === 0) {
    return 'Invalid "images": must contain at least 1 local file path or http(s):// image URL.';
  }

  if (input.images.length > 16) {
    return `Invalid "images": received ${input.images.length} images, maximum is 16.`;
  }

  for (const [index, entry] of input.images.entries()) {
    if (!entry.trim()) {
      return `Invalid "images[${index}]": image path or URL must be a non-empty string.`;
    }
  }

  if (input.mask !== undefined && !input.mask.trim()) {
    return 'Invalid "mask": if provided, must be a non-empty local file path or http(s):// URL.';
  }

  if (input.markup !== undefined && !input.markup.trim()) {
    return 'Invalid "markup": if provided, must be a non-empty local file path or http(s):// URL.';
  }

  if (input.mask !== undefined && input.markup !== undefined) {
    return 'Invalid option combination: "mask" and "markup" cannot be combined in the same edit_image request.';
  }

  if (input.output_format === 'gif' && input.mask !== undefined) {
    return 'Invalid option combination: "mask" is not supported with output_format="gif".';
  }

  return null;
}
