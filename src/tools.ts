import { type ImageGenerationResult, OpenAIImagesClient } from './client.js';
import { loadInputImage, resolveOutputDir, saveImagesToDir } from './media.js';
import {
  type EditImageInput,
  type GenerateImageInput,
  type ImageToolOutput,
  type SchemaFeatureOptions,
  validateEditInput,
  validateGenerateInput,
} from './schemas.js';

type TextContentBlock = {
  type: 'text';
  text: string;
};

export type ToolSuccessResult = {
  content: [TextContentBlock];
  structuredContent: ImageToolOutput;
};

export type ToolErrorResult = {
  isError: true;
  content: [TextContentBlock];
};

export type ImageToolResult = ToolSuccessResult | ToolErrorResult;

function errorResult(message: string): ToolErrorResult {
  return {
    isError: true,
    content: [{ type: 'text', text: message }],
  };
}

function formatError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

async function saveAndReturnPaths(
  result: ImageGenerationResult,
  resolvedOutputDir: string,
): Promise<ToolSuccessResult> {
  const savedFiles = await saveImagesToDir(
    resolvedOutputDir,
    result.images.map((img) => ({ bytes: img.bytes, ext: img.ext })),
  );

  return {
    content: [{ type: 'text', text: JSON.stringify(savedFiles) }],
    structuredContent: savedFiles,
  };
}

export async function handleGenerateImage(
  client: OpenAIImagesClient,
  input: GenerateImageInput,
  options: SchemaFeatureOptions = {},
  signal?: AbortSignal,
): Promise<ImageToolResult> {
  const validationError = validateGenerateInput(input, options);
  if (validationError) {
    return errorResult(validationError);
  }

  try {
    const resolvedOutputDir = await resolveOutputDir(input.output_dir);

    const result = await client.generate(
      {
        prompt: input.prompt,
        n: input.n,
        size: input.size,
        quality: input.quality,
        complexity: input.complexity,
        background: input.background,
        output_format: input.output_format,
        output_compression: input.output_compression,
        moderation: input.moderation,
        frame_count: input.frame_count,
        frame_duration_ms: input.frame_duration_ms,
      },
      signal,
    );

    return await saveAndReturnPaths(result, resolvedOutputDir);
  } catch (error) {
    return errorResult(formatError(error));
  }
}

export async function handleEditImage(
  client: OpenAIImagesClient,
  input: EditImageInput,
  options: SchemaFeatureOptions = {},
  signal?: AbortSignal,
): Promise<ImageToolResult> {
  const validationError = validateEditInput(input, options);
  if (validationError) {
    return errorResult(validationError);
  }

  try {
    const resolvedOutputDir = await resolveOutputDir(input.output_dir);

    const loadOpts = signal ? { signal } : {};
    const loadedImages = await Promise.all(
      input.images.map((src) => loadInputImage(src, loadOpts)),
    );
    const loadedMask =
      input.mask !== undefined ? await loadInputImage(input.mask, loadOpts) : undefined;
    const loadedMarkup =
      input.markup !== undefined ? await loadInputImage(input.markup, loadOpts) : undefined;

    const result = await client.edit(
      {
        prompt: input.prompt,
        images: loadedImages,
        mask: loadedMask,
        markup: loadedMarkup,
        n: input.n,
        size: input.size,
        quality: input.quality,
        complexity: input.complexity,
        background: input.background,
        output_format: input.output_format,
        output_compression: input.output_compression,
        moderation: input.moderation,
        frame_count: input.frame_count,
        frame_duration_ms: input.frame_duration_ms,
      },
      signal,
    );

    return await saveAndReturnPaths(result, resolvedOutputDir);
  } catch (error) {
    return errorResult(formatError(error));
  }
}
