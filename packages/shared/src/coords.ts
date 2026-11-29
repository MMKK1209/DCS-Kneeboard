import type { BoundingBox } from './telemetry.js';

const EARTH_RADIUS_NM = 3440.065;
export const KG_TO_LBS = 2.2046226218;
export const METERS_TO_FEET = 3.280839895;
export const MPS_TO_KNOTS = 1.9438444924;

export interface DedCoordinates {
  lat: string;
  lon: string;
  combined: string;
}

export interface BraResult {
  bearingTrueDeg: number;
  bearingMagDeg: number;
  distanceNm: number;
  eteSeconds: number | null;
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function normalizeHeading(deg: number): number {
  const mod = deg % 360;
  return mod < 0 ? mod + 360 : mod;
}

export function kgToLbs(kg: number): number {
  return Math.max(0, kg) * KG_TO_LBS;
}

export function metersToFeet(meters: number): number {
  return meters * METERS_TO_FEET;
}

export function mpsToKnots(mps: number): number {
  return Math.max(0, mps) * MPS_TO_KNOTS;
}

/**
 * Formats WGS84 decimal degrees into F-16CM Block 50 ICP/DED STPT format:
 * Lat: N 41°55.630' (2-digit degrees, 3-decimal minutes)
 * Lon: E 041°51.720' (3-digit degrees, 3-decimal minutes)
 */
export function formatF16DedCoords(lat: number, lon: number): DedCoordinates {
  const latHemi = lat >= 0 ? 'N' : 'S';
  const lonHemi = lon >= 0 ? 'E' : 'W';

  const formatPart = (val: number, degPad: number): string => {
    const abs = Math.abs(val);
    let deg = Math.floor(abs);
    let mins = (abs - deg) * 60;
    if (mins >= 59.9995) {
      deg += 1;
      mins = 0;
    }
    const degStr = String(deg).padStart(degPad, '0');
    const minInt = Math.floor(mins);
    const minFrac = Math.round((mins - minInt) * 1000);
    const fixedInt = minFrac === 1000 ? minInt + 1 : minInt;
    const fixedFrac = minFrac === 1000 ? 0 : minFrac;
    const minStr = `${String(fixedInt).padStart(2, '0')}.${String(fixedFrac).padStart(3, '0')}`;
    return `${degStr}°${minStr}'`;
  };

  const latStr = `${latHemi} ${formatPart(lat, 2)}`;
  const lonStr = `${lonHemi} ${formatPart(lon, 3)}`;
  return {
    lat: latStr,
    lon: lonStr,
    combined: `${latStr}  ${lonStr}`
  };
}

/** Formats decimal degrees into standard DMS (N 41°55'38" E 041°51'43") */
export function formatDmsCoords(lat: number, lon: number): { lat: string; lon: string; combined: string } {
  const toDms = (val: number, degPad: number, pos: string, neg: string): string => {
    const hemi = val >= 0 ? pos : neg;
    const abs = Math.abs(val);
    let deg = Math.floor(abs);
    const minFloat = (abs - deg) * 60;
    let min = Math.floor(minFloat);
    let sec = Math.round((minFloat - min) * 60);
    if (sec === 60) {
      sec = 0;
      min += 1;
    }
    if (min === 60) {
      min = 0;
      deg += 1;
    }
    return `${hemi} ${String(deg).padStart(degPad, '0')}°${String(min).padStart(2, '0')}'${String(sec).padStart(2, '0')}"`;
  };

  const latStr = toDms(lat, 2, 'N', 'S');
  const lonStr = toDms(lon, 3, 'E', 'W');
  return { lat: latStr, lon: lonStr, combined: `${latStr}  ${lonStr}` };
}

/**
 * Computes True & Magnetic Bearing, Range (NM), and optional ETE from origin to target.
 * magVarDeg follows standard convention: positive = East variation (Mag = True - MagVar).
 */
export function computeBra(
  fromLat: number,
  fromLon: number,
  toLat: number,
  toLon: number,
  magVarDeg = 0,
  groundSpeedKnots?: number
): BraResult {
  const phi1 = toRad(fromLat);
  const phi2 = toRad(toLat);
  const dPhi = toRad(toLat - fromLat);
  const dLambda = toRad(toLon - fromLon);

  const a =
    Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) * Math.sin(dLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distanceNm = EARTH_RADIUS_NM * c;

  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  const bearingTrueDeg = normalizeHeading(toDeg(Math.atan2(y, x)));
  const bearingMagDeg = normalizeHeading(bearingTrueDeg - magVarDeg);

  let eteSeconds: number | null = null;
  if (groundSpeedKnots && groundSpeedKnots > 20) {
    eteSeconds = Math.round((distanceNm / groundSpeedKnots) * 3600);
  }

  return {
    bearingTrueDeg,
    bearingMagDeg,
    distanceNm,
    eteSeconds
  };
}

export function formatDurationHm(totalSeconds: number | null): string {
  if (totalSeconds === null || !Number.isFinite(totalSeconds) || totalSeconds < 0) {
    return '--:--';
  }
  const clamped = Math.min(totalSeconds, 99 * 3600 + 59 * 60);
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function formatDurationMs(totalSeconds: number | null): string {
  if (totalSeconds === null || !Number.isFinite(totalSeconds) || totalSeconds < 0) {
    return '--:--';
  }
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/** Converts WGS84 lat/lon to Web Mercator slippy-map tile coordinates (XYZ). */
export function latLonToTile(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const n = 2 ** zoom;
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = toRad(clampedLat);
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return {
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y))
  };
}

/** Estimates total tile count across a zoom range for a bounding box. */
export function estimateTileCount(bbox: BoundingBox, minZoom: number, maxZoom: number): number {
  let total = 0;
  for (let z = minZoom; z <= maxZoom; z++) {
    const nw = latLonToTile(bbox.north, bbox.west, z);
    const se = latLonToTile(bbox.south, bbox.east, z);
    const cols = Math.abs(se.x - nw.x) + 1;
    const rows = Math.abs(se.y - nw.y) + 1;
    total += cols * rows;
  }
  return total;
}

/** Enumerates XYZ tile coordinates for a bounding box across minZoom..maxZoom. */
export function enumerateTiles(
  bbox: BoundingBox,
  minZoom: number,
  maxZoom: number
): Array<{ z: number; x: number; y: number }> {
  const tiles: Array<{ z: number; x: number; y: number }> = [];
  for (let z = minZoom; z <= maxZoom; z++) {
    const nw = latLonToTile(bbox.north, bbox.west, z);
    const se = latLonToTile(bbox.south, bbox.east, z);
    const minX = Math.min(nw.x, se.x);
    const maxX = Math.max(nw.x, se.x);
    const minY = Math.min(nw.y, se.y);
    const maxY = Math.max(nw.y, se.y);
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        tiles.push({ z, x, y });
      }
    }
  }
  return tiles;
}
