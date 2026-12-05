import { createSocket } from 'node:dgram';
import type { BullseyePoint, DcsObjectScope, DcsWorldObject, OwnshipTelemetry, RawStationInput, WaypointItem } from '@dcs-efb/shared';
import { number, object, point } from './http-files.js';

export type UdpPacket =
  | ({ kind: 'telemetry' } & Omit<OwnshipTelemetry, 'isAirborne'>)
  | { kind: 'stores'; timestamp: number; currentStation: number; cannonShells: number;
      fuelInternalKg: number; fuelExternalKg: number; fuelFlowKgPerSec: number;
      chaff: number; flare: number; stations: RawStationInput[] }
  | { kind: 'route'; waypoints: WaypointItem[] }
  | WorldObjectsPacket
  | { kind: 'status'; ownshipAllowed?: boolean; missionRunning?: boolean; theater?: string;
      aircraftType?: string; bullseye?: BullseyePoint | null };

export interface WorldObjectsPacket {
  kind: 'world_objects';
  sequence: number;
  scope: DcsObjectScope;
  coalition?: 1 | 2;
  part: number;
  parts: number;
  objects: DcsWorldObject[];
}

function validWorldObject(value: unknown): value is DcsWorldObject {
  return object(value) && point(value)
    && typeof value.id === 'string' && value.id.length > 0 && value.id.length <= 40
    && typeof value.name === 'string' && value.name.length > 0 && value.name.length <= 256
    && (value.coalition === undefined || value.coalition === 0 || value.coalition === 1 || value.coalition === 2)
    && (value.altMeters === undefined || number(value.altMeters))
    && (value.headingTrueDeg === undefined || (number(value.headingTrueDeg)
      && value.headingTrueDeg >= 0 && value.headingTrueDeg < 360));
}

const telemetryNumbers = ['timestamp', 'altMslMeters', 'altAglMeters', 'headingTrueDeg',
  'headingMagDeg', 'pitchDeg', 'bankDeg', 'iasMetersPerSec', 'tasMetersPerSec', 'mach'];
const storesNumbers = ['timestamp', 'currentStation', 'cannonShells', 'fuelInternalKg',
  'fuelExternalKg', 'fuelFlowKgPerSec', 'chaff', 'flare'];

function validPacket(value: unknown): value is UdpPacket {
  if (!object(value)) return false;
  switch (value.kind) {
    case 'telemetry':
      return typeof value.aircraftType === 'string' && telemetryNumbers.every(key => number(value[key]))
        && point(value);
    case 'stores':
      return storesNumbers.every(key => number(value[key]) && value[key] >= 0)
        && Array.isArray(value.stations)
        && value.stations.every(station => object(station) && Number.isInteger(station.stationIndex)
          && (station.clsid === undefined || typeof station.clsid === 'string')
          && (station.weaponName === undefined || typeof station.weaponName === 'string')
          && (station.count === undefined || (number(station.count) && station.count >= 0)));
    case 'route':
      return Array.isArray(value.waypoints) && value.waypoints.every(waypoint =>
        object(waypoint) && Number.isInteger(waypoint.index) && number(waypoint.altMeters)
        && typeof waypoint.isActive === 'boolean'
        && (waypoint.name === undefined || typeof waypoint.name === 'string') && point(waypoint));
    case 'world_objects': {
      const { scope, coalition, sequence, part, parts, objects } = value;
      if (!number(sequence) || !Number.isSafeInteger(sequence) || sequence < 0
        || !number(parts) || !Number.isSafeInteger(parts) || parts < 1 || parts > 4096
        || !number(part) || !Number.isSafeInteger(part) || part < 1 || part > parts
        || !Array.isArray(objects) || objects.length > 64) return false;
      if (scope === 'all' || scope === 'allies') {
        if (scope === 'allies' ? coalition !== 1 && coalition !== 2 : coalition !== undefined) return false;
        return objects.every(item => validWorldObject(item) && (scope === 'all' || item.coalition === coalition));
      }
      return (scope === 'inactive' || scope === 'export_disabled' || scope === 'visibility_restricted'
        || scope === 'visibility_unknown' || scope === 'unavailable')
        && coalition === undefined && parts === 1 && objects.length === 0;
    }
    case 'status':
      return (value.ownshipAllowed === undefined || typeof value.ownshipAllowed === 'boolean')
        && (value.missionRunning === undefined || typeof value.missionRunning === 'boolean')
        && (value.theater === undefined || typeof value.theater === 'string')
        && (value.aircraftType === undefined || typeof value.aircraftType === 'string')
        && (value.bullseye == null || (object(value.bullseye)
          && (value.bullseye.label === undefined || typeof value.bullseye.label === 'string')
          && point(value.bullseye)));
    default:
      return false;
  }
}

export function parsePacket(bytes: Uint8Array): UdpPacket | null {
  try {
    const decoded: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return validPacket(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

export async function receiveUdp(port: number, onPacket: (packet: UdpPacket) => void) {
  const socket = createSocket('udp4');
  socket.on('message', bytes => {
    const packet = parsePacket(bytes);
    if (packet) onPacket(packet);
  });
  await new Promise<void>((resolve, reject) => {
    socket.once('error', reject);
    socket.bind(port, '127.0.0.1', () => {
      socket.removeListener('error', reject);
      socket.on('error', error => console.error('DCS UDP:', error));
      resolve();
    });
  }).catch(error => {
    socket.close();
    throw error;
  });
  return socket;
}
