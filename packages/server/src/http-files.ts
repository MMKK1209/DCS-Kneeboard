import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function number(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function point<T>(value: T): value is T & { lat: number; lon: number } {
  return object(value) && number(value.lat) && Math.abs(value.lat) <= 90
    && number(value.lon) && Math.abs(value.lon) <= 180;
}

export function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new HttpError(400, 'INVALID_PATH');
  }
}

export function safeName(value: string): boolean {
  return !!value && value !== '.' && value !== '..'
    && !/[\\/:<>"|?*\x00-\x1f]/.test(value) && !/[. ]$/.test(value)
    && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(value);
}

export function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

export async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > 64 * 1024) {
      request.resume();
      throw new HttpError(413, 'BODY_TOO_LARGE');
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'INVALID_JSON');
  }
}

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT'
    || (error as NodeJS.ErrnoException).code === 'ENOTDIR';
}

export async function entries(directory: string) {
  try {
    return await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (missing(error)) return [];
    throw error;
  }
}

export async function localFile(root: string, file: string) {
  try {
    const [base, actual] = await Promise.all([realpath(root), realpath(file)]);
    const relative = path.relative(base, actual);
    if (!relative || path.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${path.sep}`)) {
      throw new HttpError(403, 'INVALID_PATH');
    }
    const info = await stat(actual);
    return info.isFile() ? { path: actual, size: info.size, mtimeMs: info.mtimeMs } : null;
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.bmp': 'image/bmp', '.avif': 'image/avif', '.pdf': 'application/pdf',
  '.pbf': 'application/vnd.mapbox-vector-tile', '.pmtiles': 'application/octet-stream',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ico': 'image/x-icon'
};

export function mime(file: string): string {
  return MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
}

export async function sendFile(request: IncomingMessage, response: ServerResponse,
  file: { path: string; size: number }, contentType = mime(file.path)): Promise<void> {
  const headers: Record<string, string | number> = {
    'Content-Type': contentType, 'Accept-Ranges': 'bytes', 'Content-Length': file.size
  };
  let start = 0;
  let end = file.size - 1;
  if (request.headers.range !== undefined) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(request.headers.range);
    if (match && (match[1] || match[2])) {
      start = match[1] ? Number(match[1]) : Math.max(0, file.size - Number(match[2]));
      end = match[1] && match[2] ? Math.min(end, Number(match[2])) : end;
    } else {
      start = file.size;
    }
    if (!Number.isSafeInteger(start) || start > end) {
      response.writeHead(416, { 'Content-Range': `bytes */${file.size}`, 'Accept-Ranges': 'bytes' }).end();
      return;
    }
    headers['Content-Range'] = `bytes ${start}-${end}/${file.size}`;
    headers['Content-Length'] = end - start + 1;
  }
  response.writeHead(request.headers.range === undefined ? 200 : 206, headers);
  if (request.method === 'HEAD' || file.size === 0) {
    response.end();
    return;
  }
  await pipeline(createReadStream(file.path, { start, end }), response);
}

export async function atomicWrite(file: string, contents: string | Uint8Array): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, contents, { flag: 'wx' });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}
