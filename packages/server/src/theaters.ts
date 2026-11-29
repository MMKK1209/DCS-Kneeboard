import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { BUILTIN_THEATERS, type AirfieldInfo, type TheaterInfo } from '@dcs-efb/shared';
import { entries, localFile, number, object, point } from './http-files.js';

function validTheater(value: unknown): value is TheaterInfo {
  return object(value) && typeof value.id === 'string' && typeof value.name === 'string'
    && typeof value.nameZh === 'string' && number(value.magVarDeg) && number(value.defaultZoom)
    && Array.isArray(value.center) && value.center.length === 2
    && point({ lon: value.center[0], lat: value.center[1] }) && point(value.defaultBullseye)
    && object(value.bbox) && point({ lon: value.bbox.west, lat: value.bbox.south })
    && point({ lon: value.bbox.east, lat: value.bbox.north }) && Array.isArray(value.airfields)
    && value.airfields.every(airfield => object(airfield) && typeof airfield.id === 'string'
      && typeof airfield.name === 'string' && typeof airfield.runways === 'string'
      && number(airfield.elevationFt) && point(airfield));
}

export async function loadTheaters(dataDir: string): Promise<TheaterInfo[]> {
  const directory = path.join(dataDir, 'theaters');
  const theaters = new Map(BUILTIN_THEATERS.map(theater => [theater.id, theater]));
  for (const entry of (await entries(directory)).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile() || path.extname(entry.name).toLowerCase() !== '.json') continue;
    const file = await localFile(directory, path.join(directory, entry.name));
    if (!file) continue;
    try {
      const value: unknown = JSON.parse((await readFile(file.path, 'utf8')).replace(/^\uFEFF/, ''));
      if (!object(value) || typeof value.id !== 'string') continue;
      const base = theaters.get(value.id);
      const candidate = { ...base, ...value };
      if (!validTheater(candidate)) continue;
      const airfields = new Map<string, AirfieldInfo>(base?.airfields.map(airfield => [airfield.id, airfield]));
      for (const airfield of candidate.airfields) {
        airfields.set(airfield.id, { ...airfields.get(airfield.id), ...airfield });
      }
      theaters.set(value.id, { ...candidate, airfields: [...airfields.values()] });
    } catch (error) {
      if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return [...theaters.values()];
}
