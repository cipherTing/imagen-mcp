import { randomBytes } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';

export const MAX_IMAGE_BYTES = 50 * 1024 * 1024; // 50 MB

const IMAGE_FILE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);

export interface DetectedImageFormat {
  readonly ext: string;
  readonly mimeType: string;
}

export interface InputImageFile {
  readonly filename: string;
  readonly mimeType: string;
  readonly bytes: Buffer;
}

export interface SaveImageItem {
  readonly bytes: Buffer;
  readonly ext: string;
}

export interface SaveOptions {
  readonly now?: Date;
  readonly randomHex?: string;
}

export interface LoadImageOptions {
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
  readonly maxBytes?: number;
}

function formatFromHint(hint: string | undefined): DetectedImageFormat {
  const normalized = hint?.split(';')[0]?.trim().toLowerCase() ?? '';
  switch (normalized) {
    case 'jpg':
    case 'jpeg':
    case 'image/jpeg':
    case 'image/jpg':
      return { ext: 'jpg', mimeType: 'image/jpeg' };
    case 'webp':
    case 'image/webp':
      return { ext: 'webp', mimeType: 'image/webp' };
    case 'gif':
    case 'image/gif':
      return { ext: 'gif', mimeType: 'image/gif' };
    case 'svg':
    case 'image/svg+xml':
      return { ext: 'svg', mimeType: 'image/svg+xml' };
    case 'png':
    case 'image/png':
    default:
      return { ext: 'png', mimeType: 'image/png' };
  }
}

export function detectImageFormat(bytes: Buffer, fallbackHint?: string): DetectedImageFormat {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { ext: 'png', mimeType: 'image/png' };
  }

  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: 'jpg', mimeType: 'image/jpeg' };
  }

  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mimeType: 'image/webp' };
  }

  if (bytes.length >= 6) {
    const gifHeader = bytes.subarray(0, 6).toString('ascii');
    if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') {
      return { ext: 'gif', mimeType: 'image/gif' };
    }
  }

  const headText = bytes.subarray(0, 512).toString('utf8').trimStart();
  if (
    headText.startsWith('<svg') ||
    (headText.startsWith('<?xml') && headText.toLowerCase().includes('<svg'))
  ) {
    return { ext: 'svg', mimeType: 'image/svg+xml' };
  }

  return formatFromHint(fallbackHint);
}

export function expandHomePath(rawPath: string): string {
  if (rawPath === '~') {
    return homedir();
  }
  if (rawPath.startsWith('~/') || rawPath.startsWith('~\\')) {
    return join(homedir(), rawPath.slice(2));
  }
  return rawPath;
}

export async function resolveOutputDir(rawDir: string): Promise<string> {
  const trimmed = rawDir.trim();
  if (!trimmed) {
    throw new Error('output_dir must be a non-empty directory path.');
  }

  const resolved = resolve(expandHomePath(trimmed));

  try {
    const info = await stat(resolved);
    if (!info.isDirectory()) {
      throw new Error(
        `Invalid output_dir "${rawDir}": path points to an existing file. Provide a directory path instead (e.g. "${dirname(resolved)}").`,
      );
    }
    return resolved;
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      const ext = extname(resolved).toLowerCase();
      if (IMAGE_FILE_EXTENSIONS.has(ext)) {
        throw new Error(
          `Invalid output_dir "${rawDir}": looks like an image file path. Provide a directory path without a filename (e.g. "${dirname(resolved)}").`,
        );
      }
      return resolved;
    }
    throw error;
  }
}

function formatUtcTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `-${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  );
}

export async function saveImagesToDir(
  dir: string,
  images: readonly SaveImageItem[],
  options: SaveOptions = {},
): Promise<string[]> {
  await mkdir(dir, { recursive: true });

  const stamp = formatUtcTimestamp(options.now ?? new Date());
  const baseHex = options.randomHex ?? randomBytes(3).toString('hex');
  const savedPaths: string[] = [];

  for (const [index, image] of images.entries()) {
    const suffix = images.length > 1 ? `-${index + 1}` : '';
    let writtenPath: string | undefined;

    for (let attempt = 0; attempt < 5; attempt++) {
      const token = attempt === 0 ? baseHex : randomBytes(3).toString('hex');
      const fileName = `imagen-${stamp}-${token}${suffix}.${image.ext}`;
      const targetPath = join(dir, fileName);
      try {
        await writeFile(targetPath, image.bytes, { flag: 'wx' });
        writtenPath = targetPath;
        break;
      } catch (error) {
        if (isNodeError(error) && error.code === 'EEXIST' && !options.randomHex) {
          continue;
        }
        throw error;
      }
    }

    if (!writtenPath) {
      throw new Error(`Failed to allocate a unique filename in directory "${dir}".`);
    }
    savedPaths.push(writtenPath);
  }

  return savedPaths;
}

export async function downloadImageBytes(
  url: string,
  options: LoadImageOptions = {},
): Promise<{ bytes: Buffer; contentType: string | undefined }> {
  const parsed = new URL(url);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported image URL protocol "${parsed.protocol}". Expected http:// or https://.`);
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const maxBytes = options.maxBytes ?? MAX_IMAGE_BYTES;
  const init: RequestInit = options.signal ? { signal: options.signal } : {};
  const response = await fetchImpl(url, init);
  if (!response.ok) {
    throw new Error(`Failed to download image from "${url}" (HTTP ${response.status}).`);
  }

  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      throw new Error(`Remote image at "${url}" exceeds max allowed size of ${maxBytes} bytes.`);
    }
  }

  const arrayBuffer = await response.arrayBuffer();
  if (arrayBuffer.byteLength > maxBytes) {
    throw new Error(`Remote image at "${url}" exceeds max allowed size of ${maxBytes} bytes.`);
  }

  return {
    bytes: Buffer.from(arrayBuffer),
    contentType: response.headers.get('content-type') ?? undefined,
  };
}

export async function loadInputImage(
  source: string,
  options: LoadImageOptions = {},
): Promise<InputImageFile> {
  const trimmed = source.trim();
  const maxBytes = options.maxBytes ?? MAX_IMAGE_BYTES;

  if (/^https?:\/\//i.test(trimmed)) {
    const { bytes, contentType } = await downloadImageBytes(trimmed, options);
    const detected = detectImageFormat(bytes, contentType);
    const urlPathName = new URL(trimmed).pathname;
    const rawName = basename(urlPathName);
    const filename = rawName && rawName.includes('.') ? rawName : `image.${detected.ext}`;
    return {
      filename,
      mimeType: detected.mimeType,
      bytes,
    };
  }

  const resolvedPath = resolve(expandHomePath(trimmed));
  let fileInfo;
  try {
    fileInfo = await stat(resolvedPath);
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      throw new Error(`Input image file not found: "${source}"`);
    }
    throw error;
  }

  if (!fileInfo.isFile()) {
    throw new Error(`Input image path is not a regular file: "${source}"`);
  }

  if (fileInfo.size > maxBytes) {
    throw new Error(`Input image "${source}" exceeds max allowed size of ${maxBytes} bytes.`);
  }

  const bytes = await readFile(resolvedPath);
  const extHint = extname(resolvedPath).slice(1);
  const detected = detectImageFormat(bytes, extHint);
  const filename = basename(resolvedPath) || `image.${detected.ext}`;

  return {
    filename,
    mimeType: detected.mimeType,
    bytes,
  };
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}
