import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, open, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { latLonToTile } from '@dcs-efb/shared';
import type { BoundingBox, MapPackRole, MapPackTileFormat, TheaterInfo, TileCoord, TileSourceId } from '@dcs-efb/shared';
import { entries, localFile } from './http-files.js';
import {
  PMTILES_HEADER_SIZE, PMTILES_MAGIC, PMTILES_ROOT_LIMIT, PMTILES_TILE_FORMATS, PMTILES_VERSION
} from './pmtiles-format.js';

const VECTOR_LAYERS = [
  'globallandcover', 'landcover', 'park', 'landuse', 'water', 'waterway', 'aeroway',
  'building', 'transportation', 'boundary'
];
const MAX_TILE_BYTES = 10 * 1024 * 1024;
const FORMAT_BY_EXTENSION = {
  pbf: 'mvt', jpg: 'jpeg', jpeg: 'jpeg', png: 'png', webp: 'webp', avif: 'avif'
} as const;
type TileFile = TileCoord & { tileId: number; format: MapPackTileFormat; file: string; size: number };
type DirectoryEntry = { tileId: number; offset: number; length: number; runLength: number };
type PackOptions = {
  dataDir: string;
  output: string;
  source: TileSourceId;
  minZoom: number;
  maxZoom: number;
  theater?: TheaterInfo;
  bbox?: BoundingBox;
  role?: MapPackRole;
  tiles?: readonly TileCoord[];
  expectedTileCount?: number;
};

function hilbertTileId({ z, x, y }: TileCoord): number {
  let id = (4 ** z - 1) / 3;
  for (let bit = 2 ** z / 2; bit >= 1; bit /= 2) {
    const rx = (x & bit) === 0 ? 0 : 1;
    const ry = (y & bit) === 0 ? 0 : 1;
    id += bit * bit * ((3 * rx) ^ ry);
    if (ry === 0) {
      if (rx === 1) {
        x = bit - 1 - x;
        y = bit - 1 - y;
      }
      [x, y] = [y, x];
    }
  }
  return id;
}

async function cachedTiles(options: PackOptions): Promise<TileFile[]> {
  const { dataDir, source, minZoom, maxZoom, theater, tiles: exact } = options;
  const bbox = options.bbox ?? (exact ? undefined : theater?.bbox);
  const wanted = new Map<number, Map<number, Set<number>>>();
  for (const { z, x, y } of exact ?? []) {
    const columns = wanted.get(z) ?? new Map<number, Set<number>>();
    const rows = columns.get(x) ?? new Set<number>();
    rows.add(y);
    columns.set(x, rows);
    wanted.set(z, columns);
  }
  const directory = path.join(dataDir, 'tile-cache', source);
  const found: TileFile[] = [];
  for (let z = minZoom; z <= maxZoom; z++) {
    const columns = wanted.get(z);
    if (exact && !columns) continue;
    const last = 2 ** z - 1;
    const nw = bbox ? latLonToTile(bbox.north, bbox.west, z) : { x: 0, y: 0 };
    const se = bbox ? latLonToTile(bbox.south, bbox.east, z) : { x: last, y: last };
    const zoomDir = path.join(directory, String(z));
    for (const column of await entries(zoomDir)) {
      const x = Number(column.name);
      if (!column.isDirectory() || !Number.isInteger(x) || String(x) !== column.name
        || x < nw.x || x > se.x) continue;
      const rows = columns?.get(x);
      if (exact && !rows) continue;
      const columnDir = path.join(zoomDir, column.name);
      const tiles = new Map<number, TileFile>();
      for (const entry of (await entries(columnDir)).sort((a, b) => a.name.localeCompare(b.name))) {
        const match = /^(\d+)\.(pbf|jpe?g|png|webp|avif)$/i.exec(entry.name);
        if (!entry.isFile() || !match) continue;
        const y = Number(match[1]);
        if (String(y) !== match[1] || y < nw.y || y > se.y || (rows && !rows.has(y))) continue;
        const format = FORMAT_BY_EXTENSION[match[2].toLowerCase() as keyof typeof FORMAT_BY_EXTENSION];
        if ((source === 'dark') !== (format === 'mvt')) continue;
        const preferred = source === 'topo' ? 'png' : 'jpeg';
        const previous = tiles.get(y);
        if (previous && (format !== preferred || previous.format === preferred)) continue;
        const file = await localFile(directory, path.join(columnDir, entry.name));
        if (!file?.size) continue;
        tiles.set(y, { z, x, y, tileId: hilbertTileId({ z, x, y }), format, file: file.path, size: file.size });
      }
      for (const tile of tiles.values()) found.push(tile);
    }
  }
  return found.sort((a, b) => a.tileId - b.tileId);
}

