import type { StationItem } from './telemetry.js';

export interface F16StationMeta {
  stationIndex: number;
  code: string;
  label: string;
  slotGroup: 'wing' | 'centerline' | 'chin';
}

export const F16_STATION_LAYOUT: readonly F16StationMeta[] = [
  { stationIndex: 1, code: '1', label: '左翼尖', slotGroup: 'wing' },
  { stationIndex: 2, code: '2', label: '左外翼', slotGroup: 'wing' },
  { stationIndex: 3, code: '3', label: '左中翼', slotGroup: 'wing' },
  { stationIndex: 4, code: '4', label: '左内翼', slotGroup: 'wing' },
  { stationIndex: 5, code: '5', label: '机腹中线', slotGroup: 'centerline' },
  { stationIndex: 6, code: '6', label: '右内翼', slotGroup: 'wing' },
  { stationIndex: 7, code: '7', label: '右中翼', slotGroup: 'wing' },
  { stationIndex: 8, code: '8', label: '右外翼', slotGroup: 'wing' },
  { stationIndex: 9, code: '9', label: '右翼尖', slotGroup: 'wing' },
  { stationIndex: 10, code: '5L', label: '左颊吊舱', slotGroup: 'chin' },
  { stationIndex: 11, code: '5R', label: '右颊吊舱', slotGroup: 'chin' }
];

export interface RawStationInput {
  stationIndex: number;
  clsid?: string;
  weaponName?: string;
  count?: number;
}

export function classifyWeapon(clsid: string, rawName: string): {
  shortLabel: string;
  category: StationItem['category'];
} {
  const combined = `${clsid} ${rawName}`.toUpperCase();
  if (!combined.trim() || combined.includes('EMPTY')) {
    return { shortLabel: 'EMPTY', category: 'empty' };
  }

  if (combined.includes('AIM-120C') || combined.includes('AIM_120C')) {
    return { shortLabel: 'AIM-120C', category: 'aa' };
  }
  if (combined.includes('AIM-120B') || combined.includes('AIM_120')) {
    return { shortLabel: 'AIM-120B', category: 'aa' };
  }
  if (combined.includes('AIM-9X') || combined.includes('AIM_9X')) {
    return { shortLabel: 'AIM-9X', category: 'aa' };
  }
  if (combined.includes('AIM-9M') || combined.includes('AIM-9L') || combined.includes('AIM_9')) {
    return { shortLabel: 'AIM-9M', category: 'aa' };
  }
  if (combined.includes('AGM-88') || combined.includes('HARM')) {
    return { shortLabel: 'AGM-88C', category: 'sead' };
  }
  if (combined.includes('HTS') || combined.includes('ASQ-213') || combined.includes('ASQ_213')) {
    return { shortLabel: 'HTS POD', category: 'pod' };
  }
  if (combined.includes('AAQ-28') || combined.includes('LITENING')) {
    return { shortLabel: 'TGP LTN', category: 'pod' };
  }
  if (combined.includes('AAQ-33') || combined.includes('SNIPER')) {
    return { shortLabel: 'TGP SNP', category: 'pod' };
  }
  if (combined.includes('ALQ-184') || combined.includes('ALQ-131') || combined.includes('ECM')) {
    return { shortLabel: 'ECM POD', category: 'pod' };
  }
  if (combined.includes('370') && combined.includes('TANK')) {
    return { shortLabel: '370 GAL', category: 'tank' };
  }
  if (combined.includes('300') && combined.includes('TANK')) {
    return { shortLabel: '300 GAL', category: 'tank' };
  }
  if (combined.includes('FUEL') || combined.includes('TANK') || combined.includes('PTB')) {
    return { shortLabel: 'FUEL TNK', category: 'tank' };
  }
  if (combined.includes('GBU-12')) return { shortLabel: 'GBU-12', category: 'ag' };
  if (combined.includes('GBU-10')) return { shortLabel: 'GBU-10', category: 'ag' };
  if (combined.includes('GBU-24')) return { shortLabel: 'GBU-24', category: 'ag' };
  if (combined.includes('GBU-31')) return { shortLabel: 'GBU-31', category: 'ag' };
  if (combined.includes('GBU-38')) return { shortLabel: 'GBU-38', category: 'ag' };
  if (combined.includes('CBU-97')) return { shortLabel: 'CBU-97', category: 'ag' };
  if (combined.includes('CBU-105')) return { shortLabel: 'CBU-105', category: 'ag' };
  if (combined.includes('CBU-87')) return { shortLabel: 'CBU-87', category: 'ag' };
  if (combined.includes('AGM-65')) return { shortLabel: 'AGM-65', category: 'ag' };
  if (combined.includes('AGM-154') || combined.includes('JSOW')) return { shortLabel: 'JSOW', category: 'ag' };
  if (combined.includes('MK-82') || combined.includes('MK_82')) return { shortLabel: 'MK-82', category: 'ag' };
  if (combined.includes('MK-84') || combined.includes('MK_84')) return { shortLabel: 'MK-84', category: 'ag' };
  if (combined.includes('HYDRA') || combined.includes('LAU-68') || combined.includes('LAU-131')) {
    return { shortLabel: 'ROCKETS', category: 'ag' };
  }

  const cleaned = rawName.trim() || clsid.replace(/[{}]/g, '').trim();
  return {
    shortLabel: cleaned.slice(0, 10).toUpperCase() || 'STORE',
    category: 'ag'
  };
}

