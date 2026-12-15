import { CornerZoneSpec, PitLaneNode, TrackAnchorMarker, VenueArchetype } from '../track/TrackDesign';

export interface AuthoredCircuitBlueprint {
  circuitId: string;
  venueType: VenueArchetype;
  sectorSplitsT: [number, number];
  pitSide: -1 | 1;
  baseHalfWidthM: number;
  corners: CornerZoneSpec[];
  pitPath: PitLaneNode[];
  anchors: TrackAnchorMarker[];
  overtakingArcsT: [number, number][];
}

function stdPitPath(pitSide: -1 | 1, widthScale = 1.0, limit = 80): PitLaneNode[] {
  const lat = pitSide * (widthScale < 0.9 ? 11.2 : 14.0);
  return [
    { sRatio: 0.912, lateralOffsetM: pitSide * 5.2, widthM: 4.5 * widthScale, speedLimitKmh: limit },
    { sRatio: 0.942, lateralOffsetM: lat, widthM: 5.2 * widthScale, speedLimitKmh: limit },
    { sRatio: 0.985, lateralOffsetM: lat + pitSide * 1.1, widthM: 6.2 * widthScale, speedLimitKmh: limit, isBox: true },
    { sRatio: 0.028, lateralOffsetM: lat, widthM: 5.0 * widthScale, speedLimitKmh: limit },
    { sRatio: 0.058, lateralOffsetM: pitSide * 5.2, widthM: 4.4 * widthScale, speedLimitKmh: limit },
  ];
}