function encodeDirectory(records: DirectoryEntry[]): Buffer {
  const bytes: number[] = [];
  function varint(value: number) {
    while (value >= 128) {
      bytes.push(value % 128 + 128);
      value = Math.floor(value / 128);
    }
    bytes.push(value);
  }
  varint(records.length);
  let previousId = 0;
  for (const record of records) {
    varint(record.tileId - previousId);
    previousId = record.tileId;
  }
  for (const record of records) varint(record.runLength);
  for (const record of records) varint(record.length);
  for (const [index, record] of records.entries()) {
    const prior = records[index - 1];
    varint(prior && record.offset === prior.offset + prior.length ? 0 : record.offset + 1);
  }
  return gzipSync(Buffer.from(bytes));
}

function buildDirectories(records: DirectoryEntry[]) {
  const rootLimit = PMTILES_ROOT_LIMIT - PMTILES_HEADER_SIZE;
  const singleRoot = encodeDirectory(records);
  if (singleRoot.length <= rootLimit) return { root: singleRoot, leaves: [], leafBytes: 0 };

  // A root entry points to the first TileID in each compressed leaf.
  for (let leafSize = 2048; ; leafSize *= 2) {
    const leaves: Buffer[] = [];
    const pointers: DirectoryEntry[] = [];
    let leafBytes = 0;
    for (let i = 0; i < records.length; i += leafSize) {
      const leaf = encodeDirectory(records.slice(i, i + leafSize));
      leaves.push(leaf);
      pointers.push({ tileId: records[i].tileId, offset: leafBytes, length: leaf.length, runLength: 0 });
      leafBytes += leaf.length;
    }
    const root = encodeDirectory(pointers);
    if (root.length <= rootLimit) return { root, leaves, leafBytes };
  }
}

function expandBounds(bbox: BoundingBox, { z, x, y }: TileCoord) {
  const n = 2 ** z;
  const latitude = (row: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * row / n))) * 180 / Math.PI;
  bbox.west = Math.min(bbox.west, 360 * x / n - 180);
  bbox.east = Math.max(bbox.east, 360 * (x + 1) / n - 180);
  bbox.south = Math.min(bbox.south, latitude(y + 1));
  bbox.north = Math.max(bbox.north, latitude(y));
}

function buildHeader(rootSize: number, metadataSize: number, leafBytes: number, tileBytes: number,
  count: number, format: MapPackTileFormat, minZoom: number, maxZoom: number, bounds: BoundingBox) {
  const bytes = Buffer.alloc(PMTILES_HEADER_SIZE);
  bytes.write(PMTILES_MAGIC);
  bytes[7] = PMTILES_VERSION;
  const metadataOffset = PMTILES_HEADER_SIZE + rootSize;
  const leafOffset = metadataOffset + metadataSize;
  const fields = [
    PMTILES_HEADER_SIZE, rootSize, metadataOffset, metadataSize, leafOffset, leafBytes,
    leafOffset + leafBytes, tileBytes, count, count, count
  ];
  for (const [index, value] of fields.entries()) bytes.writeBigUInt64LE(BigInt(value), 8 + index * 8);
  bytes[96] = 1; // Clustered in TileID order.
  bytes[97] = 2; // Gzip directories and metadata.
  bytes[98] = 1; // Uncompressed tile payloads.
  bytes[99] = PMTILES_TILE_FORMATS.indexOf(format);
  bytes[100] = minZoom;
  bytes[101] = maxZoom;
  bytes[118] = minZoom;
  bytes.writeInt32LE(Math.round(bounds.west * 1e7), 102);
  bytes.writeInt32LE(Math.round(bounds.south * 1e7), 106);
  bytes.writeInt32LE(Math.round(bounds.east * 1e7), 110);
  bytes.writeInt32LE(Math.round(bounds.north * 1e7), 114);
  bytes.writeInt32LE(Math.round((bounds.west + bounds.east) * 5e6), 119);
  bytes.writeInt32LE(Math.round((bounds.south + bounds.north) * 5e6), 123);
  return bytes;
}

