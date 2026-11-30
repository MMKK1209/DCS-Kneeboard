import { enumerateTiles } from './coords.js';
import type { BoundingBox, TileSourceId } from './telemetry.js';
import { BUILTIN_THEATERS, type AirfieldInfo, type TheaterInfo } from './theaters.js';

export interface TileCoord {
  z: number;
  x: number;
  y: number;
}

export type MapPackTileFormat = 'mvt' | 'jpeg' | 'png' | 'webp' | 'avif' | 'unknown';
export type MapPackSchema = 'openmaptiles' | 'protomaps' | 'raster' | 'unknown';
export type MapPackLayerKind = TileSourceId;
export type MapPackRole = 'base' | 'overlay';

export interface OfflineMapPack {
  id: string;
  filename: string;
  name: string;
  url: string;
  sizeBytes: number;
  tileFormat: MapPackTileFormat;
  schema: MapPackSchema;
  layerKind: MapPackLayerKind;
  role?: MapPackRole;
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
  selectedOverlays?: Record<string, Partial<Record<TileSourceId, string[]>>>;
}

export interface TheaterPackSummary {
  theaterId: string;
  ready: boolean;
  packsByLayer: Partial<Record<TileSourceId, OfflineMapPack[]>>;
  activePackIds: Partial<Record<TileSourceId, string>>;
  overlaysByLayer?: Partial<Record<TileSourceId, OfflineMapPack[]>>;
  activeOverlayIds?: Partial<Record<TileSourceId, string[]>>;
}

export interface MapPackCatalog {
  packs: OfflineMapPack[];
  offlinePackOnly: boolean;
  selectedPacks: Record<string, Partial<Record<TileSourceId, string>>>;
  selectedOverlays?: Record<string, Partial<Record<TileSourceId, string[]>>>;
  byTheater: TheaterPackSummary[];
  mapsDirHint: string;
}

export interface AirfieldHdRing {
  minZoom: number;
  maxZoom: number;
  radiusKm: number;
}

/**
 * Default Scheme B high-resolution detail rings around every calibrated airfield:
 * - Z12–Z13: 10 km approach/pattern ring (~14–28 m/px)
 * - Z14: 5.5 km airfield + perimeter ring (~7–8 m/px)
 * - Z15: 2.8 km runway/taxiway/HAS ring (~3.5–4 m/px)
 */
export const DEFAULT_AIRFIELD_HD_RINGS: AirfieldHdRing[] = [
  { minZoom: 12, maxZoom: 13, radiusKm: 10 },
  { minZoom: 14, maxZoom: 14, radiusKm: 5.5 },
  { minZoom: 15, maxZoom: 15, radiusKm: 2.8 }
];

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

export function inferMapPackRole(
  filename: string,
  minZoom: number,
  declaredRole?: string
): MapPackRole {
  if (declaredRole === 'base' || declaredRole === 'overlay') {
    return declaredRole;
  }
  if (minZoom >= 12) {
    return 'overlay';
  }
  if (/(?:^|[-_.\s])(?:overlay|airfields?-?hd|hd|hires|hi-res|detail|target)(?:$|[-_.\s.])/i.test(filename)) {
    return 'overlay';
  }
  return 'base';
}

export function getPackRole(pack: Pick<OfflineMapPack, 'role' | 'filename' | 'minZoom'>): MapPackRole {
  return pack.role ?? inferMapPackRole(pack.filename, pack.minZoom);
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

  const basePacks = packs.filter((p) => getPackRole(p) === 'base');
  const preferredId = selectedPacks?.[theaterId]?.[layer];
  if (preferredId) {
    const explicit = basePacks.find((p) => p.id === preferredId || p.filename === preferredId);
    if (explicit) return explicit;
  }

  const theaterExact = basePacks.find((p) => p.layerKind === layer && p.theaterIds.includes(theaterId));
  if (theaterExact) return theaterExact;

  const globalFallback = basePacks.find((p) => p.layerKind === layer && p.theaterIds.includes('global'));
  if (globalFallback) return globalFallback;

  return null;
}

export function resolveActiveOverlaysForLayer(
  packs: OfflineMapPack[],
  theaterId: string,
  layer: TileSourceId,
  selectedOverlays?: Record<string, Partial<Record<TileSourceId, string[]>>>
): OfflineMapPack[] {
  const candidates = packs.filter(
    (p) =>
      getPackRole(p) === 'overlay' &&
      p.layerKind === layer &&
      (p.theaterIds.includes(theaterId) || p.theaterIds.includes('global'))
  );
  if (candidates.length === 0) return [];

  const explicitList = selectedOverlays?.[theaterId]?.[layer];
  if (Array.isArray(explicitList)) {
    const selectedSet = new Set(explicitList);
    return candidates
      .filter((p) => selectedSet.has(p.id) || selectedSet.has(p.filename))
      .sort((a, b) => a.maxZoom - b.maxZoom || a.filename.localeCompare(b.filename));
  }

  // Default: auto-activate all installed HD overlay packs covering this theater & layer
  return [...candidates].sort((a, b) => a.maxZoom - b.maxZoom || a.filename.localeCompare(b.filename));
}

