import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ProxyAgent } from 'undici';
import { BUILTIN_THEATERS, enumerateTiles, estimateTileCount } from '@dcs-efb/shared';
import type { CacheCoverageReport, EfbConfig, PrefetchProgress, PrefetchRequest, TileCoord, TileSourceId } from '@dcs-efb/shared';
import { atomicWrite, entries, HttpError, localFile, mime, number, object, safeName, sendFile } from './http-files.js';
import type { StateHub } from './state-hub.js';

const extensions = ['.jpg', '.jpeg', '.png', '.webp', '.avif', '.pbf'];
const sources: TileSourceId[] = ['satellite', 'topo', 'dark'];
const defaultExtension: Record<TileSourceId, string> = { satellite: '.jpg', topo: '.png', dark: '.pbf' };
const maxTileBytes = 10 * 1024 * 1024;
const imageExtensions: Record<string, string> = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/avif': '.avif'
};
type Tile = TileCoord & { source: TileSourceId };
type Download = { file: { path: string; size: number }; contentType: string };
type Job = { controller: AbortController; progress: PrefetchProgress };
type TileFetch = typeof fetch;
type RequestPacer = (signal: AbortSignal) => Promise<void>;
type NetworkBlock = 'OFFLINE_LOCK_ACTIVE' | 'OFFLINE_PACK_ONLY';

class UpstreamTileError extends HttpError {
  constructor(readonly upstreamStatus: number) {
    super(502, 'UPSTREAM_TILE_UNAVAILABLE');
  }
}

function packFormatMatches(tile: Tile, extension: string): boolean {
  return (tile.source === 'dark') === (extension === '.pbf');
}

function isSource(value: unknown): value is TileSourceId {
  return sources.some(source => source === value);
}

function zoom(value: unknown): value is number {
  return number(value) && Number.isInteger(value) && value >= 0 && value <= 22;
}

function coordinate(value: string, max: number): number {
  if (!/^\d+$/.test(value) || Number(value) >= max) throw new HttpError(400, 'INVALID_TILE');
  return Number(value);
}

function prefetchRequest(value: unknown): PrefetchRequest {
  if (!object(value) || !isSource(value.source) || !zoom(value.minZoom) || !zoom(value.maxZoom)
    || value.minZoom > value.maxZoom || !object(value.bbox)
    || (value.presetName !== undefined && (typeof value.presetName !== 'string' || value.presetName.length > 200))) {
    throw new HttpError(400, 'INVALID_PREFETCH');
  }
  const { west, south, east, north } = value.bbox;
  if (!number(west) || !number(east) || !number(south) || !number(north)
    || west < -180 || east > 180 || west > east || south < -90 || north > 90 || south > north) {
    throw new HttpError(400, 'INVALID_PREFETCH');
  }
  return { source: value.source, minZoom: value.minZoom, maxZoom: value.maxZoom,
    bbox: { west, south, east, north }, presetName: value.presetName };
}

export class TileProxy {
  private readonly cacheDir: string;
  private readonly mapsDir: string;
  private readonly requests = new Map<string, Promise<Download>>();
  private readonly outbound = new Set<AbortController>();
  private readonly agents = new Map<string, ProxyAgent>();
  private readonly unsubscribe: () => void;
  private job: Job | undefined;

  constructor(dataDir: string, private readonly hub: StateHub,
    private readonly config: () => EfbConfig['tiles'], private readonly fetchTile: TileFetch = fetch,
    private readonly offlinePackOnly: () => boolean = () => false) {
    this.cacheDir = path.join(dataDir, 'tile-cache');
    this.mapsDir = path.join(dataDir, 'maps');
    this.unsubscribe = hub.subscribe(message => {
      if (message.type === 'offline_lock' && message.payload.locked) {
        this.stopNetwork('OFFLINE_LOCK_ACTIVE');
      }
    });
  }

  private baseName({ source, z, x, y }: Tile): string {
    return path.join(this.cacheDir, source, String(z), String(x), String(y));
  }

  private async cached(tile: Tile, forPack = false): Promise<Download | null> {
    for (const extension of new Set([defaultExtension[tile.source], ...extensions])) {
      if (forPack && !packFormatMatches(tile, extension)) continue;
      const file = await localFile(this.cacheDir, this.baseName(tile) + extension);
      if (file && (!forPack || file.size > 0)) return { file, contentType: mime('tile' + extension) };
    }
    return null;
  }

