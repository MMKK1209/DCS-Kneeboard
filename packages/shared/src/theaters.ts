import type { BoundingBox, BullseyePoint } from './telemetry.js';

export interface AirfieldInfo {
  id: string;
  name: string;
  icao?: string;
  lat: number;
  lon: number;
  elevationFt: number;
  runways: string;
  tacan?: string;
  ils?: string;
  towerUhf?: string;
  towerVhf?: string;
}

export interface TheaterInfo {
  id: 'Caucasus' | 'Sinai' | string;
  name: string;
  nameZh: string;
  magVarDeg: number;
  center: [number, number]; // [lon, lat]
  defaultZoom: number;
  bbox: BoundingBox;
  defaultBullseye: BullseyePoint;
  airfields: AirfieldInfo[];
}

export const BUILTIN_THEATERS: TheaterInfo[] = [
  {
    id: 'Caucasus',
    name: 'Caucasus',
    nameZh: '高加索',
    magVarDeg: 6.5,
    center: [41.95, 42.35],
    defaultZoom: 8,
    bbox: { west: 37.0, south: 41.0, east: 45.8, north: 45.3 },
    defaultBullseye: { lat: 42.241, lon: 42.049, label: 'BULLS' },
    airfields: [
      {
        id: 'caucasus-batumi',
        name: 'Batumi',
        icao: 'UGSB',
        lat: 41.6103,
        lon: 41.5997,
        elevationFt: 33,
        runways: '13 / 31',
        tacan: '16X',
        ils: '110.30 (RWY 13)',
        towerUhf: '260.00',
        towerVhf: '131.00'
      },
      {
        id: 'caucasus-kobuleti',
        name: 'Kobuleti',
        icao: 'UG5X',
        lat: 41.9296,
        lon: 41.8654,
        elevationFt: 59,
        runways: '07 / 25',
        tacan: '67X',
        ils: '111.50 (RWY 07)',
        towerUhf: '262.00',
        towerVhf: '133.00'
      },
      {
        id: 'caucasus-senaki',
        name: 'Senaki-Kolkhi',
        icao: 'UGKS',
        lat: 42.2414,
        lon: 42.0486,
        elevationFt: 43,
        runways: '09 / 27',
        tacan: '31X',
        ils: '108.90 (RWY 09)',
        towerUhf: '261.00',
        towerVhf: '132.00'
      },
      {
        id: 'caucasus-kutaisi',
        name: 'Kutaisi',
        icao: 'UGKO',
        lat: 42.1767,
        lon: 42.4826,
        elevationFt: 148,
        runways: '08 / 26',
        tacan: '44X',
        ils: '109.75 (RWY 08)',
        towerUhf: '263.00',
        towerVhf: '134.00'
      },
      {
        id: 'caucasus-vaziani',
        name: 'Vaziani',
        icao: 'UG27',
        lat: 41.6292,
        lon: 45.0319,
        elevationFt: 1496,
        runways: '14 / 32',
        tacan: '22X',
        ils: '108.75 (RWY 14/32)',
        towerUhf: '269.00',
        towerVhf: '140.00'
      },
      {
        id: 'caucasus-tbilisi',
        name: 'Tbilisi-Lochini',
        icao: 'UGTB',
        lat: 41.6692,
        lon: 44.9547,
        elevationFt: 1624,
        runways: '13 / 31',
        tacan: '25X',
        ils: '110.30 (RWY 13) / 108.90 (RWY 31)',
        towerUhf: '267.00',
        towerVhf: '138.00'
      },
      {
        id: 'caucasus-sukhumi',
        name: 'Sukhumi-Babushara',
        icao: 'UGSS',
        lat: 42.8582,
        lon: 41.1281,
        elevationFt: 52,
        runways: '12 / 30',
        towerUhf: '258.00',
        towerVhf: '129.00'
      },
      {
        id: 'caucasus-gudauta',
        name: 'Gudauta',
        icao: 'UG23',
        lat: 43.1042,
        lon: 40.5797,
        elevationFt: 49,
        runways: '15 / 33',
        towerUhf: '259.00',
        towerVhf: '130.00'
      },
      {
        id: 'caucasus-sochi',
        name: 'Sochi-Adler',
        icao: 'URSS',
        lat: 43.4499,
        lon: 39.9566,
        elevationFt: 89,
        runways: '06 / 24',
        ils: '111.10 (RWY 06)',
        towerUhf: '256.00',
        towerVhf: '127.00'
      },
      {
        id: 'caucasus-anapa',
        name: 'Anapa-Vityazevo',
        icao: 'URKA',
        lat: 45.0021,
        lon: 37.3473,
        elevationFt: 174,
        runways: '04 / 22',
        towerUhf: '250.00',
        towerVhf: '121.00'
      },
      {
        id: 'caucasus-krasnodar',
        name: 'Krasnodar-Center',
        icao: 'URKC',
        lat: 45.0844,
        lon: 38.9403,
        elevationFt: 112,
        runways: '09 / 27',
        towerUhf: '251.00',
        towerVhf: '122.00'
      },
      {
        id: 'caucasus-mozdok',
        name: 'Mozdok',
        icao: 'XRMF',
        lat: 43.7905,
        lon: 44.5994,
        elevationFt: 509,
        runways: '09 / 27',
        towerUhf: '266.00',
        towerVhf: '137.00'
      },
      {
        id: 'caucasus-beslan',
        name: 'Beslan',
        icao: 'URMO',
        lat: 43.2051,
        lon: 44.6066,
        elevationFt: 1673,
        runways: '10 / 28',
        ils: '110.50 (RWY 10)',
        towerUhf: '270.00',
        towerVhf: '141.00'
      }
    ]
  },
  {
    id: 'Sinai',
    name: 'Sinai',
    nameZh: '西奈',
    magVarDeg: 5.0,
    center: [33.25, 30.55],
    defaultZoom: 7.5,
    bbox: { west: 30.2, south: 27.7, east: 35.6, north: 32.6 },
    defaultBullseye: { lat: 30.585, lon: 33.42, label: 'BULLS' },
    airfields: [
      {
        id: 'sinai-cairo-west',
        name: 'Cairo West',
        icao: 'HECW',
        lat: 30.1164,
        lon: 30.9154,
        elevationFt: 574,
        runways: '16L/34R, 16R/34L',
        tacan: '84X',
        ils: '110.50 (RWY 34R)',
        towerUhf: '254.00',
        towerVhf: '118.60'
      },
      {
        id: 'sinai-cairo-intl',
        name: 'Cairo International',
        icao: 'HECA',
        lat: 30.1219,
        lon: 31.4056,
        elevationFt: 382,
        runways: '05L/23R, 05C/23C, 05R/23L',
        tacan: '99X',
        ils: '109.50 (RWY 05L)',
        towerUhf: '252.00',
        towerVhf: '118.10'
      },
      {
        id: 'sinai-al-ismailiyah',
        name: 'Al Ismailiyah',
        icao: 'HE36',
        lat: 30.5975,
        lon: 32.2383,
        elevationFt: 39,
        runways: '13 / 31',
        tacan: '36X',
        towerUhf: '255.50',
        towerVhf: '122.40'
      },
      {
        id: 'sinai-abu-suwayr',
        name: 'Abu Suwayr',
        icao: 'HE34',
        lat: 30.5736,
        lon: 32.1031,
        elevationFt: 59,
        runways: '08 / 26',
        tacan: '45X',
        towerUhf: '256.25',
        towerVhf: '123.10'
      },
      {
        id: 'sinai-fayid',
        name: 'Fayid',
        icao: 'HE38',
        lat: 30.3319,
        lon: 32.2647,
        elevationFt: 105,
        runways: '10 / 28',
        tacan: '52X',
        towerUhf: '257.00',
        towerVhf: '124.20'
      },
      {
        id: 'sinai-bir-hasanah',
        name: 'Bir Hasanah',
        icao: 'HEBH',
        lat: 30.1972,
        lon: 33.4136,
        elevationFt: 853,
        runways: '16 / 34',
        tacan: '63X',
        towerUhf: '259.50',
        towerVhf: '126.50'
      },
      {
        id: 'sinai-el-arish',
        name: 'El Arish',
        icao: 'HEAR',
        lat: 31.0733,
        lon: 33.8358,
        elevationFt: 121,
        runways: '16 / 34',
        tacan: '71X',
        towerUhf: '261.00',
        towerVhf: '127.80'
      },
      {
        id: 'sinai-ramon',
        name: 'Ramon Airbase',
        icao: 'LLRM',
        lat: 30.7761,
        lon: 34.6668,
        elevationFt: 2126,
        runways: '07L/25R, 07R/25L',
        tacan: '103X',
        ils: '110.90 (RWY 25R)',
        towerUhf: '264.00',
        towerVhf: '129.30'
      },
      {
        id: 'sinai-hatzerim',
        name: 'Hatzerim',
        icao: 'LLHB',
        lat: 31.2336,
        lon: 34.6625,
        elevationFt: 725,
        runways: '10L/28R, 10R/28L',
        tacan: '105X',
        ils: '109.90 (RWY 28R)',
        towerUhf: '265.50',
        towerVhf: '130.10'
      },
      {
        id: 'sinai-nevatim',
        name: 'Nevatim',
        icao: 'LLNV',
        lat: 31.2083,
        lon: 35.0123,
        elevationFt: 1329,
        runways: '08L/26R, 08R/26L',
        tacan: '108X',
        ils: '111.30 (RWY 26R)',
        towerUhf: '266.00',
        towerVhf: '131.40'
      },
      {
        id: 'sinai-tel-nof',
        name: 'Tel Nof',
        icao: 'LLEK',
        lat: 31.8394,
        lon: 34.8219,
        elevationFt: 194,
        runways: '15L/33R, 15R/33L',
        tacan: '112X',
        ils: '108.70 (RWY 33R)',
        towerUhf: '268.00',
        towerVhf: '132.60'
      },
      {
        id: 'sinai-ben-gurion',
        name: 'Ben-Gurion',
        icao: 'LLBG',
        lat: 32.0114,
        lon: 34.8867,
        elevationFt: 135,
        runways: '08/26, 12/30, 03/21',
        tacan: '114X',
        ils: '110.30 (RWY 12) / 108.70 (RWY 26)',
        towerUhf: '270.00',
        towerVhf: '132.10'
      },
      {
        id: 'sinai-ovda',
        name: 'Ovda',
        icao: 'LLOV',
        lat: 29.9403,
        lon: 34.9358,
        elevationFt: 1492,
        runways: '03L/21R, 03R/21L',
        tacan: '118X',
        ils: '109.30 (RWY 21R)',
        towerUhf: '272.00',
        towerVhf: '133.50'
      },
      {
        id: 'sinai-sharm',
        name: 'Sharm El Sheikh',
        icao: 'HESH',
        lat: 27.9773,
        lon: 34.395,
        elevationFt: 143,
        runways: '04L/22R, 04R/22L',
        tacan: '77X',
        ils: '109.70 (RWY 04L)',
        towerUhf: '275.00',
        towerVhf: '118.50'
      }
    ]
  }
];

export function findTheaterById(id: string | undefined | null): TheaterInfo {
  if (!id) return BUILTIN_THEATERS[0];
  const lower = id.toLowerCase();
  return (
    BUILTIN_THEATERS.find((t) => t.id.toLowerCase() === lower || t.name.toLowerCase() === lower) ??
    BUILTIN_THEATERS[0]
  );
}
