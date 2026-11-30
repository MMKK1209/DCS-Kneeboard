import { isRasterTileFormat, isValidBoundingBox, type OfflineMapPack } from './map-packs.js';
import type { BoundingBox, TileSourceId } from './telemetry.js';

export type MapZoomLayerMode = 'hsd' | TileSourceId;

export interface MapZoomBounds {
  minZoom: number;
  maxZoom: number;
}

export type MapZoomPackMeta = Pick<OfflineMapPack, 'minZoom' | 'maxZoom' | 'tileFormat' | 'schema'>;

export interface MapZoomBoundsOptions {
  bbox: BoundingBox;
  defaultZoom?: number;
  layerMode: MapZoomLayerMode;
  activePack?: MapZoomPackMeta | null;
  overlayPacks?: MapZoomPackMeta[];
}

export const MAP_MIN_ZOOM_FLOOR = 3;
export const MAP_THEATER_MIN_ZOOM_CAP = 10;
export const MAP_DEFAULT_MAX_ZOOM = 16;
export const MAP_ABSOLUTE_MAX_ZOOM = 18;
export const MAPLIBRE_MAX_ZOOM = 22;

const THEATER_OVERVIEW_TARGET_PX = 420;
const MAPLIBRE_WORLD_TILE_PX = 512;
const MAX_MERCATOR_LAT = 85;

function mercatorY(latDeg: number): number {
  const clamped = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, latDeg));
  const rad = (clamped * Math.PI) / 180;
  return Math.log(Math.tan(Math.PI / 4 + rad / 2)) / (2 * Math.PI);
}

function isPackRaster(pack: Pick<OfflineMapPack, 'tileFormat' | 'schema'>): boolean {
  return isRasterTileFormat(pack.tileFormat) || pack.schema === 'raster';
}

/**
 * Compute a theater-scaled minimum zoom so the user can view the entire theater
 * overview without zooming out into global void / overlapping marker clutter.
 */
export function computeTheaterMinZoom(bbox: BoundingBox, defaultZoom?: number): number {
  if (!isValidBoundingBox(bbox)) {
    const fallback =
      typeof defaultZoom === 'number' && Number.isFinite(defaultZoom)
        ? Math.max(MAP_MIN_ZOOM_FLOOR, Math.floor((defaultZoom - 2.5) * 2) / 2)
        : 5;
    return Math.min(MAP_THEATER_MIN_ZOOM_CAP, fallback);
  }

  const lonSpanFrac = Math.max(1e-6, (bbox.east - bbox.west) / 360);
  const latSpanFrac = Math.max(1e-6, Math.abs(mercatorY(bbox.north) - mercatorY(bbox.south)));
  const majorSpanFrac = Math.max(lonSpanFrac, latSpanFrac);
  const rawZoom = Math.log2(THEATER_OVERVIEW_TARGET_PX / (MAPLIBRE_WORLD_TILE_PX * majorSpanFrac));
  const stepped = Math.floor(rawZoom * 2) / 2;

  let minZoom = Math.max(MAP_MIN_ZOOM_FLOOR, Math.min(MAP_THEATER_MIN_ZOOM_CAP, stepped));
  if (typeof defaultZoom === 'number' && Number.isFinite(defaultZoom)) {
    minZoom = Math.min(minZoom, Math.max(MAP_MIN_ZOOM_FLOOR, defaultZoom));
  }
  return minZoom;
}

/**
 * Compute safe MapLibre [minZoom, maxZoom] limits for the active theater, layer,
 * and installed offline PMTiles packs:
 * - Zoom-out floor respects both theater overview scale and the active base pack's
 *   minimum renderable zoom (preventing blank basemaps below PMTiles minZoom).
 * - Zoom-in cap avoids excessive pixelation while still permitting precision
 *   airfield/target coordinate picking and higher-zoom HD overlays.
 */
export function computeMapZoomBounds({
  bbox,
  defaultZoom,
  layerMode,
  activePack = null,
  overlayPacks = []
}: MapZoomBoundsOptions): MapZoomBounds {
  const theaterMinZoom = computeTheaterMinZoom(bbox, defaultZoom);

  let packMinZoom = 0;
  if (layerMode !== 'hsd' && activePack && Number.isFinite(activePack.minZoom)) {
    // MapLibre tile zoom calculation:
    // - 256px raster sources (roundZoom=true): tileZ = round(mapZoom + 1), so
    //   mapZoom = activePack.minZoom - 1 displays Z=minZoom cleanly at 1:1.
    // - 512px vector sources (roundZoom=false): tileZ = floor(mapZoom), so
    //   any mapZoom < activePack.minZoom drops all tiles and renders blank.
    const rawPackMin = isPackRaster(activePack) ? activePack.minZoom - 1 : activePack.minZoom;
    packMinZoom = Math.max(0, Math.min(MAPLIBRE_MAX_ZOOM, rawPackMin));
  }

  const minZoom = Math.max(theaterMinZoom, packMinZoom);

  let maxZoom = MAP_DEFAULT_MAX_ZOOM;
  if (layerMode !== 'hsd') {
    const packs = activePack ? [activePack, ...overlayPacks] : overlayPacks;
    for (const pack of packs) {
      if (!Number.isFinite(pack.maxZoom)) continue;
      const packCeiling = isPackRaster(pack) ? pack.maxZoom + 1 : pack.maxZoom + 2;
      maxZoom = Math.max(maxZoom, Math.min(MAP_ABSOLUTE_MAX_ZOOM, packCeiling));
    }
  }

  return {
    minZoom,
    maxZoom: Math.min(MAPLIBRE_MAX_ZOOM, Math.max(minZoom, maxZoom))
  };
}

export function clampMapZoom(zoom: number, bounds: MapZoomBounds): number {
  if (!Number.isFinite(zoom)) return bounds.minZoom;
  return Math.max(bounds.minZoom, Math.min(bounds.maxZoom, zoom));
}