export function buildTheaterPackSummaries(
  packs: OfflineMapPack[],
  theaters: TheaterInfo[] = BUILTIN_THEATERS,
  selectedPacks?: Record<string, Partial<Record<TileSourceId, string>>>,
  selectedOverlays?: Record<string, Partial<Record<TileSourceId, string[]>>>
): TheaterPackSummary[] {
  return theaters.map((theater) => {
    const packsByLayer: Partial<Record<TileSourceId, OfflineMapPack[]>> = {};
    const activePackIds: Partial<Record<TileSourceId, string>> = {};
    const overlaysByLayer: Partial<Record<TileSourceId, OfflineMapPack[]>> = {};
    const activeOverlayIds: Partial<Record<TileSourceId, string[]>> = {};
    let ready = false;

    for (const layer of TILE_SOURCE_IDS) {
      const matchingBase = packs.filter(
        (p) =>
          getPackRole(p) === 'base' &&
          p.layerKind === layer &&
          (p.theaterIds.includes(theater.id) || p.theaterIds.includes('global'))
      );
      if (matchingBase.length > 0) {
        packsByLayer[layer] = matchingBase;
      }
      const active = resolveActivePackForLayer(packs, theater.id, layer, selectedPacks);
      if (active) {
        activePackIds[layer] = active.id;
        ready = true;
      }

      const matchingOverlays = packs.filter(
        (p) =>
          getPackRole(p) === 'overlay' &&
          p.layerKind === layer &&
          (p.theaterIds.includes(theater.id) || p.theaterIds.includes('global'))
      );
      if (matchingOverlays.length > 0) {
        overlaysByLayer[layer] = matchingOverlays;
      }
      const activeOverlays = resolveActiveOverlaysForLayer(packs, theater.id, layer, selectedOverlays);
      if (activeOverlays.length > 0) {
        activeOverlayIds[layer] = activeOverlays.map((p) => p.id);
        ready = true;
      }
    }

    return {
      theaterId: theater.id,
      ready,
      packsByLayer,
      activePackIds,
      overlaysByLayer,
      activeOverlayIds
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
    const role = inferMapPackRole(file.name, 0);
    return {
      id: file.name,
      filename: file.name,
      name: humanizePackFilename(file.name),
      url: file.url,
      sizeBytes: file.sizeBytes,
      tileFormat,
      schema,
      layerKind,
      role,
      theaterIds: matchPackTheaters(null, file.name, theaters),
      minZoom: role === 'overlay' ? 12 : 0,
      maxZoom: role === 'overlay' ? 15 : 14,
      bbox: null,
      vectorLayers: [],
      updatedAt: 0
    };
  });
}

export function airfieldRadiusToBbox(lat: number, lon: number, radiusKm: number): BoundingBox {
  const safeLat = Math.max(-85, Math.min(85, lat));
  const dLat = radiusKm / 111.32;
  const cosLat = Math.max(0.1, Math.cos((safeLat * Math.PI) / 180));
  const dLon = radiusKm / (111.32 * cosLat);
  return {
    west: Math.max(-180, lon - dLon),
    south: Math.max(-85.0511, safeLat - dLat),
    east: Math.min(180, lon + dLon),
    north: Math.min(85.0511, safeLat + dLat)
  };
}

export function enumerateAirfieldHdTiles(
  airfields: Pick<AirfieldInfo, 'lat' | 'lon'>[],
  rings: AirfieldHdRing[] = DEFAULT_AIRFIELD_HD_RINGS,
  extraAreas: Array<{ bbox: BoundingBox; minZoom: number; maxZoom: number }> = []
): TileCoord[] {
  const seen = new Set<string>();
  const tiles: TileCoord[] = [];

  const pushBbox = (bbox: BoundingBox, minZoom: number, maxZoom: number) => {
    for (const tile of enumerateTiles(bbox, minZoom, maxZoom)) {
      const key = `${tile.z}/${tile.x}/${tile.y}`;
      if (!seen.has(key)) {
        seen.add(key);
        tiles.push(tile);
      }
    }
  };

  for (const af of airfields) {
    for (const ring of rings) {
      pushBbox(airfieldRadiusToBbox(af.lat, af.lon, ring.radiusKm), ring.minZoom, ring.maxZoom);
    }
  }
  for (const area of extraAreas) {
    pushBbox(area.bbox, area.minZoom, area.maxZoom);
  }

  tiles.sort((a, b) => a.z - b.z || a.x - b.x || a.y - b.y);
  return tiles;
}

export function estimateAirfieldHdTileCount(
  airfields: Pick<AirfieldInfo, 'lat' | 'lon'>[],
  rings: AirfieldHdRing[] = DEFAULT_AIRFIELD_HD_RINGS
): number {
  return enumerateAirfieldHdTiles(airfields, rings).length;
}