  async getPackTile(source: TileSourceId, coordinates: TileCoord, pace: RequestPacer) {
    const tile = { source, ...coordinates };
    const cached = await this.cached(tile, true);
    if (cached) return { ...cached, fromCache: true };
    const downloaded = await this.fetchAndStore(tile, this.baseName(tile), undefined, pace);
    return { ...downloaded, fromCache: false };
  }

  private download(tile: Tile, signal?: AbortSignal): Promise<Download> {
    this.assertNetworkAllowed();
    signal?.throwIfAborted();
    const key = this.baseName(tile);
    const pending = this.requests.get(key);
    if (pending) return pending;
    const request = this.fetchAndStore(tile, key, signal).finally(() => {
      if (this.requests.get(key) === request) this.requests.delete(key);
    });
    this.requests.set(key, request);
    return request;
  }

  private networkBlock(): NetworkBlock | null {
    if (this.offlinePackOnly()) return 'OFFLINE_PACK_ONLY';
    return this.hub.offlineLock.locked ? 'OFFLINE_LOCK_ACTIVE' : null;
  }

  assertNetworkAllowed(): void {
    const reason = this.networkBlock();
    if (reason) throw new HttpError(409, reason);
  }

  stopNetwork(reason: NetworkBlock): void {
    const error = new HttpError(409, reason);
    for (const controller of this.outbound) controller.abort(error);
    this.requests.clear();
    this.cancel();
  }

