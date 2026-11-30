import { randomUUID } from 'node:crypto';
import { lstat, open, rename, unlink, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import {
  buildTheaterPackSummaries, humanizePackFilename, inferMapPackLayerKind, inferMapPackRole, inferMapPackSchema,
  isValidBoundingBox, matchPackTheaters
} from '@dcs-efb/shared';
import type { EfbMapsConfig, MapPackCatalog, OfflineMapPack } from '@dcs-efb/shared';
import { entries, HttpError, localFile, object, safeName } from './http-files.js';
import { PMTILES_HEADER_SIZE, PMTILES_MAGIC, PMTILES_TILE_FORMATS, PMTILES_VERSION } from './pmtiles-format.js';
import { loadTheaters } from './theaters.js';

const MAX_METADATA_BYTES = 16 * 1024 * 1024;
type PackMetadata = Omit<OfflineMapPack, 'theaterIds'>;
type CachedPack = { size: number; mtimeMs: number; metadata: PackMetadata | null };
type LocalFile = NonNullable<Awaited<ReturnType<typeof localFile>>>;

function packName(filename: string): boolean {
  return safeName(filename) && /\.pmtiles$/i.test(filename);
}

async function readSection(file: FileHandle, offset: number, length: number): Promise<Buffer> {
  const result = Buffer.alloc(length);
  for (let filled = 0; filled < length;) {
    const { bytesRead } = await file.read(result, filled, length - filled, offset + filled);
    if (!bytesRead) throw new Error('Truncated PMTiles section');
    filled += bytesRead;
  }
  return result;
}

async function readPack(filename: string, file: LocalFile): Promise<PackMetadata> {
  const handle = await open(file.path, 'r');
  try {
    const header = await readSection(handle, 0, PMTILES_HEADER_SIZE);
    if (header.toString('ascii', 0, 7) !== PMTILES_MAGIC || header[7] !== PMTILES_VERSION) {
      throw new Error('Expected a PMTiles v3 header');
    }
    const offset = header.readBigUInt64LE(24);
    const length = header.readBigUInt64LE(32);
    if (offset < BigInt(PMTILES_HEADER_SIZE) || length === 0n || length > BigInt(MAX_METADATA_BYTES)
      || offset + length > BigInt(file.size)) {
      throw new Error('Invalid PMTiles metadata range');
    }
    const minZoom = header[100];
    const maxZoom = header[101];
    if (minZoom > maxZoom) throw new Error('Invalid PMTiles zoom range');
    const bbox = {
      west: header.readInt32LE(102) / 1e7, south: header.readInt32LE(106) / 1e7,
      east: header.readInt32LE(110) / 1e7, north: header.readInt32LE(114) / 1e7
    };
    let bytes = await readSection(handle, Number(offset), Number(length));
    if (header[97] === 2) bytes = gunzipSync(bytes, { maxOutputLength: MAX_METADATA_BYTES });
    else if (header[97] !== 1) throw new Error('Unsupported PMTiles metadata compression');
    const metadata: unknown = JSON.parse(bytes.toString('utf8'));
    if (!object(metadata)) throw new Error('Expected a PMTiles metadata object');
    const metadataName = typeof metadata.name === 'string' ? metadata.name.trim() : undefined;
    const vectorLayers = Array.isArray(metadata.vector_layers)
      ? [...new Set(metadata.vector_layers.flatMap(layer =>
        object(layer) && typeof layer.id === 'string' && layer.id.trim() ? [layer.id.trim()] : []))]
      : [];
    const tileFormat = PMTILES_TILE_FORMATS[header[99]] ?? 'unknown';

    return {
      id: filename, filename, name: metadataName || humanizePackFilename(filename),
      url: '/api/pmtiles/' + encodeURIComponent(filename), sizeBytes: file.size,
      tileFormat, schema: inferMapPackSchema(tileFormat, vectorLayers),
      layerKind: inferMapPackLayerKind(filename, tileFormat, metadataName,
        typeof metadata.efbLayerKind === 'string' ? metadata.efbLayerKind : undefined),
      role: inferMapPackRole(filename, minZoom, typeof metadata.efbPackRole === 'string' ? metadata.efbPackRole : undefined),
      minZoom, maxZoom, bbox: isValidBoundingBox(bbox) ? bbox : null, vectorLayers,
      attribution: typeof metadata.attribution === 'string' ? metadata.attribution : undefined,
      updatedAt: file.mtimeMs
    };
  } finally {
    await handle.close();
  }
}

export class MapPackService {
  private readonly directory: string;
  private cache = new Map<string, CachedPack>();

  constructor(private readonly dataDir: string, private readonly config: () => EfbMapsConfig) {
    this.directory = path.join(dataDir, 'maps');
  }

  private async scan(): Promise<PackMetadata[]> {
    const cache = this.cache;
    const result: PackMetadata[] = [];
    const names = new Set<string>();
    const files = (await entries(this.directory)).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of files) {
      if (!entry.isFile() || !packName(entry.name)) continue;
      const filename = entry.name;
      names.add(filename);
      try {
        const file = await localFile(this.directory, path.join(this.directory, filename));
        if (!file) continue;
        let cached = cache.get(filename);
        if (!cached || cached.size !== file.size || cached.mtimeMs !== file.mtimeMs) {
          let metadata: PackMetadata | null = null;
          try {
            metadata = await readPack(filename, file);
          } catch (error) {
            console.warn('Ignoring PMTiles pack', filename, error instanceof Error ? error.message : String(error));
          }
          cached = { size: file.size, mtimeMs: file.mtimeMs, metadata };
          cache.set(filename, cached);
        }
        if (cached.metadata) result.push(cached.metadata);
      } catch (error) {
        console.warn('Unable to access PMTiles pack', filename, error instanceof Error ? error.message : String(error));
      }
    }
    for (const filename of cache.keys()) {
      if (!names.has(filename)) cache.delete(filename);
    }
    return result;
  }

  async catalog(): Promise<MapPackCatalog> {
    const [files, theaters] = await Promise.all([this.scan(), loadTheaters(this.dataDir)]);
    const packs = files.map(file => ({
      ...file, theaterIds: matchPackTheaters(file.bbox, file.filename, theaters)
    }));
    const { offlinePackOnly, selectedPacks, selectedOverlays } = this.config();
    return {
      packs, offlinePackOnly, selectedPacks, selectedOverlays,
      byTheater: buildTheaterPackSummaries(packs, theaters, selectedPacks, selectedOverlays),
      mapsDirHint: 'data/maps'
    };
  }

  rescan(): Promise<MapPackCatalog> {
    this.cache = new Map();
    return this.catalog();
  }

  async deletePack(filename: string, clearSelections?: (filename: string) => Promise<unknown>): Promise<void> {
    if (!packName(filename)) throw new HttpError(400, 'INVALID_PATH');
    const candidate = path.join(this.directory, filename);
    const file = await localFile(this.directory, candidate);
    if (!file) throw new HttpError(404, 'FILE_NOT_FOUND');
    const staged = path.join(this.directory, '.delete-pack-' + randomUUID());
    try {
      if (!(await lstat(candidate)).isFile()) throw new HttpError(403, 'INVALID_PATH');
      await rename(candidate, staged);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new HttpError(404, 'FILE_NOT_FOUND');
      throw error;
    }
    try {
      await clearSelections?.(path.basename(file.path));
      await unlink(staged);
    } catch (error) {
      await rename(staged, candidate);
      throw error;
    }
    this.cache.delete(path.basename(file.path));
  }
}