/**
 * Normalizes raw DCS LoGetPayloadInfo stations into a complete 11-station F-16C_50 array.
 * Automatically places HTS on station 10 (5L) and TGP on station 11 (5R) if DCS reports
 * chin stations in reversed order.
 */
export function normalizeF16Stations(
  rawStations: RawStationInput[],
  currentStation: number
): StationItem[] {
  const byIndex = new Map<number, RawStationInput>();
  for (const s of rawStations) {
    byIndex.set(s.stationIndex, s);
  }

  // Normalize chin pods (10 = 5L HTS, 11 = 5R TGP) regardless of DCS export index order
  const chinA = byIndex.get(10);
  const chinB = byIndex.get(11);
  if (chinA || chinB) {
    const aText = `${chinA?.clsid ?? ''} ${chinA?.weaponName ?? ''}`.toUpperCase();
    const bText = `${chinB?.clsid ?? ''} ${chinB?.weaponName ?? ''}`.toUpperCase();
    const aIsTgp = aText.includes('AAQ-28') || aText.includes('AAQ-33') || aText.includes('LITENING') || aText.includes('SNIPER');
    const bIsHts = bText.includes('HTS') || bText.includes('ASQ-213') || bText.includes('ASQ_213');
    if (aIsTgp || bIsHts) {
      if (chinB) byIndex.set(10, { ...chinB, stationIndex: 10 });
      else byIndex.delete(10);
      if (chinA) byIndex.set(11, { ...chinA, stationIndex: 11 });
      else byIndex.delete(11);
    }
  }

  return F16_STATION_LAYOUT.map((meta) => {
    const raw = byIndex.get(meta.stationIndex);
    const count = raw?.count ?? 0;
    const clsid = raw?.clsid ?? '';
    const weaponName = raw?.weaponName ?? '';
    if (!raw || (count <= 0 && !clsid && !weaponName)) {
      return {
        stationIndex: meta.stationIndex,
        clsid: '',
        weaponName: '',
        shortLabel: 'EMPTY',
        category: 'empty',
        count: 0,
        isSelected: currentStation === meta.stationIndex
      };
    }

    const classified = classifyWeapon(clsid, weaponName);
    return {
      stationIndex: meta.stationIndex,
      clsid,
      weaponName: weaponName || classified.shortLabel,
      shortLabel: classified.shortLabel,
      category: classified.category,
      count: count > 0 ? count : 1,
      isSelected: currentStation === meta.stationIndex
    };
  });
}
