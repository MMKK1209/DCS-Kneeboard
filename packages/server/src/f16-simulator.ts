import { BUILTIN_THEATERS, computeBra, normalizeHeading, type RawStationInput } from '@dcs-efb/shared';
import type { UdpPacket } from './udp-receiver.js';

const aircraftType = 'F-16C_50';
const loadout = ['AIM-120C', 'AIM-9X', 'AGM-88C', '370 GAL TANK', '300 GAL TANK',
  '370 GAL TANK', 'GBU-12', 'AIM-9X', 'AIM-120C', 'AN/ASQ-213 HTS', 'AN/AAQ-28 LITENING'];
const stations: RawStationInput[] = loadout.map((weaponName, index) => ({
  stationIndex: index + 1, weaponName, clsid: `{${weaponName}}`, count: 1
}));

export function startSimulator(theaterId: string, emit: (packet: UdpPacket) => void) {
  const theater = BUILTIN_THEATERS.find(candidate => candidate.id === theaterId) ?? BUILTIN_THEATERS[0];
  const runway = theater.airfields[0];
  const offsets = [[0.06, 0.03], [0.33, 0.18], [0.34, -0.23], [0.08, -0.26]];
  const route = offsets.map(([lat, lon], index) => ({ index: index + 1, name: 'STPT ' + (index + 1),
    lat: runway.lat + lat, lon: runway.lon + lon, altMeters: 3500 }));
  const runwayHeading = Number.parseInt(runway.runways, 10) * 10 || 90;
  const runwayPosition = (meters: number) => ({
    lat: runway.lat + meters * Math.cos(runwayHeading * Math.PI / 180) / 111_320,
    lon: runway.lon + meters * Math.sin(runwayHeading * Math.PI / 180)
      / (111_320 * Math.cos(runway.lat * Math.PI / 180))
  });
  const climbStart = runwayPosition(640);
  emit({ kind: 'status', ownshipAllowed: true, missionRunning: true, theater: theater.id,
    aircraftType, bullseye: theater.defaultBullseye });

  const started = performance.now();
  let lastStores = -1;
  let lastFuelAt = 0;
  let fuelInternalKg = 3200;
  let fuelExternalKg = 2900;
  let position = climbStart;
  let active = 0;
  let lastPositionAt = 14;
  const tick = () => {
    const elapsed = (performance.now() - started) / 1000;
    const timestamp = Date.now();
    const rolling = Math.max(0, Math.min(4, elapsed - 10));
    let terrainPosition = runwayPosition(Math.min(elapsed, 10) * 10 + rolling * (10 + 31.25 * rolling));
    let heading = runwayHeading;
    if (elapsed >= 14) {
      let target = route[active];
      let bearing = computeBra(position.lat, position.lon, target.lat, target.lon);
      if (bearing.distanceNm < 0.05) {
        active = (active + 1) % route.length;
        target = route[active];
        bearing = computeBra(position.lat, position.lon, target.lat, target.lon);
      }
      const fraction = Math.min(1, (elapsed - lastPositionAt) * 205 / (bearing.distanceNm * 1852));
      position = { lat: position.lat + (target.lat - position.lat) * fraction,
        lon: position.lon + (target.lon - position.lon) * fraction };
      lastPositionAt = elapsed;
      terrainPosition = position;
      heading = bearing.bearingTrueDeg;
    }
    const altitude = Math.min(3500, Math.max(0, elapsed - 13) * 42);
    const tas = elapsed < 14 ? 10 + rolling * 62.5 / 2 : Math.min(205, 135 + (elapsed - 14) * 12);
    emit({ kind: 'telemetry', timestamp, aircraftType, ...terrainPosition,
      altMslMeters: altitude + runway.elevationFt * 0.3048, altAglMeters: altitude,
      headingTrueDeg: heading, headingMagDeg: normalizeHeading(heading - theater.magVarDeg),
      pitchDeg: altitude > 0 && altitude < 3500 ? 12 : 0, bankDeg: 0,
      iasMetersPerSec: tas * (1 - altitude / 25_000), tasMetersPerSec: tas, mach: tas / 340 });
    if (Math.floor(elapsed) === lastStores) return;
    lastStores = Math.floor(elapsed);
    const fuelFlowKgPerSec = elapsed < 10 ? 0.32 : elapsed < 35 ? 2.45 : 0.85;
    const fuelUsed = fuelFlowKgPerSec * (elapsed - lastFuelAt);
    lastFuelAt = elapsed;
    fuelInternalKg = Math.max(0, fuelInternalKg - Math.max(0, fuelUsed - fuelExternalKg));
    fuelExternalKg = Math.max(0, fuelExternalKg - fuelUsed);
    emit({ kind: 'stores', timestamp, currentStation: 3, cannonShells: 510,
      fuelInternalKg, fuelExternalKg, fuelFlowKgPerSec, chaff: 60, flare: 60, stations });
    emit({ kind: 'route', waypoints: route.map((waypoint, index) => ({ ...waypoint, isActive: index === active })) });
  };
  tick();
  const timer = setInterval(tick, 1000 / 15);
  return () => clearInterval(timer);
}
