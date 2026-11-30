import type { BoundingBox, BullseyePoint } from './telemetry.js';

export interface AirfieldInfo {
  id: string;
  name: string;
  icao?: string;
  category?: 'airbase' | 'heliport';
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
        id: 'caucasus-novorossiysk',
        name: 'Novorossiysk',
        icao: 'URKN',
        lat: 44.6731,
        lon: 37.7861,
        elevationFt: 115,
        runways: '04 / 22',
        towerUhf: '252.00',
        towerVhf: '123.00'
      },
      {
        id: 'caucasus-krymsk',
        name: 'Krymsk',
        icao: 'XRKW',
        lat: 44.9675,
        lon: 37.9978,
        elevationFt: 66,
        runways: '04 / 22',
        towerUhf: '253.00',
        towerVhf: '124.00'
      },
      {
        id: 'caucasus-maykop',
        name: 'Maykop-Khanskaya',
        icao: 'URKH',
        lat: 44.6806,
        lon: 40.0356,
        elevationFt: 593,
        runways: '04 / 22',
        towerUhf: '254.00',
        towerVhf: '125.00'
      },
      {
        id: 'caucasus-gelendzhik',
        name: 'Gelendzhik',
        icao: 'URKG',
        lat: 44.5821,
        lon: 38.0125,
        elevationFt: 72,
        runways: '04 / 22',
        towerUhf: '255.00',
        towerVhf: '126.00'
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
        id: 'caucasus-krasnodar-pashkovsky',
        name: 'Krasnodar-Pashkovsky',
        icao: 'URKK',
        lat: 45.0347,
        lon: 39.1706,
        elevationFt: 118,
        runways: '05L/23R, 05R/23L',
        towerUhf: '257.00',
        towerVhf: '128.00'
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
        id: 'caucasus-minvody',
        name: 'Mineralnye Vody',
        icao: 'URMM',
        lat: 44.2251,
        lon: 43.0819,
        elevationFt: 1054,
        runways: '12 / 30',
        ils: '109.30 / 111.70',
        towerUhf: '264.00',
        towerVhf: '135.00'
      },
      {
        id: 'caucasus-nalchik',
        name: 'Nalchik',
        icao: 'URMN',
        lat: 43.5129,
        lon: 43.6366,
        elevationFt: 1460,
        runways: '06 / 24',
        ils: '110.50 (RWY 24)',
        towerUhf: '265.00',
        towerVhf: '136.00'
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
        id: 'caucasus-soganlug',
        name: 'Soganlug',
        icao: 'UG24',
        lat: 41.6411,
        lon: 44.9469,
        elevationFt: 1460,
        runways: '14 / 32',
        towerUhf: '268.00',
        towerVhf: '139.00'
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
    bbox: { west: 29.4, south: 26.4, east: 36.8, north: 34.0 },
    defaultBullseye: { lat: 30.585, lon: 33.42, label: 'BULLS' },
    airfields: [
      {
        id: 'sinai-abu-sultan',
        name: 'Abu Sultan',
        icao: 'HE18',
        lat: 30.4228,
        lon: 32.3353,
        elevationFt: 49,
        runways: '13 / 31',
        towerUhf: '250.55',
        towerVhf: '118.45'
      },
      {
        id: 'sinai-abu-suwayr',
        name: 'Abu Suwayr',
        icao: 'HE34',
        lat: 30.5701,
        lon: 32.077,
        elevationFt: 59,
        runways: '08 / 26',
        ils: '109.95',
        towerUhf: '251.10',
        towerVhf: '118.85'
      },
      {
        id: 'sinai-abu-rudeis',
        name: 'Abu Rudeis',
        icao: 'HEAR-S',
        lat: 28.8997,
        lon: 33.2021,
        elevationFt: 36,
        runways: '16 / 34',
        towerUhf: '250.90',
        towerVhf: '118.50'
      },
      {
        id: 'sinai-al-ismailiyah',
        name: 'Al Ismailiyah Air Base',
        icao: 'HE36',
        lat: 30.6098,
        lon: 32.2188,
        elevationFt: 39,
        runways: '13 / 31',
        ils: '110.30',
        towerUhf: '252.00',
        towerVhf: '118.10'
      },
      {
        id: 'sinai-al-khatatbah',
        name: 'Al Khatatbah',
        lat: 30.3111,
        lon: 30.8764,
        elevationFt: 112,
        runways: '14 / 32',
        towerUhf: '251.20',
        towerVhf: '118.95'
      },
      {
        id: 'sinai-al-rahmaniyah',
        name: 'Al Rahmaniyah',
        lat: 31.0437,
        lon: 30.6649,
        elevationFt: 20,
        runways: '17 / 35',
        towerUhf: '251.25',
        towerVhf: '119.05'
      },
      {
        id: 'sinai-al-mansurah',
        name: 'Al Mansurah',
        icao: 'HEMS',
        lat: 30.965,
        lon: 31.4328,
        elevationFt: 16,
        runways: '05 / 23',
        towerUhf: '250.25',
        towerVhf: '118.25'
      },
      {
        id: 'sinai-as-salihiyah',
        name: 'As Salihiyah',
        lat: 30.8105,
        lon: 32.0482,
        elevationFt: 26,
        runways: '01 / 19',
        ils: '110.70',
        towerUhf: '251.65',
        towerVhf: '119.35'
      },
      {
        id: 'sinai-az-zaqaziq',
        name: 'Az Zaqaziq',
        lat: 30.5942,
        lon: 31.6661,
        elevationFt: 43,
        runways: '17 / 35',
        towerUhf: '250.30',
        towerVhf: '118.30'
      },
      {
        id: 'sinai-baluza',
        name: 'Baluza',
        icao: 'HE22',
        lat: 30.9978,
        lon: 32.5558,
        elevationFt: 33,
        runways: '02 / 20',
        towerUhf: '250.95',
        towerVhf: '118.75'
      },
      {
        id: 'sinai-ben-gurion',
        name: 'Ben-Gurion',
        icao: 'LLBG',
        lat: 32.0117,
        lon: 34.8532,
        elevationFt: 135,
        runways: '08/26, 12/30, 03/21',
        ils: '108.70 / 109.70 / 110.30 / 110.90 / 111.90',
        towerUhf: '250.80',
        towerVhf: '134.60'
      },
      {
        id: 'sinai-beni-suef',
        name: 'Beni Suef',
        icao: 'HEBS',
        lat: 29.2022,
        lon: 31.0135,
        elevationFt: 121,
        runways: '16 / 34',
        towerUhf: '251.30',
        towerVhf: '127.10'
      },
      {
        id: 'sinai-bilbeis',
        name: 'Bilbeis Air Base',
        icao: 'HE32',
        lat: 30.3882,
        lon: 31.6104,
        elevationFt: 92,
        runways: '05 / 23',
        ils: '108.30',
        towerUhf: '250.35',
        towerVhf: '118.35'
      },
      {
        id: 'sinai-bir-jifjafa-malez',
        name: 'Bir Jifjafa (Melez)',
        lat: 30.4185,
        lon: 33.153,
        elevationFt: 1003,
        runways: '10 / 28',
        towerUhf: '252.05',
        towerVhf: '119.65'
      },
      {
        id: 'sinai-bir-hasanah',
        name: 'Bir Hasanah',
        icao: 'HEBH',
        lat: 30.1972,
        lon: 33.4136,
        elevationFt: 853,
        runways: '16 / 34',
        towerUhf: '251.00',
        towerVhf: '118.80'
      },
      {
        id: 'sinai-birma',
        name: 'Birma Air Base',
        lat: 30.8366,
        lon: 30.936,
        elevationFt: 43,
        runways: '16 / 34',
        towerUhf: '251.35',
        towerVhf: '119.15'
      },
      {
        id: 'sinai-borg-el-arab',
        name: 'Borg El Arab Intl',
        icao: 'HEBA',
        lat: 30.9078,
        lon: 29.7034,
        elevationFt: 177,
        runways: '14 / 32',
        ils: '111.30',
        towerUhf: '251.40',
        towerVhf: '119.10'
      },
      {
        id: 'sinai-cairo-intl',
        name: 'Cairo International',
        icao: 'HECA',
        lat: 30.14,
        lon: 31.4073,
        elevationFt: 382,
        runways: '05L/23R, 05C/23C, 05R/23L',
        ils: '108.70 / 108.90 / 109.50 / 109.90 / 110.30 / 110.90',
        towerUhf: '250.40',
        towerVhf: '118.10'
      },
      {
        id: 'sinai-cairo-west',
        name: 'Cairo West',
        icao: 'HECW',
        lat: 30.0953,
        lon: 30.9007,
        elevationFt: 574,
        runways: '16L/34R, 16R/34L',
        ils: '111.50',
        towerUhf: '250.45',
        towerVhf: '131.20'
      },
      {
        id: 'sinai-damascus-intl',
        name: 'Damascus International',
        icao: 'OSDI',
        lat: 33.4125,
        lon: 36.5007,
        elevationFt: 2020,
        runways: '05L/23R, 05R/23L',
        ils: '109.90 / 111.10',
        towerUhf: '226.10',
        towerVhf: '118.50'
      },
      {
        id: 'sinai-ein-shemer',
        name: 'Ein Shemer',
        icao: 'LLES',
        lat: 32.441,
        lon: 35.008,
        elevationFt: 95,
        runways: '10 / 28',
        towerUhf: '227.85',
        towerVhf: '124.55'
      },
      {
        id: 'sinai-el-minya',
        name: 'El Minya',
        icao: 'HEMN',
        lat: 28.0905,
        lon: 30.7387,
        elevationFt: 128,
        runways: '16 / 34',
        towerUhf: '251.45',
        towerVhf: '119.20'
      },
      {
        id: 'sinai-el-arish',
        name: 'El Arish',
        icao: 'HEAR',
        lat: 31.073,
        lon: 33.8319,
        elevationFt: 121,
        runways: '16 / 34',
        towerUhf: '251.05',
        towerVhf: '121.00'
      },
      {
        id: 'sinai-el-gora',
        name: 'El Gora',
        icao: 'HEGR',
        lat: 31.075,
        lon: 34.1361,
        elevationFt: 325,
        runways: '08 / 26',
        towerUhf: '251.15',
        towerVhf: '118.20'
      },
      {
        id: 'sinai-fayid',
        name: 'Fayid',
        icao: 'HE38',
        lat: 30.3292,
        lon: 32.2481,
        elevationFt: 105,
        runways: '10 / 28',
        ils: '110.15',
        towerUhf: '252.10',
        towerVhf: '119.70'
      },
      {
        id: 'sinai-gebel-el-basur',
        name: 'Gebel El Basur',
        lat: 30.5347,
        lon: 30.5611,
        elevationFt: 180,
        runways: '16 / 34',
        towerUhf: '251.50',
        towerVhf: '119.25'
      },
      {
        id: 'sinai-hatzerim',
        name: 'Hatzerim Airbase',
        icao: 'LLHB',
        lat: 31.2349,
        lon: 34.6799,
        elevationFt: 725,
        runways: '10L/28R, 10R/28L',
        ils: '111.30',
        towerUhf: '252.15',
        towerVhf: '119.75'
      },
      {
        id: 'sinai-hatzerim-heli',
        name: 'Hatzerim Heli Base',
        category: 'heliport',
        lat: 31.236,
        lon: 34.661,
        elevationFt: 720,
        runways: 'HELIPAD',
        towerUhf: '250.15',
        towerVhf: '118.15'
      },
      {
        id: 'sinai-hatzor',
        name: 'Hatzor',
        icao: 'LLHS',
        lat: 31.7557,
        lon: 34.7162,
        elevationFt: 148,
        runways: '11 / 29, 05 / 23',
        ils: '108.50',
        towerUhf: '250.60',
        towerVhf: '118.55'
      },
      {
        id: 'sinai-hurghada',
        name: 'Hurghada',
        icao: 'HEGN',
        lat: 27.1777,
        lon: 33.7964,
        elevationFt: 52,
        runways: '16L/34R, 16R/34L',
        ils: '110.30',
        towerUhf: '251.55',
        towerVhf: '119.60'
      },
      {
        id: 'sinai-inshas',
        name: 'Inshas Airbase',
        icao: 'HE12',
        lat: 30.3381,
        lon: 31.4528,
        elevationFt: 155,
        runways: '05 / 23, 17 / 35',
        ils: '111.35',
        towerUhf: '250.50',
        towerVhf: '118.40'
      },
      {
        id: 'sinai-jiyanklis',
        name: 'Jiyanklis New',
        icao: 'HEGS',
        lat: 30.8217,
        lon: 30.1931,
        elevationFt: 62,
        runways: '15 / 33',
        towerUhf: '251.60',
        towerVhf: '119.30'
      },
      {
        id: 'sinai-khalkhalah',
        name: 'Khalkhalah',
        icao: 'OS69',
        lat: 33.0614,
        lon: 36.5522,
        elevationFt: 2365,
        runways: '08 / 26',
        towerUhf: '227.90',
        towerVhf: '128.40'
      },
      {
        id: 'sinai-kibrit',
        name: 'Kibrit Air Base',
        icao: 'HE37',
        lat: 30.247,
        lon: 32.4926,
        elevationFt: 26,
        runways: '15 / 33',
        tacan: '55X',
        towerUhf: '250.10',
        towerVhf: '118.05'
      },
      {
        id: 'sinai-king-faisal',
        name: 'King Faisal Air Base',
        icao: 'OJHF',
        lat: 30.343,
        lon: 36.148,
        elevationFt: 2844,
        runways: '08 / 26',
        towerUhf: '227.95',
        towerVhf: '129.20'
      },
      {
        id: 'sinai-kom-awshim',
        name: 'Kom Awshim',
        icao: 'HE30',
        lat: 29.5541,
        lon: 30.8951,
        elevationFt: 164,
        runways: '15 / 33',
        towerUhf: '251.70',
        towerVhf: '119.40'
      },
      {
        id: 'sinai-megiddo',
        name: 'Megiddo',
        icao: 'LLMG',
        lat: 32.597,
        lon: 35.229,
        elevationFt: 200,
        runways: '09 / 27',
        towerUhf: '225.90',
        towerVhf: '123.00'
      },
      {
        id: 'sinai-mezzeh',
        name: 'Mezzeh',
        icao: 'OS67',
        lat: 33.4833,
        lon: 36.2333,
        elevationFt: 2407,
        runways: '06 / 24',
        towerUhf: '227.20',
        towerVhf: '126.00'
      },
      {
        id: 'sinai-nevatim',
        name: 'Nevatim Airbase',
        icao: 'LLNV',
        lat: 31.207,
        lon: 34.9895,
        elevationFt: 1329,
        runways: '08L/26R, 08R/26L',
        ils: '108.30 / 111.50',
        towerUhf: '252.20',
        towerVhf: '132.40'
      },
      {
        id: 'sinai-ovda',
        name: 'Ovda Air Base',
        icao: 'LLOV',
        lat: 29.9496,
        lon: 34.9371,
        elevationFt: 1492,
        runways: '03L/21R, 03R/21L',
        ils: '109.70',
        towerUhf: '250.05',
        towerVhf: '129.90'
      },
      {
        id: 'sinai-palmachim',
        name: 'Palmachim Airbase',
        icao: 'LL59',
        lat: 31.898,
        lon: 34.691,
        elevationFt: 33,
        runways: '03 / 21',
        towerUhf: '250.65',
        towerVhf: '118.60'
      },
      {
        id: 'sinai-quwaysina',
        name: 'Quwaysina',
        icao: 'HE42',
        lat: 30.5794,
        lon: 31.1289,
        elevationFt: 43,
        runways: '16 / 34',
        towerUhf: '251.95',
        towerVhf: '119.55'
      },
      {
        id: 'sinai-beirut-rafic-hariri',
        name: 'Beirut-Rafic Hariri Intl',
        icao: 'OLBA',
        lat: 33.8211,
        lon: 35.4883,
        elevationFt: 87,
        runways: '03/21, 16/34, 17/35',
        towerUhf: '254.00',
        towerVhf: '118.90'
      },
      {
        id: 'sinai-ramat-david',
        name: 'Ramat David Airbase',
        icao: 'LLRD',
        lat: 32.6659,
        lon: 35.1858,
        elevationFt: 185,
        runways: '09/27, 15/33, 11/29',
        towerUhf: '251.10',
        towerVhf: '118.00'
      },
      {
        id: 'sinai-ramon',
        name: 'Ramon Airbase',
        icao: 'LLRM',
        lat: 30.7715,
        lon: 34.6497,
        elevationFt: 2126,
        runways: '07L/25R, 07R/25L',
        ils: '110.70',
        towerUhf: '252.25',
        towerVhf: '119.80'
      },
      {
        id: 'sinai-ramon-intl',
        name: 'Ramon International',
        icao: 'LLER',
        lat: 29.7086,
        lon: 35.0089,
        elevationFt: 288,
        runways: '01 / 19',
        ils: '110.50',
        towerUhf: '251.75',
        towerVhf: '119.00'
      },
      {
        id: 'sinai-sde-dov',
        name: 'Sde Dov',
        icao: 'LLSD',
        lat: 32.111,
        lon: 34.779,
        elevationFt: 43,
        runways: '03 / 21',
        towerUhf: '250.70',
        towerVhf: '118.65'
      },
      {
        id: 'sinai-sharm',
        name: 'Sharm El Sheikh',
        icao: 'HESH',
        lat: 27.9904,
        lon: 34.4054,
        elevationFt: 143,
        runways: '04L/22R, 04R/22L',
        ils: '109.50',
        towerUhf: '251.80',
        towerVhf: '118.90'
      },
      {
        id: 'sinai-st-catherine',
        name: 'St Catherine',
        icao: 'HESC',
        lat: 28.6853,
        lon: 34.0625,
        elevationFt: 4367,
        runways: '17 / 35',
        towerUhf: '250.85',
        towerVhf: '124.50'
      },
      {
        id: 'sinai-taba',
        name: 'Taba International',
        icao: 'HETB',
        lat: 29.6034,
        lon: 34.7941,
        elevationFt: 2415,
        runways: '04 / 22',
        ils: '109.50',
        towerUhf: '227.15',
        towerVhf: '121.90'
      },
      {
        id: 'sinai-tabuk',
        name: 'Tabuk Regional',
        icao: 'OETB',
        lat: 28.3632,
        lon: 36.6141,
        elevationFt: 2551,
        runways: '06 / 24, 15 / 33',
        ils: '109.50 / 111.90',
        towerUhf: '229.40',
        towerVhf: '125.90'
      },
      {
        id: 'sinai-tabuk-heli',
        name: 'Tabuk Heli Base',
        category: 'heliport',
        lat: 28.368,
        lon: 36.605,
        elevationFt: 2545,
        runways: 'HELIPAD',
        towerUhf: '228.00',
        towerVhf: '129.25'
      },
      {
        id: 'sinai-tel-nof',
        name: 'Tel Nof',
        icao: 'LLEK',
        lat: 31.8347,
        lon: 34.8165,
        elevationFt: 194,
        runways: '15L/33R, 15R/33L',
        tacan: '87X',
        ils: '109.10',
        towerUhf: '250.75',
        towerVhf: '118.70'
      },
      {
        id: 'sinai-wadi-abu-rish',
        name: 'Wadi Abu Rish',
        lat: 28.9562,
        lon: 31.6935,
        elevationFt: 984,
        runways: '12 / 30',
        ils: '110.60',
        towerUhf: '251.85',
        towerVhf: '119.45'
      },
      {
        id: 'sinai-wadi-al-jandali',
        name: 'Wadi Al Jandali',
        lat: 30.0909,
        lon: 31.839,
        elevationFt: 730,
        runways: '16 / 34',
        ils: '109.70',
        towerUhf: '250.20',
        towerVhf: '118.90'
      },
      {
        id: 'sinai-wadi-abu-shihat',
        name: 'Wadi Abu Shihat',
        icao: 'HE26',
        lat: 26.5564,
        lon: 33.1211,
        elevationFt: 1640,
        runways: '11 / 29',
        towerUhf: '251.90',
        towerVhf: '119.50'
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
