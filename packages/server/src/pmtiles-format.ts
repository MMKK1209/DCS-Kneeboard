import type { MapPackTileFormat } from '@dcs-efb/shared';

export const PMTILES_MAGIC = 'PMTiles';
export const PMTILES_VERSION = 3;
export const PMTILES_HEADER_SIZE = 127;
export const PMTILES_ROOT_LIMIT = 16_384;
export const PMTILES_TILE_FORMATS: readonly MapPackTileFormat[] = ['unknown', 'mvt', 'png', 'jpeg', 'webp', 'avif'];