export async function writeMapPack(options: PackOptions): Promise<{ tileCount: number; size: number }> {
  const tiles = await cachedTiles(options);
  if (!tiles.length) throw new Error('No cached tiles matched the requested source, area and zooms.');
  const format = tiles[0].format;
  if (tiles.some(tile => tile.format !== format)) {
    throw new Error('The selected cache contains mixed raster formats. A PMTiles pack needs one format.');
  }
  const outputDir = path.dirname(options.output);
  await mkdir(outputDir, { recursive: true });
  const workDir = await mkdtemp(path.join(outputDir, '.efb-pmtiles-'));
  try {
    const spoolPath = path.join(workDir, 'tiles');
    const spool = await open(spoolPath, 'wx');
    const records: DirectoryEntry[] = [];
    const extent = { west: 180, south: 90, east: -180, north: -90 };
    let tileBytes = 0;
    let minZoom = options.maxZoom;
    let maxZoom = options.minZoom;
    try {
      for (const tile of tiles) {
        if (tile.size > MAX_TILE_BYTES) throw new Error('Cached tile exceeds the tile size limit: ' + tile.file);
        let bytes = await readFile(tile.file);
        if (format === 'mvt' && bytes[0] === 0x1f && bytes[1] === 0x8b) {
          bytes = gunzipSync(bytes, { maxOutputLength: MAX_TILE_BYTES });
        }
        if (!bytes.length) continue;
        records.push({ tileId: tile.tileId, offset: tileBytes, length: bytes.length, runLength: 1 });
        await spool.writeFile(bytes);
        tileBytes += bytes.length;
        expandBounds(extent, tile);
        minZoom = Math.min(minZoom, tile.z);
        maxZoom = Math.max(maxZoom, tile.z);
      }
    } finally {
      await spool.close();
    }
    if (!records.length) throw new Error('No nonempty tile payloads were found.');
    if (records.length < (options.expectedTileCount ?? 0)) {
      throw new Error('The cache changed before the map pack could be written.');
    }
    const bounds = options.bbox ?? (options.tiles ? extent : options.theater?.bbox ?? extent);
    const metadata = gzipSync(JSON.stringify({
      name: (options.theater?.name ?? (options.bbox ? 'Target area' : 'Cached tiles')) + ' ' + options.source,
      efbLayerKind: options.source,
      efbPackRole: options.role ?? 'base',
      bounds: [bounds.west, bounds.south, bounds.east, bounds.north],
      ...(format === 'mvt' ? { vector_layers: VECTOR_LAYERS.map(id => ({ id, fields: {} })) } : {})
    }));
    const { root, leaves, leafBytes } = buildDirectories(records);
    const header = buildHeader(root.length, metadata.length, leafBytes, tileBytes,
      records.length, format, minZoom, maxZoom, bounds);
    const temporary = path.join(workDir, 'archive.pmtiles');
    const archive = await open(temporary, 'wx');
    try {
      for (const section of [header, root, metadata, ...leaves]) await archive.writeFile(section);
      for await (const chunk of createReadStream(spoolPath)) await archive.writeFile(chunk);
      await archive.sync();
    } finally {
      await archive.close();
    }
    await rename(temporary, options.output);
    return { tileCount: records.length, size: header.length + root.length + metadata.length + leafBytes + tileBytes };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