export const EXTRA_AUTHORED_BLUEPRINTS: Record<string, AuthoredCircuitBlueprint> = {
  // 1. Monza (it-1922) — Temple of Speed
  'it-1922': {
    circuitId: 'it-1922',
    venueType: 'permanent_high_speed',
    sectorSplitsT: [0.33, 0.68],
    pitSide: 1,
    baseHalfWidthM: 7.45,
    overtakingArcsT: [
      [0.92, 0.12], // Main Rettifilo Straight
      [0.52, 0.66], // Serraglio / Ascari approach
    ],
    corners: [
      { id: 'T1_2_RETTIFILO', name: 'Variante del Rettifilo', startT: 0.13, apexT: 0.155, endT: 0.185, direction: 1, targetEntryKmh: 344, targetApexKmh: 66, targetExitKmh: 158, brakingDistM: 138, halfWidthLeftM: 8.6, halfWidthRightM: 7.8, camberRad: -0.025, insideCurb: 'sausage', exitCurb: 'combo', runoffType: 'asphalt', runoffWidthM: 7.5, barrierType: 'tecpro', barrierOffsetM: 16.0, overtakingZone: true },
      { id: 'T3_CURVA_GRANDE', name: 'Curva Grande', startT: 0.21, apexT: 0.26, endT: 0.31, direction: 1, targetEntryKmh: 302, targetApexKmh: 288, targetExitKmh: 316, brakingDistM: 0, halfWidthLeftM: 7.9, halfWidthRightM: 7.6, camberRad: -0.055, insideCurb: 'painted', exitCurb: 'negative_exit', runoffType: 'gravel', runoffWidthM: 7.2, barrierType: 'armco', barrierOffsetM: 15.8 },
      { id: 'T4_5_ROGGIA', name: 'Variante della Roggia', startT: 0.34, apexT: 0.365, endT: 0.395, direction: -1, targetEntryKmh: 332, targetApexKmh: 94, targetExitKmh: 184, brakingDistM: 126, halfWidthLeftM: 7.7, halfWidthRightM: 8.1, camberRad: 0.022, insideCurb: 'sausage', exitCurb: 'bevelled', runoffType: 'gravel', runoffWidthM: 7.4, barrierType: 'tecpro', barrierOffsetM: 15.8, overtakingZone: true },
      { id: 'T6_LESMO_1', name: 'Curva di Lesmo 1', startT: 0.425, apexT: 0.448, endT: 0.472, direction: 1, targetEntryKmh: 268, targetApexKmh: 168, targetExitKmh: 224, brakingDistM: 76, camberRad: -0.052, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'gravel', runoffWidthM: 6.4, barrierType: 'armco', barrierOffsetM: 14.8 },
      { id: 'T7_LESMO_2', name: 'Curva di Lesmo 2', startT: 0.488, apexT: 0.512, endT: 0.538, direction: 1, targetEntryKmh: 256, targetApexKmh: 148, targetExitKmh: 214, brakingDistM: 82, camberRad: -0.048, insideCurb: 'bevelled', exitCurb: 'negative_exit', runoffType: 'gravel', runoffWidthM: 6.6, barrierType: 'armco', barrierOffsetM: 14.8 },
      { id: 'T8_10_ASCARI', name: 'Variante Ascari', startT: 0.68, apexT: 0.71, endT: 0.75, direction: -1, targetEntryKmh: 334, targetApexKmh: 162, targetExitKmh: 248, brakingDistM: 108, halfWidthLeftM: 8.0, halfWidthRightM: 8.2, camberRad: 0.038, insideCurb: 'combo', exitCurb: 'negative_exit', runoffType: 'gravel', runoffWidthM: 7.8, barrierType: 'tecpro', barrierOffsetM: 16.2 },
      { id: 'T11_PARABOLICA', name: 'Curva Alboreto (Parabolica)', startT: 0.84, apexT: 0.885, endT: 0.93, direction: 1, targetEntryKmh: 338, targetApexKmh: 184, targetExitKmh: 268, brakingDistM: 106, halfWidthLeftM: 8.2, halfWidthRightM: 7.6, camberRad: -0.062, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 8.4, barrierType: 'tecpro', barrierOffsetM: 16.8 },
    ],
    pitPath: stdPitPath(1),
    anchors: [
      { t: 0.06, type: 'drs_board', side: -1, label: 'Rettifilo DRS' },
      { t: 0.105, type: 'braking_board', side: -1, label: '150m T1', distanceM: 150 },
      { t: 0.115, type: 'braking_board', side: -1, label: '100m T1', distanceM: 100 },
      { t: 0.123, type: 'braking_board', side: -1, label: '50m T1', distanceM: 50 },
      { t: 0.325, type: 'braking_board', side: 1, label: '100m Roggia', distanceM: 100 },
      { t: 0.658, type: 'braking_board', side: 1, label: '100m Ascari', distanceM: 100 },
      { t: 0.822, type: 'braking_board', side: -1, label: '100m Parabolica', distanceM: 100 },
      { t: 0.96, type: 'grandstand', side: -1, label: 'Autodromo Centrale Grandstand' },
      { t: 0.885, type: 'landmark', side: -1, label: 'Royal Park Archway' },
    ],
  },

  // 2. Silverstone (gb-1948) — Home of British Motorsport
  'gb-1948': {
    circuitId: 'gb-1948',
    venueType: 'permanent_high_speed',
    sectorSplitsT: [0.29, 0.66],
    pitSide: 1,
    baseHalfWidthM: 7.6,
    overtakingArcsT: [
      [0.24, 0.34], // Wellington Straight
      [0.58, 0.72], // Hangar Straight
    ],
    corners: [
      { id: 'T1_ABBEY', name: 'Abbey', startT: 0.05, apexT: 0.072, endT: 0.098, direction: 1, targetEntryKmh: 308, targetApexKmh: 256, targetExitKmh: 280, brakingDistM: 0, camberRad: -0.042, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 7.8, barrierType: 'tecpro', barrierOffsetM: 16.0 },
      { id: 'T3_VILLAGE_LOOP', name: 'Village & The Loop', startT: 0.135, apexT: 0.175, endT: 0.22, direction: 1, targetEntryKmh: 288, targetApexKmh: 84, targetExitKmh: 162, brakingDistM: 118, halfWidthLeftM: 8.4, halfWidthRightM: 7.6, camberRad: -0.032, insideCurb: 'bevelled', exitCurb: 'combo', runoffType: 'asphalt', runoffWidthM: 7.4, barrierType: 'tecpro', barrierOffsetM: 15.8, overtakingZone: true },
      { id: 'T6_BROOKLANDS_LUFFIELD', name: 'Brooklands & Luffield', startT: 0.32, apexT: 0.365, endT: 0.42, direction: -1, targetEntryKmh: 318, targetApexKmh: 112, targetExitKmh: 178, brakingDistM: 112, halfWidthLeftM: 7.8, halfWidthRightM: 8.5, camberRad: 0.044, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'gravel', runoffWidthM: 7.4, barrierType: 'tecpro', barrierOffsetM: 16.0, overtakingZone: true },
      { id: 'T9_COPSE', name: 'Copse', startT: 0.47, apexT: 0.495, endT: 0.525, direction: 1, targetEntryKmh: 308, targetApexKmh: 264, targetExitKmh: 294, brakingDistM: 0, halfWidthLeftM: 8.2, halfWidthRightM: 7.8, camberRad: -0.056, insideCurb: 'combo', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 8.6, barrierType: 'tecpro', barrierOffsetM: 16.8 },
      { id: 'T10_14_MAGGOTTS_BECKETTS', name: 'Maggotts – Becketts – Chapel', startT: 0.545, apexT: 0.59, endT: 0.64, direction: -1, targetEntryKmh: 312, targetApexKmh: 196, targetExitKmh: 248, brakingDistM: 64, halfWidthLeftM: 8.2, halfWidthRightM: 8.2, camberRad: 0.052, insideCurb: 'bevelled', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 8.2, barrierType: 'armco', barrierOffsetM: 16.4 },
      { id: 'T15_STOWE', name: 'Stowe', startT: 0.72, apexT: 0.75, endT: 0.785, direction: 1, targetEntryKmh: 328, targetApexKmh: 194, targetExitKmh: 246, brakingDistM: 94, camberRad: -0.048, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'gravel', runoffWidthM: 7.8, barrierType: 'tecpro', barrierOffsetM: 16.4, overtakingZone: true },
      { id: 'T16_18_CLUB', name: 'Vale & Club', startT: 0.85, apexT: 0.895, endT: 0.94, direction: -1, targetEntryKmh: 302, targetApexKmh: 98, targetExitKmh: 174, brakingDistM: 112, halfWidthLeftM: 8.4, halfWidthRightM: 7.9, camberRad: 0.036, insideCurb: 'sausage', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 7.4, barrierType: 'tecpro', barrierOffsetM: 16.0 },
    ],
    pitPath: stdPitPath(1),
    anchors: [
      { t: 0.118, type: 'braking_board', side: -1, label: '100m Village', distanceM: 100 },
      { t: 0.295, type: 'drs_board', side: 1, label: 'Wellington DRS' },
      { t: 0.308, type: 'braking_board', side: 1, label: '100m Brooklands', distanceM: 100 },
      { t: 0.65, type: 'drs_board', side: -1, label: 'Hangar Straight DRS' },
      { t: 0.702, type: 'braking_board', side: -1, label: '100m Stowe', distanceM: 100 },
      { t: 0.832, type: 'braking_board', side: 1, label: '100m Vale', distanceM: 100 },
      { t: 0.96, type: 'landmark', side: 1, label: 'Silverstone Aero Hangars' },
      { t: 0.985, type: 'grandstand', side: -1, label: 'International Pit Wing' },
    ],
  },

  // 3. Suzuka (jp-1962) — Figure-8 Driver's Track
  'jp-1962': {
    circuitId: 'jp-1962',
    venueType: 'technical_parkland',
    sectorSplitsT: [0.33, 0.68],
    pitSide: -1,
    baseHalfWidthM: 7.2,
    overtakingArcsT: [
      [0.91, 0.05],
      [0.72, 0.82],
    ],
    corners: [
      { id: 'T1_2_FIRST_CURVE', name: 'Turn 1–2', startT: 0.06, apexT: 0.088, endT: 0.12, direction: 1, targetEntryKmh: 312, targetApexKmh: 168, targetExitKmh: 218, brakingDistM: 88, camberRad: -0.052, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'gravel', runoffWidthM: 7.4, barrierType: 'tecpro', barrierOffsetM: 15.8 },
      { id: 'T3_6_ESSES', name: 'S Curves', startT: 0.135, apexT: 0.185, endT: 0.24, direction: -1, targetEntryKmh: 245, targetApexKmh: 184, targetExitKmh: 222, brakingDistM: 0, camberRad: 0.048, insideCurb: 'bevelled', exitCurb: 'positive_apex', runoffType: 'gravel', runoffWidthM: 6.4, barrierType: 'armco', barrierOffsetM: 14.8 },
      { id: 'T8_9_DEGNER', name: 'Degner 1 & 2', startT: 0.34, apexT: 0.375, endT: 0.415, direction: 1, targetEntryKmh: 288, targetApexKmh: 132, targetExitKmh: 186, brakingDistM: 92, camberRad: -0.045, insideCurb: 'bevelled', exitCurb: 'negative_exit', runoffType: 'gravel', runoffWidthM: 6.8, barrierType: 'tecpro', barrierOffsetM: 15.0 },
      { id: 'T11_HAIRPIN', name: 'Suzuka Hairpin', startT: 0.475, apexT: 0.505, endT: 0.538, direction: -1, targetEntryKmh: 254, targetApexKmh: 62, targetExitKmh: 134, brakingDistM: 110, halfWidthLeftM: 7.8, halfWidthRightM: 8.2, camberRad: 0.032, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'gravel', runoffWidthM: 7.2, barrierType: 'tecpro', barrierOffsetM: 15.6, overtakingZone: true },
      { id: 'T13_14_SPOON', name: 'Spoon Curve', startT: 0.62, apexT: 0.665, endT: 0.71, direction: -1, targetEntryKmh: 292, targetApexKmh: 138, targetExitKmh: 204, brakingDistM: 96, camberRad: 0.058, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'gravel', runoffWidthM: 7.6, barrierType: 'armco', barrierOffsetM: 15.6 },
      { id: 'T15_130R', name: '130R', startT: 0.805, apexT: 0.83, endT: 0.855, direction: -1, targetEntryKmh: 326, targetApexKmh: 298, targetExitKmh: 314, brakingDistM: 0, camberRad: 0.064, insideCurb: 'combo', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 8.4, barrierType: 'tecpro', barrierOffsetM: 16.4 },
      { id: 'T16_CASIO', name: 'Casio Triangle Chicane', startT: 0.878, apexT: 0.905, endT: 0.935, direction: 1, targetEntryKmh: 322, targetApexKmh: 76, targetExitKmh: 148, brakingDistM: 132, halfWidthLeftM: 8.4, halfWidthRightM: 7.6, camberRad: -0.024, insideCurb: 'sausage', exitCurb: 'combo', runoffType: 'asphalt', runoffWidthM: 7.2, barrierType: 'tecpro', barrierOffsetM: 15.6, overtakingZone: true },
    ],
    pitPath: stdPitPath(-1),
    anchors: [
      { t: 0.045, type: 'braking_board', side: -1, label: '100m T1', distanceM: 100 },
      { t: 0.325, type: 'braking_board', side: -1, label: '100m Degner', distanceM: 100 },
      { t: 0.455, type: 'braking_board', side: 1, label: '100m Hairpin', distanceM: 100 },
      { t: 0.56, type: 'landmark', side: 1, label: 'Suzuka Ferris Wheel' },
      { t: 0.86, type: 'braking_board', side: -1, label: '150m Casio', distanceM: 150 },
      { t: 0.868, type: 'braking_board', side: -1, label: '100m Casio', distanceM: 100 },
      { t: 0.96, type: 'drs_board', side: 1, label: 'Pit Straight DRS' },
    ],
  },

  // 4. Interlagos (br-1940) — Counter-clockwise Elevation Rollercoaster
  'br-1940': {
    circuitId: 'br-1940',
    venueType: 'technical_parkland',
    sectorSplitsT: [0.3, 0.71],
    pitSide: -1,
    baseHalfWidthM: 7.3,
    overtakingArcsT: [
      [0.88, 0.04],
      [0.16, 0.25],
    ],
    corners: [
      { id: 'T1_2_SENNA_S', name: 'Senna S', startT: 0.045, apexT: 0.072, endT: 0.105, direction: -1, targetEntryKmh: 322, targetApexKmh: 106, targetExitKmh: 184, brakingDistM: 118, halfWidthLeftM: 8.2, halfWidthRightM: 8.4, camberRad: 0.056, insideCurb: 'bevelled', exitCurb: 'positive_apex', runoffType: 'asphalt', runoffWidthM: 7.4, barrierType: 'tecpro', barrierOffsetM: 15.8, overtakingZone: true },
      { id: 'T4_DESCIDA_LAGO', name: 'Descida do Lago', startT: 0.24, apexT: 0.268, endT: 0.30, direction: -1, targetEntryKmh: 316, targetApexKmh: 138, targetExitKmh: 204, brakingDistM: 104, camberRad: 0.045, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'gravel', runoffWidthM: 7.2, barrierType: 'tecpro', barrierOffsetM: 15.8, overtakingZone: true },
      { id: 'T6_FERRADURA', name: 'Ferradura', startT: 0.37, apexT: 0.405, endT: 0.44, direction: 1, targetEntryKmh: 256, targetApexKmh: 166, targetExitKmh: 212, brakingDistM: 58, camberRad: -0.052, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 6.4, barrierType: 'armco', barrierOffsetM: 14.6 },
      { id: 'T8_PINHEIRINHO', name: 'Pinheirinho', startT: 0.51, apexT: 0.54, endT: 0.575, direction: -1, targetEntryKmh: 218, targetApexKmh: 94, targetExitKmh: 158, brakingDistM: 88, camberRad: 0.036, insideCurb: 'bevelled', exitCurb: 'negative_exit', runoffType: 'gravel', runoffWidthM: 6.4, barrierType: 'armco', barrierOffsetM: 14.4 },
      { id: 'T10_BICO_PATO', name: 'Bico de Pato', startT: 0.62, apexT: 0.65, endT: 0.68, direction: 1, targetEntryKmh: 222, targetApexKmh: 84, targetExitKmh: 162, brakingDistM: 92, camberRad: -0.032, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 6.2, barrierType: 'armco', barrierOffsetM: 14.2 },
      { id: 'T12_JUNCAO', name: 'Junção', startT: 0.745, apexT: 0.775, endT: 0.808, direction: -1, targetEntryKmh: 274, targetApexKmh: 98, targetExitKmh: 178, brakingDistM: 106, camberRad: 0.048, insideCurb: 'combo', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 6.8, barrierType: 'tecpro', barrierOffsetM: 15.0 },
    ],
    pitPath: stdPitPath(-1),
    anchors: [
      { t: 0.028, type: 'braking_board', side: 1, label: '100m Senna S', distanceM: 100 },
      { t: 0.222, type: 'braking_board', side: 1, label: '100m Lago', distanceM: 100 },
      { t: 0.728, type: 'braking_board', side: 1, label: '100m Juncao', distanceM: 100 },
      { t: 0.89, type: 'drs_board', side: 1, label: 'Subida DRS' },
      { t: 0.41, type: 'landmark', side: 1, label: 'Interlagos Control Tower' },
      { t: 0.96, type: 'grandstand', side: 1, label: 'Interlagos Main Stand' },
    ],
  },

  // 5. Zandvoort (nl-1948) — Banked Coastal Dune Bowls
  'nl-1948': {
    circuitId: 'nl-1948',
    venueType: 'technical_parkland',
    sectorSplitsT: [0.32, 0.67],
    pitSide: 1,
    baseHalfWidthM: 6.85,
    overtakingArcsT: [
      [0.88, 0.04],
    ],
    corners: [
      { id: 'T1_TARZAN', name: 'Tarzanbocht', startT: 0.048, apexT: 0.08, endT: 0.115, direction: 1, targetEntryKmh: 318, targetApexKmh: 88, targetExitKmh: 168, brakingDistM: 118, halfWidthLeftM: 8.2, halfWidthRightM: 7.4, camberRad: -0.072, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'gravel', runoffWidthM: 6.8, barrierType: 'tecpro', barrierOffsetM: 15.4, overtakingZone: true },
      { id: 'T3_HUGENHOLTZ', name: 'Hugenholtz Bowl', startT: 0.165, apexT: 0.195, endT: 0.228, direction: -1, targetEntryKmh: 224, targetApexKmh: 118, targetExitKmh: 184, brakingDistM: 68, camberRad: 0.135, insideCurb: 'bevelled', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 5.8, barrierType: 'safer', barrierOffsetM: 13.6 },
      { id: 'T7_SCHEIVLAK', name: 'Scheivlak', startT: 0.365, apexT: 0.402, endT: 0.44, direction: 1, targetEntryKmh: 274, targetApexKmh: 214, targetExitKmh: 242, brakingDistM: 42, camberRad: -0.075, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'gravel', runoffWidthM: 6.6, barrierType: 'armco', barrierOffsetM: 14.6 },
      { id: 'T9_MASTERS', name: 'Mastersbocht', startT: 0.51, apexT: 0.545, endT: 0.585, direction: 1, targetEntryKmh: 272, targetApexKmh: 136, targetExitKmh: 192, brakingDistM: 86, camberRad: -0.055, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'gravel', runoffWidthM: 6.4, barrierType: 'armco', barrierOffsetM: 14.4 },
      { id: 'T11_12_CHICANE', name: 'Hans Ernst Chicane', startT: 0.69, apexT: 0.725, endT: 0.76, direction: -1, targetEntryKmh: 262, targetApexKmh: 86, targetExitKmh: 158, brakingDistM: 102, camberRad: 0.032, insideCurb: 'sausage', exitCurb: 'combo', runoffType: 'gravel', runoffWidthM: 6.2, barrierType: 'tecpro', barrierOffsetM: 14.4 },
      { id: 'T14_LUYENDYK', name: 'Arie Luyendyk Banking', startT: 0.825, apexT: 0.87, endT: 0.915, direction: 1, targetEntryKmh: 282, targetApexKmh: 264, targetExitKmh: 294, brakingDistM: 0, camberRad: -0.14, insideCurb: 'painted', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 5.5, barrierType: 'safer', barrierOffsetM: 13.8 },
    ],
    pitPath: stdPitPath(1, 0.92),
    anchors: [
      { t: 0.032, type: 'braking_board', side: -1, label: '100m Tarzan', distanceM: 100 },
      { t: 0.195, type: 'marshal_post', side: -1, label: 'MP Hugenholtz Bowl' },
      { t: 0.4, type: 'landmark', side: -1, label: 'North Sea Coastal Dunes' },
      { t: 0.672, type: 'braking_board', side: 1, label: '100m Chicane', distanceM: 100 },
      { t: 0.865, type: 'drs_board', side: -1, label: 'Luyendyk Banked DRS' },
    ],
  },

  // 6. Red Bull Ring (at-1969) — Styrian Alpine Blast
  'at-1969': {
    circuitId: 'at-1969',
    venueType: 'permanent_high_speed',
    sectorSplitsT: [0.3, 0.67],
    pitSide: 1,
    baseHalfWidthM: 7.5,
    overtakingArcsT: [
      [0.9, 0.04],
      [0.08, 0.24],
      [0.27, 0.37],
    ],
    corners: [
      { id: 'T1_LAUDA', name: 'Niki Lauda Kurve', startT: 0.045, apexT: 0.072, endT: 0.102, direction: 1, targetEntryKmh: 312, targetApexKmh: 108, targetExitKmh: 192, brakingDistM: 112, halfWidthLeftM: 8.4, halfWidthRightM: 7.6, camberRad: -0.044, insideCurb: 'sausage', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 7.4, barrierType: 'tecpro', barrierOffsetM: 15.8, overtakingZone: true },
      { id: 'T3_REMUS', name: 'Remus Hairpin', startT: 0.22, apexT: 0.252, endT: 0.285, direction: 1, targetEntryKmh: 326, targetApexKmh: 66, targetExitKmh: 154, brakingDistM: 128, halfWidthLeftM: 8.6, halfWidthRightM: 7.6, camberRad: -0.032, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 7.6, barrierType: 'tecpro', barrierOffsetM: 16.0, overtakingZone: true },
      { id: 'T4_SCHLOSSGOLD', name: 'Schlossgold', startT: 0.37, apexT: 0.398, endT: 0.43, direction: 1, targetEntryKmh: 316, targetApexKmh: 94, targetExitKmh: 178, brakingDistM: 118, camberRad: -0.048, insideCurb: 'bevelled', exitCurb: 'negative_exit', runoffType: 'gravel', runoffWidthM: 7.6, barrierType: 'tecpro', barrierOffsetM: 16.0, overtakingZone: true },
      { id: 'T6_RAUCH', name: 'Rauch', startT: 0.54, apexT: 0.575, endT: 0.61, direction: -1, targetEntryKmh: 282, targetApexKmh: 184, targetExitKmh: 234, brakingDistM: 68, camberRad: 0.055, insideCurb: 'bevelled', exitCurb: 'negative_exit', runoffType: 'gravel', runoffWidthM: 7.2, barrierType: 'armco', barrierOffsetM: 15.4 },
      { id: 'T9_RINDT', name: 'Rindt & Red Bull Mobile', startT: 0.78, apexT: 0.835, endT: 0.89, direction: 1, targetEntryKmh: 288, targetApexKmh: 196, targetExitKmh: 254, brakingDistM: 54, camberRad: -0.056, insideCurb: 'positive_apex', exitCurb: 'sausage', runoffType: 'asphalt', runoffWidthM: 7.8, barrierType: 'tecpro', barrierOffsetM: 16.2 },
    ],
    pitPath: stdPitPath(1),
    anchors: [
      { t: 0.03, type: 'braking_board', side: -1, label: '100m T1', distanceM: 100 },
      { t: 0.205, type: 'braking_board', side: -1, label: '100m Remus', distanceM: 100 },
      { t: 0.355, type: 'braking_board', side: -1, label: '100m Schlossgold', distanceM: 100 },
      { t: 0.48, type: 'landmark', side: 1, label: 'Styrian Alpine Spire' },
      { t: 0.94, type: 'drs_board', side: -1, label: 'Pit Straight DRS' },
    ],
  },

  // 7. COTA (us-2012) — Austin Esses & Big Red Hill
  'us-2012': {
    circuitId: 'us-2012',
    venueType: 'technical_parkland',
    sectorSplitsT: [0.31, 0.69],
    pitSide: 1,
    baseHalfWidthM: 7.6,
    overtakingArcsT: [
      [0.9, 0.04],
      [0.44, 0.56],
    ],
    corners: [
      { id: 'T1_BIG_RED', name: 'Turn 1 Big Red', startT: 0.045, apexT: 0.072, endT: 0.105, direction: -1, targetEntryKmh: 316, targetApexKmh: 76, targetExitKmh: 162, brakingDistM: 118, halfWidthLeftM: 8.2, halfWidthRightM: 9.2, camberRad: 0.052, insideCurb: 'bevelled', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 7.8, barrierType: 'tecpro', barrierOffsetM: 16.8, overtakingZone: true },
      { id: 'T3_6_ESSES', name: 'Maggotts-Style Esses', startT: 0.13, apexT: 0.21, endT: 0.30, direction: 1, targetEntryKmh: 282, targetApexKmh: 186, targetExitKmh: 214, brakingDistM: 48, camberRad: -0.046, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 7.2, barrierType: 'armco', barrierOffsetM: 15.6 },
      { id: 'T11_HAIRPIN', name: 'Back Straight Hairpin', startT: 0.39, apexT: 0.422, endT: 0.455, direction: -1, targetEntryKmh: 244, targetApexKmh: 62, targetExitKmh: 146, brakingDistM: 108, camberRad: 0.028, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 7.4, barrierType: 'tecpro', barrierOffsetM: 15.8 },
      { id: 'T12_HAIRPIN', name: 'T12 Heavy Braking', startT: 0.555, apexT: 0.585, endT: 0.618, direction: -1, targetEntryKmh: 332, targetApexKmh: 72, targetExitKmh: 152, brakingDistM: 132, halfWidthLeftM: 8.2, halfWidthRightM: 8.8, camberRad: 0.032, insideCurb: 'bevelled', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 8.0, barrierType: 'tecpro', barrierOffsetM: 16.4, overtakingZone: true },
      { id: 'T16_18_CAROUSEL', name: 'Multi-Apex Carousel', startT: 0.72, apexT: 0.775, endT: 0.83, direction: 1, targetEntryKmh: 266, targetApexKmh: 164, targetExitKmh: 218, brakingDistM: 68, camberRad: -0.052, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 7.2, barrierType: 'tecpro', barrierOffsetM: 15.6 },
      { id: 'T20_FINAL', name: 'Final Corner', startT: 0.885, apexT: 0.915, endT: 0.945, direction: -1, targetEntryKmh: 274, targetApexKmh: 92, targetExitKmh: 174, brakingDistM: 102, camberRad: 0.035, insideCurb: 'sausage', exitCurb: 'combo', runoffType: 'asphalt', runoffWidthM: 7.0, barrierType: 'tecpro', barrierOffsetM: 15.4 },
    ],
    pitPath: stdPitPath(1),
    anchors: [
      { t: 0.03, type: 'braking_board', side: 1, label: '100m T1 Hill', distanceM: 100 },
      { t: 0.5, type: 'drs_board', side: 1, label: 'COTA Back Straight DRS' },
      { t: 0.54, type: 'braking_board', side: 1, label: '150m T12', distanceM: 150 },
      { t: 0.74, type: 'landmark', side: 1, label: 'COTA Observation Tower' },
      { t: 0.97, type: 'grandstand', side: -1, label: 'Austin Main Grandstand' },
    ],
  },

  // 8. Marina Bay (sg-2008) — Singapore Night Street Spectacle
  'sg-2008': {
    circuitId: 'sg-2008',
    venueType: 'street_circuit',
    sectorSplitsT: [0.34, 0.7],
    pitSide: -1,
    baseHalfWidthM: 6.1,
    overtakingArcsT: [
      [0.14, 0.24],
      [0.88, 0.03],
    ],
    corners: [
      { id: 'T1_3_SHEARES', name: 'Sheares Complex', startT: 0.05, apexT: 0.08, endT: 0.115, direction: -1, targetEntryKmh: 298, targetApexKmh: 92, targetExitKmh: 164, brakingDistM: 112, halfWidthLeftM: 6.4, halfWidthRightM: 6.7, camberRad: 0.022, insideCurb: 'sausage', exitCurb: 'bevelled', runoffType: 'street_apron', runoffWidthM: 2.0, barrierType: 'tecpro', barrierOffsetM: 9.2, overtakingZone: true },
      { id: 'T7_MEMORIAL', name: 'Memorial', startT: 0.245, apexT: 0.275, endT: 0.305, direction: -1, targetEntryKmh: 304, targetApexKmh: 96, targetExitKmh: 168, brakingDistM: 116, camberRad: 0.025, insideCurb: 'bevelled', exitCurb: 'painted', runoffType: 'street_apron', runoffWidthM: 2.1, barrierType: 'tecpro', barrierOffsetM: 9.2, overtakingZone: true },
      { id: 'T10_SLING', name: 'Singapore Sling', startT: 0.39, apexT: 0.425, endT: 0.46, direction: 1, targetEntryKmh: 244, targetApexKmh: 118, targetExitKmh: 172, brakingDistM: 84, camberRad: -0.024, insideCurb: 'bevelled', exitCurb: 'painted', runoffType: 'street_apron', runoffWidthM: 1.8, barrierType: 'concrete_wall', barrierOffsetM: 8.6 },
      { id: 'T13_ANDERSON_BRIDGE', name: 'Anderson Hairpin', startT: 0.54, apexT: 0.57, endT: 0.605, direction: -1, targetEntryKmh: 256, targetApexKmh: 64, targetExitKmh: 148, brakingDistM: 108, camberRad: 0.02, insideCurb: 'positive_apex', exitCurb: 'painted', runoffType: 'street_apron', runoffWidthM: 1.9, barrierType: 'tecpro', barrierOffsetM: 8.8 },
      { id: 'T16_17_PROMENADE', name: 'Promenade Complex', startT: 0.72, apexT: 0.76, endT: 0.8, direction: 1, targetEntryKmh: 274, targetApexKmh: 128, targetExitKmh: 194, brakingDistM: 86, camberRad: -0.028, insideCurb: 'combo', exitCurb: 'painted', runoffType: 'street_apron', runoffWidthM: 1.8, barrierType: 'concrete_wall', barrierOffsetM: 8.6 },
    ],
    pitPath: stdPitPath(-1, 0.88),
    anchors: [
      { t: 0.036, type: 'braking_board', side: 1, label: '100m Sheares', distanceM: 100 },
      { t: 0.23, type: 'braking_board', side: 1, label: '100m Memorial', distanceM: 100 },
      { t: 0.82, type: 'landmark', side: 1, label: 'Singapore Flyer Wheel' },
      { t: 0.94, type: 'drs_board', side: 1, label: 'Pit Straight DRS' },
    ],
  },

  // 9. Bahrain (bh-2002) — Sakhir Desert Floodlit Circuit
  'bh-2002': {
    circuitId: 'bh-2002',
    venueType: 'desert_modern',
    sectorSplitsT: [0.31, 0.68],
    pitSide: 1,
    baseHalfWidthM: 7.75,
    overtakingArcsT: [
      [0.9, 0.06],
      [0.14, 0.25],
      [0.52, 0.63],
    ],
    corners: [
      { id: 'T1_SCHUMACHER', name: 'Michael Schumacher T1', startT: 0.065, apexT: 0.095, endT: 0.13, direction: 1, targetEntryKmh: 332, targetApexKmh: 66, targetExitKmh: 158, brakingDistM: 132, halfWidthLeftM: 8.8, halfWidthRightM: 7.8, camberRad: -0.032, insideCurb: 'bevelled', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 8.2, barrierType: 'tecpro', barrierOffsetM: 16.6, overtakingZone: true },
      { id: 'T4_HAIRPIN', name: 'Turn 4 Heavy Braking', startT: 0.245, apexT: 0.275, endT: 0.31, direction: 1, targetEntryKmh: 312, targetApexKmh: 104, targetExitKmh: 184, brakingDistM: 112, halfWidthLeftM: 8.4, halfWidthRightM: 7.8, camberRad: -0.036, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 8.0, barrierType: 'tecpro', barrierOffsetM: 16.4, overtakingZone: true },
      { id: 'T10_HAIRPIN', name: 'Off-Camber Turn 10', startT: 0.455, apexT: 0.488, endT: 0.52, direction: -1, targetEntryKmh: 248, targetApexKmh: 68, targetExitKmh: 152, brakingDistM: 104, camberRad: -0.018, insideCurb: 'bevelled', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 7.8, barrierType: 'tecpro', barrierOffsetM: 16.0 },
      { id: 'T11_SWEEPER', name: 'Turn 11', startT: 0.615, apexT: 0.648, endT: 0.68, direction: -1, targetEntryKmh: 296, targetApexKmh: 178, targetExitKmh: 232, brakingDistM: 78, camberRad: 0.042, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'gravel', runoffWidthM: 7.4, barrierType: 'armco', barrierOffsetM: 15.8 },
      { id: 'T14_FINAL', name: 'Final Corner', startT: 0.85, apexT: 0.88, endT: 0.915, direction: 1, targetEntryKmh: 298, targetApexKmh: 114, targetExitKmh: 194, brakingDistM: 104, camberRad: -0.038, insideCurb: 'combo', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 7.6, barrierType: 'tecpro', barrierOffsetM: 16.2 },
    ],
    pitPath: stdPitPath(1),
    anchors: [
      { t: 0.048, type: 'braking_board', side: -1, label: '150m T1', distanceM: 150 },
      { t: 0.056, type: 'braking_board', side: -1, label: '100m T1', distanceM: 100 },
      { t: 0.23, type: 'braking_board', side: -1, label: '100m T4', distanceM: 100 },
      { t: 0.48, type: 'landmark', side: 1, label: 'Sakhir VIP Tower' },
      { t: 0.96, type: 'drs_board', side: -1, label: 'Main Straight DRS' },
    ],
  },

  // 10. Baku (az-2016) — Ultra-Fast Slipstream + Castle Wall Section
  'az-2016': {
    circuitId: 'az-2016',
    venueType: 'street_circuit',
    sectorSplitsT: [0.33, 0.68],
    pitSide: -1,
    baseHalfWidthM: 6.2,
    overtakingArcsT: [
      [0.86, 0.04],
      [0.08, 0.16],
    ],
    corners: [
      { id: 'T1_NINETY', name: 'Turn 1', startT: 0.045, apexT: 0.07, endT: 0.1, direction: -1, targetEntryKmh: 344, targetApexKmh: 88, targetExitKmh: 172, brakingDistM: 132, halfWidthLeftM: 6.5, halfWidthRightM: 6.8, camberRad: 0.02, insideCurb: 'bevelled', exitCurb: 'painted', runoffType: 'street_apron', runoffWidthM: 2.2, barrierType: 'tecpro', barrierOffsetM: 9.4, overtakingZone: true },
      { id: 'T3_NINETY', name: 'Turn 3', startT: 0.165, apexT: 0.19, endT: 0.22, direction: -1, targetEntryKmh: 322, targetApexKmh: 84, targetExitKmh: 168, brakingDistM: 122, camberRad: 0.02, insideCurb: 'bevelled', exitCurb: 'painted', runoffType: 'street_apron', runoffWidthM: 2.1, barrierType: 'tecpro', barrierOffsetM: 9.2, overtakingZone: true },
      { id: 'T8_CASTLE', name: 'Icherisheher Castle Climb', startT: 0.42, apexT: 0.455, endT: 0.49, direction: -1, targetEntryKmh: 196, targetApexKmh: 76, targetExitKmh: 144, brakingDistM: 84, halfWidthLeftM: 4.8, halfWidthRightM: 4.9, camberRad: 0.025, insideCurb: 'painted', exitCurb: 'painted', runoffType: 'street_apron', runoffWidthM: 1.2, barrierType: 'concrete_wall', barrierOffsetM: 6.2 },
      { id: 'T15_DOWNHILL', name: 'Turn 15 Downhill', startT: 0.65, apexT: 0.68, endT: 0.71, direction: -1, targetEntryKmh: 288, targetApexKmh: 94, targetExitKmh: 174, brakingDistM: 112, camberRad: 0.024, insideCurb: 'positive_apex', exitCurb: 'painted', runoffType: 'street_apron', runoffWidthM: 2.0, barrierType: 'tecpro', barrierOffsetM: 9.0 },
      { id: 'T16_STRAIGHT_ENTRY', name: 'Turn 16 Flat-Out Launch', startT: 0.74, apexT: 0.77, endT: 0.8, direction: -1, targetEntryKmh: 268, targetApexKmh: 112, targetExitKmh: 204, brakingDistM: 94, camberRad: 0.03, insideCurb: 'positive_apex', exitCurb: 'painted', runoffType: 'street_apron', runoffWidthM: 1.8, barrierType: 'concrete_wall', barrierOffsetM: 8.6 },
    ],
    pitPath: stdPitPath(-1, 0.9),
    anchors: [
      { t: 0.03, type: 'braking_board', side: 1, label: '150m T1', distanceM: 150 },
      { t: 0.45, type: 'landmark', side: 1, label: 'Baku Old Town Fortress' },
      { t: 0.88, type: 'drs_board', side: 1, label: '2.2km Waterfront DRS' },
    ],
  },

  // 11. Gilles-Villeneuve Montreal (ca-1978) — High-Speed Chicanes & Wall of Champions
  'ca-1978': {
    circuitId: 'ca-1978',
    venueType: 'technical_parkland',
    sectorSplitsT: [0.33, 0.69],
    pitSide: 1,
    baseHalfWidthM: 7.0,
    overtakingArcsT: [
      [0.72, 0.86],
      [0.9, 0.04],
    ],
    corners: [
      { id: 'T1_2_SENNA', name: 'Senna Corner', startT: 0.045, apexT: 0.075, endT: 0.11, direction: -1, targetEntryKmh: 304, targetApexKmh: 92, targetExitKmh: 168, brakingDistM: 112, camberRad: 0.03, insideCurb: 'bevelled', exitCurb: 'positive_apex', runoffType: 'asphalt', runoffWidthM: 6.4, barrierType: 'tecpro', barrierOffsetM: 14.4 },
      { id: 'T3_4_CHICANE', name: 'Turn 3–4 Chicane', startT: 0.22, apexT: 0.25, endT: 0.285, direction: 1, targetEntryKmh: 274, targetApexKmh: 128, targetExitKmh: 194, brakingDistM: 88, camberRad: -0.025, insideCurb: 'sausage', exitCurb: 'combo', runoffType: 'asphalt', runoffWidthM: 6.4, barrierType: 'concrete_wall', barrierOffsetM: 12.2 },
      { id: 'T6_7_CHICANE', name: 'Turn 6–7', startT: 0.36, apexT: 0.39, endT: 0.425, direction: -1, targetEntryKmh: 268, targetApexKmh: 102, targetExitKmh: 174, brakingDistM: 96, camberRad: 0.024, insideCurb: 'sausage', exitCurb: 'combo', runoffType: 'asphalt', runoffWidthM: 5.4, barrierType: 'tecpro', barrierOffsetM: 13.4 },
      { id: 'T10_EPINGLE', name: "L'Épingle Hairpin", startT: 0.625, apexT: 0.658, endT: 0.692, direction: 1, targetEntryKmh: 306, targetApexKmh: 56, targetExitKmh: 142, brakingDistM: 128, halfWidthLeftM: 8.2, halfWidthRightM: 7.4, camberRad: -0.024, insideCurb: 'bevelled', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 7.6, barrierType: 'tecpro', barrierOffsetM: 15.8, overtakingZone: true },
      { id: 'T13_14_WALL_CHAMPIONS', name: 'Wall of Champions Chicane', startT: 0.87, apexT: 0.9, endT: 0.935, direction: 1, targetEntryKmh: 332, targetApexKmh: 122, targetExitKmh: 204, brakingDistM: 118, camberRad: -0.02, insideCurb: 'sausage', exitCurb: 'combo', runoffType: 'asphalt', runoffWidthM: 4.8, barrierType: 'concrete_wall', barrierOffsetM: 12.4, overtakingZone: true },
    ],
    pitPath: stdPitPath(1),
    anchors: [
      { t: 0.608, type: 'braking_board', side: -1, label: '100m Epingle', distanceM: 100 },
      { t: 0.78, type: 'drs_board', side: 1, label: 'Casino Straight DRS' },
      { t: 0.855, type: 'braking_board', side: -1, label: '100m Champions', distanceM: 100 },
      { t: 0.925, type: 'landmark', side: 1, label: 'Wall of Champions' },
    ],
  },

  // 12. Yas Marina (ae-2009) — Twilight Harbour Circuit
  'ae-2009': {
    circuitId: 'ae-2009',
    venueType: 'desert_modern',
    sectorSplitsT: [0.31, 0.69],
    pitSide: -1,
    baseHalfWidthM: 7.5,
    overtakingArcsT: [
      [0.34, 0.45],
      [0.5, 0.61],
    ],
    corners: [
      { id: 'T1_MARINA', name: 'Turn 1', startT: 0.045, apexT: 0.072, endT: 0.102, direction: -1, targetEntryKmh: 298, targetApexKmh: 128, targetExitKmh: 196, brakingDistM: 94, camberRad: 0.036, insideCurb: 'bevelled', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 7.6, barrierType: 'tecpro', barrierOffsetM: 15.8 },
      { id: 'T5_HAIRPIN', name: 'North Hairpin', startT: 0.28, apexT: 0.312, endT: 0.345, direction: -1, targetEntryKmh: 292, targetApexKmh: 64, targetExitKmh: 152, brakingDistM: 118, halfWidthLeftM: 8.2, halfWidthRightM: 8.6, camberRad: 0.028, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 7.8, barrierType: 'tecpro', barrierOffsetM: 16.2, overtakingZone: true },
      { id: 'T6_7_CHICANE', name: 'Back Straight Chicane', startT: 0.445, apexT: 0.475, endT: 0.505, direction: -1, targetEntryKmh: 332, targetApexKmh: 84, targetExitKmh: 162, brakingDistM: 128, camberRad: 0.022, insideCurb: 'sausage', exitCurb: 'combo', runoffType: 'asphalt', runoffWidthM: 7.8, barrierType: 'tecpro', barrierOffsetM: 16.2, overtakingZone: true },
      { id: 'T9_MARSA', name: 'Marsa Banked Sweep', startT: 0.61, apexT: 0.648, endT: 0.685, direction: -1, targetEntryKmh: 312, targetApexKmh: 178, targetExitKmh: 232, brakingDistM: 82, camberRad: 0.068, insideCurb: 'positive_apex', exitCurb: 'negative_exit', runoffType: 'asphalt', runoffWidthM: 7.6, barrierType: 'tecpro', barrierOffsetM: 15.8 },
      { id: 'T12_15_HOTEL', name: 'Yas Hotel Complex', startT: 0.76, apexT: 0.815, endT: 0.875, direction: 1, targetEntryKmh: 248, targetApexKmh: 108, targetExitKmh: 174, brakingDistM: 88, camberRad: -0.028, insideCurb: 'painted', exitCurb: 'painted', runoffType: 'street_apron', runoffWidthM: 3.2, barrierType: 'tecpro', barrierOffsetM: 11.4 },
    ],
    pitPath: stdPitPath(-1),
    anchors: [
      { t: 0.265, type: 'braking_board', side: 1, label: '100m Hairpin', distanceM: 100 },
      { t: 0.39, type: 'drs_board', side: 1, label: 'North Back Straight DRS' },
      { t: 0.43, type: 'braking_board', side: 1, label: '150m T6', distanceM: 150 },
      { t: 0.81, type: 'landmark', side: 1, label: 'Yas Illuminated Canopy' },
    ],
  },
};
