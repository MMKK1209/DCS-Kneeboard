import type { BoundingBox, TileSourceId } from './telemetry.js';
import { BUILTIN_THEATERS, type TheaterInfo } from './theaters.js';

export type MapPackTileFormat = 'mvt' | 'jpeg' | 'png' | 'webp' | 'avif' | 'unknown';
export type MapPackSchema = 'openmaptiles' | 'protomaps' | 'raster' | 'unknown';
export type MapPackLayerKind = TileSourceId;

export interface OfflineMapPack {
  id: string;
  filename: string;
  name: string;
  url: string;
  sizeBytes: number;
  tileFormat: MapPackTileFormat;
  schema: MapPackSchema;
  layerKind: MapPackLayerKind;
  theaterIds: string[];
  minZoom: number;
  maxZoom: number;
  bbox: BoundingBox | null;
  vectorLayers: string[];
  attribution?: string;
  updatedAt: number;
}

export interface EfbMapsConfig {
  offlinePackOnly: boolean;
  selectedPacks: Record<string, Partial<Record<TileSourceId, string>>>;
}

export interface TheaterPackSummary {
  theaterId: string;
  ready: boolean;
  packsByLayer: Partial<Record<TileSourceId, OfflineMapPack[]>>;
  activePackIds: Partial<Record<TileSourceId, string>>;
}

export interface MapPackCatalog {
  packs: OfflineMapPack[];
  offlinePackOnly: boolean;
  selectedPacks: Record<string, Partial<Record<TileSourceId, string>>>;
  byTheater: TheaterPackSummary[];
  mapsDirHint: string;
}

const PROTOMAPS_SIGNATURES = new Set(['earth', 'roads', 'physical_line', 'physical_point', 'places', 'transit']);
const OPENMAPTILES_SIGNATURES = new Set([
  'transportation',
  'landcover',
  'aeroway',
  'globallandcover',
  'waterway',
  'mountain_peak'
]);

const TILE_SOURCE_IDS: TileSourceId[] = ['dark', 'satellite', 'topo'];

export function isRasterTileFormat(format: MapPackTileFormat): boolean {
  return format === 'jpeg' || format === 'png' || format === 'webp' || format === 'avif';
}

export function inferMapPackSchema(tileFormat: MapPackTileFormat, vectorLayers: string[]): MapPackSchema {
  if (isRasterTileFormat(tileFormat)) return 'raster';
  if (tileFormat !== 'mvt') return 'unknown';

  const normalized = new Set(vectorLayers.map((layer) => layer.trim().toLowerCase()).filter(Boolean));
  let protomapsScore = 0;
  let omtScore = 0;

  for (const layer of normalized) {
    if (PROTOMAPS_SIGNATURES.has(layer)) protomapsScore += 1;
    if (OPENMAPTILES_SIGNATURES.has(layer)) omtScore += 1;
  }

  if (protomapsScore > omtScore) return 'protomaps';
  if (omtScore > 0) return 'openmaptiles';
  if (normalized.has('water')) return 'openmaptiles';
  return 'unknown';
}

export function inferMapPackLayerKind(
  filename: string,
  tileFormat: MapPackTileFormat,
  metadataName?: string,
  declaredLayerKind?: string
): TileSourceId {
  if (declaredLayerKind === 'dark' || declaredLayerKind === 'satellite' || declaredLayerKind === 'topo') {
    return declaredLayerKind;
  }
  const combined = `${filename} ${metadataName ?? ''}`.toLowerCase();
  if (tileFormat === 'mvt') {
    return 'dark';
  }
  if (/(?:topo|terrain|relief|contour|elevation)/.test(combined)) {
    return 'topo';
  }
  if (/(?:sat|satellite|imagery|ortho|aerial|esri|arcgis)/.test(combined)) {
    return 'satellite';
  }
  if (/(?:dark|night|vector|basemap)/.test(combined)) {
    return 'dark';
  }
  return isRasterTileFormat(tileFormat) ? 'satellite' : 'dark';
}

export function bboxIntersects(a: BoundingBox, b: BoundingBox): boolean {
  return a.west <= b.east && a.east >= b.west && a.south <= b.north && a.north >= b.south;
}

export function isValidBoundingBox(bbox: BoundingBox | null | undefined): bbox is BoundingBox {
  if (!bbox) return false;
  const { west, south, east, north } = bbox;
  return (
    Number.isFinite(west) &&
    Number.isFinite(south) &&
    Number.isFinite(east) &&
    Number.isFinite(north) &&
    west >= -180 &&
    east <= 180 &&
    south >= -90 &&
    north <= 90 &&
    west < east &&
    south < north
  );
}

