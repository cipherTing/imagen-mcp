import OpenAI, { toFile } from 'openai';
import type {
  ImageEditParamsNonStreaming,
  ImageGenerateParamsNonStreaming,
  ImagesResponse,
} from 'openai/resources/images';
import { type ImagenConfig, requireApiKey } from './config.js';
import {
  type InputImageFile,
  detectImageFormat,
  downloadImageBytes,
} from './media.js';
import type {
  EditOutputFormat,
  GenerateOutputFormat,
  ImageBackground,
  ImageComplexity,
  ImageModeration,
  ImageQuality,
} from './schemas.js';

export interface GeneratedImageItem {
  readonly bytes: Buffer;
  readonly mimeType: string;
  readonly ext: string;
  readonly revisedPrompt?: string;
}

export interface ImageGenerationResult {
  readonly model: string;
  readonly images: readonly GeneratedImageItem[];
  readonly revisedPrompts: readonly string[];
}

export interface GenerateRequestParams {
  readonly prompt: string;
  readonly n?: number | undefined;
  readonly size?: string | undefined;
  readonly quality?: ImageQuality | undefined;
  readonly complexity?: ImageComplexity | undefined;
  readonly background?: ImageBackground | undefined;
  readonly output_format?: GenerateOutputFormat | undefined;
  readonly output_compression?: number | undefined;
  readonly moderation?: ImageModeration | undefined;
  readonly frame_count?: number | undefined;
  readonly frame_duration_ms?: number | undefined;
}

export interface EditRequestParams extends Omit<GenerateRequestParams, 'output_format'> {
  readonly images: readonly InputImageFile[];
  readonly mask?: InputImageFile | undefined;
  readonly markup?: InputImageFile | undefined;
  readonly output_format?: EditOutputFormat | undefined;
}

function redactSecret(text: string, secret: string): string {
  if (!secret) {
    return text;
  }
  return text.split(secret).join('[REDACTED]');
}

function formatSdkError(error: unknown, apiKey: string): Error {
  if (error instanceof OpenAI.APIError) {
    const code = error.code ?? error.type ?? '';
    const codeSuffix = code ? `, ${code}` : '';
    const statusText = error.status !== undefined ? `HTTP ${error.status}` : 'API error';
    const raw = `OpenAI Images API request failed (${statusText}${codeSuffix}): ${error.message}`;
    return new Error(redactSecret(raw, apiKey));
  }

  const message = error instanceof Error ? error.message : String(error);
  return new Error(redactSecret(message, apiKey));
}

function createDeadlineSignal(timeoutMs: number, callerSignal?: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return callerSignal ? AbortSignal.any([timeoutSignal, callerSignal]) : timeoutSignal;
}

export class OpenAIImagesClient {
  constructor(
    private readonly config: ImagenConfig,
    private readonly fetchImpl: typeof fetch = globalThis.fetch,
  ) {}

  private createSdk(apiKey: string): OpenAI {
    return new OpenAI({
      apiKey,
      baseURL: this.config.baseUrl,
      timeout: this.config.timeoutMs,
      maxRetries: 0,
      fetch: this.fetchImpl,
    });
  }

  async generate(
    params: GenerateRequestParams,
    callerSignal?: AbortSignal,
  ): Promise<ImageGenerationResult> {
    const apiKey = requireApiKey(this.config);
    const model = this.config.model;
    const sdk = this.createSdk(apiKey);
    const deadlineSignal = createDeadlineSignal(this.config.timeoutMs, callerSignal);

    const body: ImageGenerateParamsNonStreaming = {
      model,
      prompt: params.prompt,
      ...(params.n !== undefined ? { n: params.n } : {}),
      ...(params.size !== undefined ? { size: params.size } : {}),
      ...(params.quality !== undefined ? { quality: params.quality } : {}),
      ...(params.complexity !== undefined ? { complexity: params.complexity } : {}),
      ...(params.background !== undefined ? { background: params.background } : {}),
      ...(params.output_format !== undefined ? { output_format: params.output_format } : {}),
      ...(params.output_compression !== undefined
        ? { output_compression: params.output_compression }
        : {}),
      ...(params.moderation !== undefined ? { moderation: params.moderation } : {}),
      ...(params.frame_count !== undefined ? { frame_count: params.frame_count } : {}),
      ...(params.frame_duration_ms !== undefined
        ? { frame_duration_ms: params.frame_duration_ms }
        : {}),
    };

    let response: ImagesResponse;
    try {
      response = await sdk.images.generate(body, { signal: deadlineSignal });
    } catch (error) {
      throw formatSdkError(error, apiKey);
    }

    return this.decodeImagesResponse(response, model, params.output_format, deadlineSignal);
  }

