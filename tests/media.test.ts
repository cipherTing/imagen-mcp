import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  detectImageFormat,
  loadInputImage,
  resolveOutputDir,
  saveImagesToDir,
} from '../src/media.js';

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP_BYTES = Buffer.from('RIFF\x12\x00\x00\x00WEBPVP8 ', 'latin1');
const GIF_BYTES = Buffer.from('GIF89a\x01\x00\x01\x00', 'latin1');
const SVG_BYTES = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8');

describe('detectImageFormat', () => {
  it('detects PNG, JPEG, WebP, GIF, and SVG from magic bytes', () => {
    expect(detectImageFormat(PNG_BYTES)).toEqual({ ext: 'png', mimeType: 'image/png' });
    expect(detectImageFormat(JPEG_BYTES)).toEqual({ ext: 'jpg', mimeType: 'image/jpeg' });
    expect(detectImageFormat(WEBP_BYTES)).toEqual({ ext: 'webp', mimeType: 'image/webp' });
    expect(detectImageFormat(GIF_BYTES)).toEqual({ ext: 'gif', mimeType: 'image/gif' });
    expect(detectImageFormat(SVG_BYTES)).toEqual({ ext: 'svg', mimeType: 'image/svg+xml' });
  });

  it('falls back to requested/hinted format when bytes are unrecognized', () => {
    expect(detectImageFormat(Buffer.from('unknown'), 'webp')).toEqual({
      ext: 'webp',
      mimeType: 'image/webp',
    });
    expect(detectImageFormat(Buffer.from('unknown'), 'jpeg')).toEqual({
      ext: 'jpg',
      mimeType: 'image/jpeg',
    });
    expect(detectImageFormat(Buffer.from('unknown'))).toEqual({
      ext: 'png',
      mimeType: 'image/png',
    });
  });
});

describe('resolveOutputDir & saveImagesToDir', () => {
  let workDir: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'imagen-mcp-media-'));
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it('rejects an existing regular file passed as output_dir', async () => {
    const filePath = join(workDir, 'existing');
    await writeFile(filePath, 'hello');
    await expect(resolveOutputDir(filePath)).rejects.toThrow(/directory path/i);
  });

  it('rejects a non-existent path ending in an image file extension', async () => {
    const fakeFilePath = join(workDir, 'cat.png');
    await expect(resolveOutputDir(fakeFilePath)).rejects.toThrow(/directory path/i);
  });

  it('creates nested output directory and saves a single image with auto-generated filename', async () => {
    const nestedDir = join(workDir, 'nested', 'images');
    const resolved = await resolveOutputDir(nestedDir);
    const saved = await saveImagesToDir(resolved, [{ bytes: PNG_BYTES, ext: 'png' }], {
      now: new Date('2026-12-10T11:22:33Z'),
      randomHex: 'a1b2c3',
    });

    expect(saved).toHaveLength(1);
    expect(basename(saved[0]!)).toBe('imagen-20261210-112233-a1b2c3.png');
    const diskBytes = await readFile(saved[0]!);
    expect(diskBytes.equals(PNG_BYTES)).toBe(true);
    expect((await stat(nestedDir)).isDirectory()).toBe(true);
  });

  it('saves multiple images with 1-based index suffixes', async () => {
    const saved = await saveImagesToDir(
      workDir,
      [
        { bytes: PNG_BYTES, ext: 'png' },
        { bytes: JPEG_BYTES, ext: 'jpg' },
      ],
      {
        now: new Date('2026-12-10T11:22:33Z'),
        randomHex: 'deadbe',
      },
    );

    expect(saved).toHaveLength(2);
    expect(basename(saved[0]!)).toBe('imagen-20261210-112233-deadbe-1.png');
    expect(basename(saved[1]!)).toBe('imagen-20261210-112233-deadbe-2.jpg');
    expect((await readFile(saved[0]!)).equals(PNG_BYTES)).toBe(true);
    expect((await readFile(saved[1]!)).equals(JPEG_BYTES)).toBe(true);
  });
});

describe('loadInputImage', () => {
  let workDir: string;

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'imagen-mcp-input-'));
  });

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it('loads a local image file and infers mimeType and filename', async () => {
    const filePath = join(workDir, 'photo.png');
    await writeFile(filePath, PNG_BYTES);

    const loaded = await loadInputImage(filePath);
    expect(loaded.filename).toBe('photo.png');
    expect(loaded.mimeType).toBe('image/png');
    expect(loaded.bytes.equals(PNG_BYTES)).toBe(true);
  });

  it('throws a clear error when local file does not exist', async () => {
    await expect(loadInputImage(join(workDir, 'missing.png'))).rejects.toThrow(/missing\.png/);
  });

  it('downloads an http(s) image URL using injected fetch', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(JPEG_BYTES, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      });

    const loaded = await loadInputImage('https://example.com/assets/pic.jpg', {
      fetchImpl: mockFetch,
    });
    expect(loaded.mimeType).toBe('image/jpeg');
    expect(loaded.filename).toBe('pic.jpg');
    expect(loaded.bytes.equals(JPEG_BYTES)).toBe(true);
  });
});