  private async fetchAndStore(tile: Tile, key: string, jobSignal?: AbortSignal, pace?: RequestPacer): Promise<Download> {
    const controller = new AbortController();
    this.outbound.add(controller);
    const job = AbortSignal.any([controller.signal, ...(jobSignal ? [jobSignal] : [])]);
    let signal = pace ? job : AbortSignal.any([job, AbortSignal.timeout(15000)]);
    try {
      const config = this.config();
      let url = new URL(config.sources[tile.source].replaceAll('{z}', String(tile.z))
        .replaceAll('{x}', String(tile.x)).replaceAll('{y}', String(tile.y)));
      let dispatcher: ProxyAgent | undefined;
      if (config.httpProxy) {
        dispatcher = this.agents.get(config.httpProxy);
        if (!dispatcher) {
          const proxy = new URL(config.httpProxy);
          const token = proxy.username || proxy.password
            ? 'Basic ' + Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString('base64')
            : undefined;
          proxy.username = proxy.password = '';
          dispatcher = new ProxyAgent({ uri: proxy.toString(), token });
          this.agents.set(config.httpProxy, dispatcher);
        }
      }
      const options = { dispatcher, redirect: 'manual' as const,
        headers: { 'User-Agent': 'DCS-Kneeboard-EFB/0.1.0 (local flight bag and user-requested offline tile cache)' } };
      for (let redirects = 0; redirects <= 4; redirects++) {
        if (pace) {
          await pace(job);
          signal = AbortSignal.any([job, AbortSignal.timeout(15000)]);
        }
        this.assertNetworkAllowed();
        signal.throwIfAborted();
        const upstream = await this.fetchTile(url, { ...options, signal });
        const location = upstream.headers.get('location');
        if ([301, 302, 303, 307, 308].includes(upstream.status) && location) {
          await upstream.body?.cancel();
          url = new URL(location, url);
          if (!['http:', 'https:'].includes(url.protocol)) break;
          continue;
        }
        const upstreamType = upstream.headers.get('content-type')?.split(';')[0].toLowerCase() ?? '';
        const extension = imageExtensions[upstreamType]
          ?? (tile.source === 'dark' && /(?:protobuf|vector-tile|octet-stream)/.test(upstreamType) ? '.pbf' : null);
        if (!upstream.ok || !extension || !upstream.body || (pace && !packFormatMatches(tile, extension))) {
          await upstream.body?.cancel();
          if (!upstream.ok) throw new UpstreamTileError(upstream.status);
          throw new HttpError(502, 'UPSTREAM_TILE_UNAVAILABLE');
        }
        const chunks: Uint8Array[] = [];
        let size = 0;
        const reader = upstream.body.getReader();
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > maxTileBytes) throw new HttpError(502, 'UPSTREAM_TILE_TOO_LARGE');
            chunks.push(value);
          }
        } finally {
          await reader.cancel().catch(() => undefined);
          reader.releaseLock();
        }
        this.assertNetworkAllowed();
        signal.throwIfAborted();
        if (pace && size === 0) throw new HttpError(502, 'UPSTREAM_TILE_UNAVAILABLE');
        const file = key + extension;
        await atomicWrite(file, Buffer.concat(chunks));
        signal.throwIfAborted();
        return { file: { path: file, size }, contentType: mime(file) };
      }
      throw new HttpError(502, 'UPSTREAM_TILE_REDIRECT');
    } catch (error) {
      signal.throwIfAborted();
      throw error;
    } finally {
      this.outbound.delete(controller);
    }
  }

  async serveTile(request: IncomingMessage, response: ServerResponse, params: string[]): Promise<void> {
    const [source, rawZoom, rawX, rawY] = params;
    const z = coordinate(rawZoom, 23);
    if (!isSource(source)) throw new HttpError(400, 'INVALID_TILE');
    const tile = { source, z, x: coordinate(rawX, 2 ** z), y: coordinate(rawY, 2 ** z) };
    const blockedAtStart = this.networkBlock();
    const cached = await this.cached(tile);
    if (cached) {
      response.setHeader('X-EFB-Cache', 'HIT');
      return sendFile(request, response, cached.file, cached.contentType);
    }
    try {
      if (blockedAtStart) throw new HttpError(409, blockedAtStart);
      const result = await this.download(tile);
      response.setHeader('X-EFB-Cache', 'FETCHED');
      await sendFile(request, response, result.file, result.contentType);
    } catch (error) {
      if (response.headersSent) throw error;
      if (this.networkBlock() || (error instanceof HttpError
        && (error.message === 'OFFLINE_LOCK_ACTIVE' || error.message === 'OFFLINE_PACK_ONLY'))) {
        response.writeHead(204, { 'X-EFB-Cache': 'OFFLINE-MISS', 'Cache-Control': 'no-store' }).end();
        return;
      }
      throw error instanceof HttpError ? error : new HttpError(502, 'UPSTREAM_TILE_UNAVAILABLE');
    }
  }

  start(value: unknown) {
    this.assertNetworkAllowed();
    if (this.job) throw new HttpError(409, 'PREFETCH_ALREADY_RUNNING');
    const request = prefetchRequest(value);
    const totalTiles = estimateTileCount(request.bbox, request.minZoom, request.maxZoom);
    if (totalTiles > 50_000) throw new HttpError(413, 'TOO_MANY_TILES');
    const tiles = enumerateTiles(request.bbox, request.minZoom, request.maxZoom);
    const progress: PrefetchProgress = { jobId: randomUUID(), source: request.source,
      presetName: request.presetName, status: 'running', totalTiles, completedTiles: 0,
      skippedCachedTiles: 0, failedTiles: 0, bytesDownloaded: 0 };
    const job = { controller: new AbortController(), progress };
    this.job = job;
    this.hub.setPrefetch(progress);
    void this.run(job, tiles);
    return { jobId: progress.jobId, totalTiles };
  }

  private async run(job: Job, tiles: Omit<Tile, 'source'>[]): Promise<void> {
    const { progress, controller: { signal } } = job;
    let cursor = 0;
    let nextRequestAt = Date.now();
    let lastReport = 0;
    const worker = async () => {
      while (!signal.aborted && cursor < tiles.length) {
        const tile = { ...tiles[cursor++], source: progress.source };
        try {
          if (await this.cached(tile)) {
            progress.skippedCachedTiles++;
          } else {
            const now = Date.now();
            const scheduled = Math.max(now, nextRequestAt);
            nextRequestAt = scheduled + 200;
            if (scheduled > now) await delay(scheduled - now, undefined, { signal });
            signal.throwIfAborted();
            if (scheduled > now && await this.cached(tile)) {
              progress.skippedCachedTiles++;
            } else {
              const downloaded = await this.download(tile, signal);
              progress.completedTiles++;
              progress.bytesDownloaded += downloaded.file.size;
            }
          }
        } catch {
          if (signal.aborted) break;
          progress.failedTiles++;
        }
        if (!signal.aborted && Date.now() - lastReport >= 200) {
          lastReport = Date.now();
          this.hub.setPrefetch(progress);
        }
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    if (this.job !== job) return;
    this.job = undefined;
    progress.status = signal.aborted ? 'cancelled' : progress.failedTiles > 0 ? 'error' : 'completed';
    if (progress.status === 'error') progress.errorMessage = 'UPSTREAM_TILES_FAILED';
    this.hub.setPrefetch(progress);
  }

  cancel(): void {
    const job = this.job;
    if (!job) return;
    this.job = undefined;
    job.controller.abort();
    job.progress.status = 'cancelled';
    this.hub.setPrefetch(job.progress);
  }

  async pmtiles() {
    const files = await entries(this.mapsDir);
    const result: CacheCoverageReport['pmtilesFiles'] = [];
    for (const entry of files) {
      if (!entry.isFile() || !safeName(entry.name) || !/\.pmtiles$/i.test(entry.name)) continue;
      const file = await localFile(this.mapsDir, path.join(this.mapsDir, entry.name));
      if (file) result.push({ name: entry.name, sizeBytes: file.size, url: '/api/pmtiles/' + encodeURIComponent(entry.name) });
    }
    return result;
  }

  async servePmtiles(request: IncomingMessage, response: ServerResponse, name: string) {
    if (!safeName(name) || !/\.pmtiles$/i.test(name)) throw new HttpError(400, 'INVALID_PATH');
    const file = await localFile(this.mapsDir, path.join(this.mapsDir, name));
    if (!file) throw new HttpError(404, 'FILE_NOT_FOUND');
    await sendFile(request, response, file, 'application/octet-stream');
  }

  async coverage(): Promise<CacheCoverageReport> {
    const cached = new Map<TileSourceId, Set<string>>();
    const bySource = await Promise.all(sources.map(async source => {
      const keys = new Set<string>();
      cached.set(source, keys);
      let sizeBytes = 0;
      const directory = path.join(this.cacheDir, source);
      for (const z of await entries(directory)) {
        if (!z.isDirectory() || !/^\d+$/.test(z.name) || !zoom(Number(z.name))) continue;
        for (const x of await entries(path.join(directory, z.name))) {
          if (!x.isDirectory() || !/^\d+$/.test(x.name) || Number(x.name) >= 2 ** Number(z.name)) continue;
          const folder = path.join(directory, z.name, x.name);
          for (const entry of await entries(folder)) {
            const extension = path.extname(entry.name).toLowerCase();
            const y = entry.name.slice(0, -extension.length);
            if (!entry.isFile() || !extensions.includes(extension) || !/^\d+$/.test(y)
              || Number(y) >= 2 ** Number(z.name)) continue;
            const file = await localFile(this.cacheDir, path.join(folder, entry.name));
            if (!file) continue;
            keys.add(`${Number(z.name)}/${Number(x.name)}/${Number(y)}`);
            sizeBytes += file.size;
          }
        }
      }
      return { source, tileCount: keys.size, sizeBytes };
    }));
    const theaterReadiness = BUILTIN_THEATERS.flatMap(theater => {
      const base = enumerateTiles(theater.bbox, 6, 10);
      return sources.map(source => {
        const keys = cached.get(source);
        const cachedTiles = base.filter(({ z, x, y }) => keys?.has(`${z}/${x}/${y}`)).length;
        return { theaterId: theater.id, source, ready: cachedTiles === base.length,
          cachedTiles, expectedBaseTiles: base.length };
      });
    });
    return { totalTiles: bySource.reduce((sum, row) => sum + row.tileCount, 0),
      totalBytes: bySource.reduce((sum, row) => sum + row.sizeBytes, 0),
      bySource, theaterReadiness, pmtilesFiles: await this.pmtiles() };
  }

  async close(): Promise<void> {
    this.unsubscribe();
    this.cancel();
    for (const controller of this.outbound) controller.abort();
    await Promise.all([...this.agents.values()].map(agent => agent.destroy()));
  }
}