  async edit(
    params: EditRequestParams,
    callerSignal?: AbortSignal,
  ): Promise<ImageGenerationResult> {
    const apiKey = requireApiKey(this.config);
    const model = this.config.model;
    const sdk = this.createSdk(apiKey);
    const deadlineSignal = createDeadlineSignal(this.config.timeoutMs, callerSignal);

    const uploadedImages = await Promise.all(
      params.images.map((img) => toFile(img.bytes, img.filename, { type: img.mimeType })),
    );
    const imageParam =
      uploadedImages.length === 1 ? uploadedImages[0]! : uploadedImages;

    const uploadedMask = params.mask
      ? await toFile(params.mask.bytes, params.mask.filename, { type: params.mask.mimeType })
      : undefined;
    const uploadedMarkup = params.markup
      ? await toFile(params.markup.bytes, params.markup.filename, { type: params.markup.mimeType })
      : undefined;

    const body: ImageEditParamsNonStreaming = {
      model,
      prompt: params.prompt,
      image: imageParam,
      ...(uploadedMask !== undefined ? { mask: uploadedMask } : {}),
      ...(uploadedMarkup !== undefined ? { markup: uploadedMarkup } : {}),
      ...(params.n !== undefined ? { n: params.n } : {}),
      ...(params.size !== undefined ? { size: params.size } : {}),
      ...(params.quality !== undefined ? { quality: params.quality } : {}),
      ...(params.complexity !== undefined ? { complexity: params.complexity } : {}),
      ...(params.background !== undefined ? { background: params.background } : {}),
      ...(params.output_format !== undefined ? { output_format: params.output_format } : {}),
      ...(params.output_compression !== undefined
        ? { output_compression: params.output_compression }
        : {}),
      ...(params.moderation !== undefined ? { moderation: params.moderation } : {}),
      ...(params.frame_count !== undefined ? { frame_count: params.frame_count } : {}),
      ...(params.frame_duration_ms !== undefined
        ? { frame_duration_ms: params.frame_duration_ms }
        : {}),
    };

    let response: ImagesResponse;
    try {
      response = await sdk.images.edit(body, { signal: deadlineSignal });
    } catch (error) {
      throw formatSdkError(error, apiKey);
    }

    return this.decodeImagesResponse(response, model, params.output_format, deadlineSignal);
  }

  private async decodeImagesResponse(
    response: ImagesResponse,
    model: string,
    requestedFormat: string | undefined,
    deadlineSignal: AbortSignal,
  ): Promise<ImageGenerationResult> {
    const entries = response.data;
    if (!Array.isArray(entries) || entries.length === 0) {
      throw new Error(`Image API returned no images for model "${model}".`);
    }

    const formatHint = response.output_format ?? requestedFormat;
    const images: GeneratedImageItem[] = [];
    const revisedPrompts: string[] = [];

    for (const [index, entry] of entries.entries()) {
      let bytes: Buffer;
      let contentTypeHint: string | undefined = formatHint;

      if (typeof entry.b64_json === 'string' && entry.b64_json.length > 0) {
        bytes = Buffer.from(entry.b64_json, 'base64');
      } else if (typeof entry.url === 'string' && entry.url.length > 0) {
        const downloaded = await downloadImageBytes(entry.url, {
          fetchImpl: this.fetchImpl,
          signal: deadlineSignal,
        });
        bytes = downloaded.bytes;
        contentTypeHint = downloaded.contentType ?? formatHint;
      } else {
        throw new Error(
          `Image API response item [${index}] contained neither "b64_json" nor "url".`,
        );
      }

      const detected = detectImageFormat(bytes, contentTypeHint);
      if (entry.revised_prompt) {
        revisedPrompts.push(entry.revised_prompt);
      }

      images.push({
        bytes,
        mimeType: detected.mimeType,
        ext: detected.ext,
        ...(entry.revised_prompt ? { revisedPrompt: entry.revised_prompt } : {}),
      });
    }

    return {
      model,
      images,
      revisedPrompts,
    };
  }
}
