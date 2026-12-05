import type { EfbMapsConfig, OfflineMapPack } from './map-packs.js';

export type TileSourceId = 'satellite' | 'topo' | 'dark';

export type OfflineLockReason = 'GROUND_ONLINE' | 'AIRBORNE_AUTO_LOCK' | 'MANUAL_LOCK';

export type DcsConnectionStatus = 'CONNECTED' | 'SIM_MODE' | 'MP_RESTRICTED' | 'DISCONNECTED';

export interface DcsConnectionState {
  status: DcsConnectionStatus;
  ownshipAllowed: boolean;
  missionRunning: boolean;
  theater: string;
  aircraftType: string;
  lastPacketAt: number | null;
}

export interface OfflineLockState {
  locked: boolean;
  manualLocked: boolean;
  isAirborne: boolean;
  reason: OfflineLockReason;
  updatedAt: number;
}

export interface OwnshipTelemetry {
  timestamp: number;
  aircraftType: string;
  lat: number;
  lon: number;
  altMslMeters: number;
  altAglMeters: number;
  headingTrueDeg: number;
  headingMagDeg: number;
  pitchDeg: number;
  bankDeg: number;
  iasMetersPerSec: number;
  tasMetersPerSec: number;
  mach: number;
  isAirborne: boolean;
}

export interface StationItem {
  stationIndex: number;
  clsid: string;
  weaponName: string;
  shortLabel: string;
  category: 'aa' | 'ag' | 'sead' | 'tank' | 'pod' | 'empty';
  count: number;
  isSelected: boolean;
}

export interface PayloadAndFuelState {
  timestamp: number;
  currentStation: number;
  cannonShells: number;
  cannonMaxShells: number;
  fuelInternalKg: number;
  fuelExternalKg: number;
  fuelFlowKgPerSec: number;
  chaff: number;
  flare: number;
  stations: StationItem[];
}

export interface WaypointItem {
  index: number;
  name?: string;
  lat: number;
  lon: number;
  altMeters: number;
  isActive: boolean;
}

export interface BullseyePoint {
  lat: number;
  lon: number;
  label?: string;
}

export type DcsObjectScope = 'inactive' | 'all' | 'allies' | 'export_disabled' | 'visibility_restricted'
  | 'visibility_unknown' | 'unavailable';

export interface DcsWorldObject {
  id: string;
  name: string;
  coalition?: 0 | 1 | 2;
  lat: number;
  lon: number;
  altMeters?: number;
  headingTrueDeg?: number;
}

export interface DcsObjectOverlay {
  scope: DcsObjectScope;
  objects: DcsWorldObject[];
}

/** Reserved for Phase 2 Squadron Datalink & Radio/Trigger Intel plugins */
export interface TacticalEntityMarker {
  id: string;
  source: 'manual' | 'datalink' | 'radio-intel';
  affiliation: 'friendly' | 'hostile' | 'neutral' | 'mark';
  label: string;
  lat: number;
  lon: number;
  altMeters?: number;
  notes?: string;
  updatedAt: number;
}

export interface BoundingBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface PrefetchRequest {
  source: TileSourceId;
  bbox: BoundingBox;
  minZoom: number;
  maxZoom: number;
  presetName?: string;
}

export interface PrefetchProgress {
  jobId: string;
  source: TileSourceId;
  presetName?: string;
  status: 'idle' | 'running' | 'completed' | 'cancelled' | 'error';
  completedTiles: number;
  skippedCachedTiles: number;
  failedTiles: number;
  totalTiles: number;
  bytesDownloaded: number;
  errorMessage?: string;
}

export interface SourceCacheStats {
  source: TileSourceId;
  tileCount: number;
  sizeBytes: number;
}

export interface TheaterCacheReadiness {
  theaterId: string;
  source: TileSourceId;
  ready: boolean;
  cachedTiles: number;
  expectedBaseTiles: number;
}

export interface CacheCoverageReport {
  totalTiles: number;
  totalBytes: number;
  bySource: SourceCacheStats[];
  theaterReadiness: TheaterCacheReadiness[];
  pmtilesFiles: Array<{ name: string; sizeBytes: number; url: string }>;
  mapPacks?: OfflineMapPack[];
}

export interface LibraryItem {
  id: string;
  name: string;
  category: 'chart' | 'manual';
  mimeType: string;
  sizeBytes: number;
  source: 'library' | 'dcs-kneeboard';
  folder?: string;
}

export interface ChecklistItem {
  id: string;
  label: string;
  value: string;
  note?: string;
}

export interface ChecklistSection {
  id: string;
  title: string;
  items: ChecklistItem[];
}

export interface ChecklistDocument {
  id: string;
  title: string;
  aircraft: string;
  version: string;
  sections: ChecklistSection[];
}

export interface ChecklistSummary {
  id: string;
  title: string;
  aircraft: string;
  sectionCount: number;
  itemCount: number;
}

export interface LibraryCatalog {
  charts: LibraryItem[];
  manuals: LibraryItem[];
  checklists: ChecklistSummary[];
  kneeboardSyncEnabled: boolean;
  kneeboardPath: string | null;
}

export interface NetworkInfo {
  port: number;
  urls: string[];
  primaryUrl: string;
}

export interface EfbConfig {
  server: {
    host: string;
    port: number;
    udpPort: number;
  };
  desktop: {
    toggleHotkey: string;
    clickThroughHotkey: string;
    ghostOpacity: number;
    defaultWidth: number;
    defaultHeight: number;
  };
  flight: {
    defaultTheater: string;
    defaultBingoLbs: number;
    autoAirborneLock: boolean;
    airborneAglMeters: number;
    airborneTasMetersPerSec: number;
  };
  tiles: {
    httpProxy: string;
    sources: Record<TileSourceId, string>;
  };
  library: {
    syncDcsKneeboard: boolean;
    dcsSavedGamesPath: string;
  };
  maps?: EfbMapsConfig;
}

export interface EfbSnapshot {
  connection: DcsConnectionState;
  offlineLock: OfflineLockState;
  ownship: OwnshipTelemetry | null;
  stores: PayloadAndFuelState | null;
  route: WaypointItem[];
  bullseye: BullseyePoint | null;
  bingoLbs: number;
  markers: TacticalEntityMarker[];
  worldObjects: DcsObjectOverlay;
  prefetch: PrefetchProgress | null;
}

export type ServerWsMessage =
  | { type: 'snapshot'; payload: EfbSnapshot }
  | { type: 'telemetry'; payload: OwnshipTelemetry }
  | { type: 'stores'; payload: PayloadAndFuelState }
  | { type: 'route'; payload: WaypointItem[] }
  | { type: 'offline_lock'; payload: OfflineLockState }
  | { type: 'prefetch_progress'; payload: PrefetchProgress }
  | { type: 'markers'; payload: TacticalEntityMarker[] }
  | { type: 'world_objects'; payload: DcsObjectOverlay }
  | { type: 'connection_status'; payload: DcsConnectionState };

export type ClientWsMessage =
  | { type: 'set_manual_offline_lock'; locked: boolean }
  | { type: 'add_marker'; marker: Omit<TacticalEntityMarker, 'id' | 'updatedAt'> }
  | { type: 'remove_marker'; id: string }
  | { type: 'set_bingo_lbs'; bingoLbs: number }
  | { type: 'set_bullseye'; lat: number; lon: number };
