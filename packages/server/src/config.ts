import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { EfbConfig, EfbMapsConfig } from '@dcs-efb/shared';
import { atomicWrite, HttpError, object, safeName } from './http-files.js';

type ServerConfig = EfbConfig & {
  maps: EfbMapsConfig & Required<Pick<EfbMapsConfig, 'selectedOverlays'>>;
};

const defaults: ServerConfig = {
  server: { host: '0.0.0.0', port: 8420, udpPort: 42069 },
  desktop: {
    toggleHotkey: 'Alt+K', clickThroughHotkey: 'Alt+L', ghostOpacity: 0.55,
    defaultWidth: 460, defaultHeight: 680
  },
  flight: { defaultTheater: 'Caucasus', defaultBingoLbs: 2500, autoAirborneLock: true,
    airborneAglMeters: 15, airborneTasMetersPerSec: 41 },
  tiles: {
    httpProxy: '',
    sources: {
      satellite: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      topo: 'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
      dark: 'https://tiles.openfreemap.org/planet/latest/{z}/{x}/{y}.pbf'
    }
  },
  library: { syncDcsKneeboard: true, dcsSavedGamesPath: '' },
  maps: { offlinePackOnly: false, selectedPacks: {}, selectedOverlays: {} }
};

function isPackFilename(value: unknown): value is string {
  return typeof value === 'string' && safeName(value) && /\.pmtiles$/i.test(value);
}

function mapSelections(value: unknown, overlays: boolean) {
  if (!object(value)) throw new HttpError(400, 'INVALID_CONFIG');
  const result: Record<string, Record<string, string | string[]>> = {};
  for (const [theater, layers] of Object.entries(value)) {
    if (!safeName(theater) || Object.hasOwn(Object.prototype, theater) || !object(layers)) {
      throw new HttpError(400, 'INVALID_CONFIG');
    }
    const selections: Record<string, string | string[]> = {};
    for (const [layer, selection] of Object.entries(layers)) {
      if (!['dark', 'satellite', 'topo'].includes(layer)) throw new HttpError(400, 'INVALID_CONFIG');
      if (overlays && Array.isArray(selection) && selection.every(isPackFilename)) {
        selections[layer] = [...new Set(selection)];
      } else if (!overlays && isPackFilename(selection)) {
        selections[layer] = selection;
      } else {
        throw new HttpError(400, 'INVALID_CONFIG');
      }
    }
    result[theater] = selections;
  }
  return result;
}

function merge(base: unknown, patch: unknown, section = ''): unknown {
  if (object(base)) {
    if (!object(patch)) throw new HttpError(400, 'INVALID_CONFIG');
    const result = { ...base };
    for (const [key, value] of Object.entries(patch)) {
      if (!Object.hasOwn(base, key)) throw new HttpError(400, 'INVALID_CONFIG');
      result[key] = section === 'maps' && (key === 'selectedPacks' || key === 'selectedOverlays')
        ? mapSelections(value, key === 'selectedOverlays')
        : merge(base[key], value, section ? section + '.' + key : key);
    }
    return result;
  }
  if (typeof patch !== typeof base || (typeof patch === 'number' && !Number.isFinite(patch))) {
    throw new HttpError(400, 'INVALID_CONFIG');
  }
  return patch;
}

function validate(config: ServerConfig): ServerConfig {
  const port = (value: number) => Number.isInteger(value) && value >= 1 && value <= 65535;
  const template = (value: string) => /^(https?):$/.test(new URL(value).protocol);
  try {
    if (!config.server.host.trim() || !port(config.server.port) || !port(config.server.udpPort)
      || config.flight.defaultBingoLbs < 0
      || (config.tiles.httpProxy && !template(config.tiles.httpProxy))
      || Object.values(config.tiles.sources).some(url => !template(url)
        || !['{z}', '{x}', '{y}'].every(token => url.includes(token)))) {
      throw new Error();
    }
  } catch {
    throw new HttpError(400, 'INVALID_CONFIG');
  }
  return config;
}

async function readOptional(file: string): Promise<unknown> {
  try {
    return JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
}

export async function loadConfig(dataDir: string) {
  const file = path.join(dataDir, 'config.json');
  const example = await readOptional(path.join(dataDir, 'config.example.json'));
  let current = validate(merge(merge(defaults, example), await readOptional(file)) as ServerConfig);
  let queue = Promise.resolve();
  function update(patch: (config: ServerConfig) => unknown) {
    const saved = queue.then(async () => {
      const value = patch(current);
      if (value === undefined) return current;
      const next = validate(merge(current, value) as ServerConfig);
      await atomicWrite(file, JSON.stringify(next, null, 2) + '\n');
      current = next;
      return next;
    });
    queue = saved.then(() => undefined, () => undefined);
    return saved;
  }
  return {
    get: () => current,
    patch: (value: unknown) => update(() => value),
    update
  };
}