export function matchPackTheaters(
  bbox: BoundingBox | null,
  filename: string,
  theaters: TheaterInfo[] = BUILTIN_THEATERS
): string[] {
  const matched: string[] = [];

  if (isValidBoundingBox(bbox)) {
    const lonSpan = bbox.east - bbox.west;
    const latSpan = bbox.north - bbox.south;
    const isBroad = lonSpan >= 120 || latSpan >= 60;
    for (const theater of theaters) {
      if (bboxIntersects(bbox, theater.bbox)) {
        matched.push(theater.id);
      }
    }
    if (isBroad && !matched.includes('global')) {
      matched.push('global');
    }
    if (matched.length > 0) return matched;
  }

  const lower = filename.toLowerCase();
  for (const theater of theaters) {
    if (
      lower.includes(theater.id.toLowerCase()) ||
      lower.includes(theater.name.toLowerCase()) ||
      filename.includes(theater.nameZh)
    ) {
      matched.push(theater.id);
    }
  }
  if (/(?:planet|world|global)/.test(lower) && !matched.includes('global')) {
    matched.push('global');
  }
  return matched.length > 0 ? matched : ['global'];
}

export function humanizePackFilename(filename: string): string {
  const stem = filename.replace(/\.pmtiles$/i, '').replace(/[_-]+/g, ' ').trim();
  return stem || filename;
}

export function resolveActivePackForLayer(
  packs: OfflineMapPack[],
  theaterId: string,
  layer: TileSourceId,
  selectedPacks?: Record<string, Partial<Record<TileSourceId, string>>>
): OfflineMapPack | null {
  if (packs.length === 0) return null;

  const preferredId = selectedPacks?.[theaterId]?.[layer];
  if (preferredId) {
    const explicit = packs.find((p) => p.id === preferredId || p.filename === preferredId);
    if (explicit) return explicit;
  }

  const theaterExact = packs.find((p) => p.layerKind === layer && p.theaterIds.includes(theaterId));
  if (theaterExact) return theaterExact;

  const globalFallback = packs.find((p) => p.layerKind === layer && p.theaterIds.includes('global'));
  if (globalFallback) return globalFallback;

  return null;
}

export function buildTheaterPackSummaries(
  packs: OfflineMapPack[],
  theaters: TheaterInfo[] = BUILTIN_THEATERS,
  selectedPacks?: Record<string, Partial<Record<TileSourceId, string>>>
): TheaterPackSummary[] {
  return theaters.map((theater) => {
    const packsByLayer: Partial<Record<TileSourceId, OfflineMapPack[]>> = {};
    const activePackIds: Partial<Record<TileSourceId, string>> = {};
    let ready = false;

    for (const layer of TILE_SOURCE_IDS) {
      const matching = packs.filter(
        (p) => p.layerKind === layer && (p.theaterIds.includes(theater.id) || p.theaterIds.includes('global'))
      );
      if (matching.length > 0) {
        packsByLayer[layer] = matching;
      }
      const active = resolveActivePackForLayer(packs, theater.id, layer, selectedPacks);
      if (active) {
        activePackIds[layer] = active.id;
        ready = true;
      }
    }

    return {
      theaterId: theater.id,
      ready,
      packsByLayer,
      activePackIds
    };
  });
}

export function fallbackPacksFromPmtilesList(
  files: Array<{ name: string; sizeBytes: number; url: string }>,
  theaters: TheaterInfo[] = BUILTIN_THEATERS
): OfflineMapPack[] {
  return files.map((file) => {
    const lower = file.name.toLowerCase();
    const looksRaster = /(?:sat|satellite|imagery|ortho|topo|terrain|jpeg|jpg|png|webp)/.test(lower);
    const tileFormat: MapPackTileFormat = looksRaster ? 'jpeg' : 'mvt';
    const layerKind = inferMapPackLayerKind(file.name, tileFormat);
    const schema: MapPackSchema = looksRaster
      ? 'raster'
      : /(?:protomaps|pm_)/.test(lower)
        ? 'protomaps'
        : 'openmaptiles';
    return {
      id: file.name,
      filename: file.name,
      name: humanizePackFilename(file.name),
      url: file.url,
      sizeBytes: file.sizeBytes,
      tileFormat,
      schema,
      layerKind,
      theaterIds: matchPackTheaters(null, file.name, theaters),
      minZoom: 0,
      maxZoom: looksRaster ? 14 : 14,
      bbox: null,
      vectorLayers: [],
      updatedAt: 0
    };
  });
}
