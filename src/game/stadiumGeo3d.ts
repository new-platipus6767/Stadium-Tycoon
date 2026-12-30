import type { StadiumShape, StadiumSummary } from '../types/stadium';

export interface LatLngAlt {
  lat: number;
  lng: number;
  altitude: number;
}

export interface ExtrudedPolygonSpec {
  id: string;
  path: LatLngAlt[];
  innerPaths?: LatLngAlt[][];
  fillColor: string;
  strokeColor?: string;
  strokeWidth?: number;
  extruded: boolean;
}

export interface PolylineSpec {
  id: string;
  path: LatLngAlt[];
  strokeColor: string;
  strokeWidth: number;
}

export interface StadiumFootprint3D {
  stadiumId: string;
  center: { lat: number; lng: number };
  flattenPath: LatLngAlt[];
  polygons: ExtrudedPolygonSpec[];
  polylines: PolylineSpec[];
}

// Convert local East (dx meters) and North (dy meters) to LatLngAlt around an origin.
export function offsetMeters(
  origin: { lat: number; lng: number },
  dxMeters: number,
  dyMeters: number,
  altitude: number,
): LatLngAlt {
  const latRad = (origin.lat * Math.PI) / 180;
  const metersPerDegLat = 111132;
  const metersPerDegLng = 111320 * Math.cos(latRad);
  return {
    lat: origin.lat + dyMeters / metersPerDegLat,
    lng: origin.lng + dxMeters / metersPerDegLng,
    altitude,
  };
}

function closeLoop(points: LatLngAlt[]): LatLngAlt[] {
  if (points.length === 0) return points;
  const first = points[0];
  const last = points[points.length - 1];
  if (first.lat === last.lat && first.lng === last.lng && first.altitude === last.altitude) {
    return points;
  }
  return [...points, { ...first }];
}

function makeEllipseRing(
  origin: { lat: number; lng: number },
  rx: number,
  ry: number,
  altitude: number,
  segments: number,
  shape: StadiumShape = 'oval',
  reverse = false,
): LatLngAlt[] {
  const pts: LatLngAlt[] = [];
  for (let i = 0; i < segments; i++) {
    const t = (i / segments) * Math.PI * 2;
    const angle = reverse ? -t : t;
    // Superellipse shaping gives crisp bowl / octagonal / oval stadium silhouettes
    const pow = shape === 'octagonal' ? 0.55 : shape === 'bowl' ? 0.72 : 1.0;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const x = Math.sign(cosA) * Math.pow(Math.abs(cosA), pow) * rx;
    const y = Math.sign(sinA) * Math.pow(Math.abs(sinA), pow) * ry;
    pts.push(offsetMeters(origin, x, y, altitude));
  }
  return closeLoop(pts);
}

function makeRectRing(
  origin: { lat: number; lng: number },
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  altitude: number,
): LatLngAlt[] {
  return closeLoop([
    offsetMeters(origin, x0, y0, altitude),
    offsetMeters(origin, x1, y0, altitude),
    offsetMeters(origin, x1, y1, altitude),
    offsetMeters(origin, x0, y1, altitude),
  ]);
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(30,78,140,${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Generates a Flattener clearing loop plus extruded 3D stadium layers
 * (concrete plaza, hollow facade bowl, stepped seating tiers, roof ring,
 * mowed emerald pitch, white FIFA markings, and 4 corner floodlight towers)
 * anchored at the given origin in meters.
 */
export function buildStadiumFootprint3D(
  stadium: StadiumSummary,
  origin: { lat: number; lng: number },
): StadiumFootprint3D {
  const shape = stadium.customization.shape;
  const facadeColor = stadium.customization.facadeColor || '#cbd5e1';
  const facadeStyle = stadium.customization.facadeStyle ?? 'acero';
  const primarySeat = stadium.customization.seatPrimaryColor || '#1e4e8c';
  const secondarySeat = stadium.customization.seatSecondaryColor || '#f1f5f9';
  const pitchPattern = stadium.customization.pitchPattern ?? 'rayas';
  const tiers = stadium.customization.tierCount ?? 2;
  const scale = Math.max(0.75, Math.min(1.22, stadium.customization.capacityMultiplier ?? 1));
  const wallHeight = (tiers === 3 ? 25 : tiers === 2 ? 19 : 14) * (0.9 + scale * 0.12);
  const segs = shape === 'octagonal' ? 8 : 32;

  const facadeFill =
    facadeStyle === 'cristal'
      ? 'rgba(125, 211, 252, 0.72)'
      : facadeStyle === 'hormigon'
        ? 'rgba(203, 213, 225, 0.98)'
        : facadeStyle === 'iluminada'
          ? 'rgba(30, 41, 59, 0.96)'
          : hexToRgba(facadeColor, 0.96);
  const facadeStroke =
    facadeStyle === 'iluminada'
      ? 'rgba(250, 204, 21, 0.95)'
      : facadeStyle === 'cristal'
        ? 'rgba(224, 242, 254, 0.9)'
        : 'rgba(15, 23, 42, 0.65)';
  const facadeStrokeWidth = facadeStyle === 'iluminada' ? 3 : 1.5;

  // 1. Flattener zone (clears all 3D buildings in the stadium's plot, padded around scaled stadium)
  const flattenPath = makeEllipseRing(origin, 134 * Math.max(1, scale * 0.95), 108 * Math.max(1, scale * 0.95), 0, 24, 'bowl');

  const polygons: ExtrudedPolygonSpec[] = [];
  const polylines: PolylineSpec[] = [];

  // Outer bowl radii scale smoothly around the fixed FIFA pitch so pitch markings stay accurate
  const plazaRx = 114 * scale;
  const plazaRy = 90 * scale;
  const outerRx = Math.max(76, 96 * scale);
  const outerRy = Math.max(58, 76 * scale);
  const midRx = Math.max(69, 84 * scale);
  const midRy = Math.max(51, 65 * scale);
  const lowerRx = Math.max(64, 72 * scale);
  const lowerRy = Math.max(46, 54 * scale);
  const innerRx = 60;
  const innerRy = 42;

  // 2. Dark slate stadium plaza apron on the cleared ground
  polygons.push({
    id: `${stadium.id}-plaza`,
    path: makeEllipseRing(origin, plazaRx, plazaRy, 0.6, 28, 'bowl'),
    fillColor: 'rgba(30, 41, 59, 0.96)',
    strokeColor: facadeStyle === 'iluminada' ? 'rgba(250, 204, 21, 0.65)' : 'rgba(148, 163, 184, 0.6)',
    strokeWidth: 1.5,
    extruded: true,
  });

  // 3. Outer stadium facade bowl wall (hollow inner cutout reveals seating & pitch)
  polygons.push({
    id: `${stadium.id}-facade`,
    path: makeEllipseRing(origin, outerRx, outerRy, wallHeight, segs, shape),
    innerPaths: [makeEllipseRing(origin, midRx, midRy, wallHeight, segs, shape, true)],
    fillColor: facadeFill,
    strokeColor: facadeStroke,
    strokeWidth: facadeStrokeWidth,
    extruded: true,
  });

  // 4. Seating tiers (1, 2, or 3 distinct stepped rings)
  if (tiers >= 3) {
    const t3OuterRx = midRx;
    const t3OuterRy = midRy;
    const t3InnerRx = innerRx + (midRx - innerRx) * 0.66;
    const t3InnerRy = innerRy + (midRy - innerRy) * 0.66;
    const t2InnerRx = innerRx + (midRx - innerRx) * 0.33;
    const t2InnerRy = innerRy + (midRy - innerRy) * 0.33;
    polygons.push({
      id: `${stadium.id}-tier-top`,
      path: makeEllipseRing(origin, t3OuterRx, t3OuterRy, wallHeight * 0.78, segs, shape),
      innerPaths: [makeEllipseRing(origin, t3InnerRx, t3InnerRy, wallHeight * 0.78, segs, shape, true)],
      fillColor: hexToRgba(primarySeat, 0.98),
      strokeColor: hexToRgba(secondarySeat, 0.7),
      strokeWidth: 1,
      extruded: true,
    });
    polygons.push({
      id: `${stadium.id}-tier-mid`,
      path: makeEllipseRing(origin, t3InnerRx, t3InnerRy, wallHeight * 0.52, segs, shape),
      innerPaths: [makeEllipseRing(origin, t2InnerRx, t2InnerRy, wallHeight * 0.52, segs, shape, true)],
      fillColor: hexToRgba(secondarySeat, 0.96),
      strokeColor: hexToRgba(primarySeat, 0.75),
      strokeWidth: 1,
      extruded: true,
    });
    polygons.push({
      id: `${stadium.id}-tier-lower`,
      path: makeEllipseRing(origin, t2InnerRx, t2InnerRy, wallHeight * 0.28, segs, shape),
      innerPaths: [makeEllipseRing(origin, innerRx, innerRy, wallHeight * 0.28, segs, shape, true)],
      fillColor: hexToRgba(primarySeat, 0.98),
      strokeColor: hexToRgba(secondarySeat, 0.7),
      strokeWidth: 1,
      extruded: true,
    });
  } else if (tiers === 2) {
    polygons.push({
      id: `${stadium.id}-tier-upper`,
      path: makeEllipseRing(origin, midRx, midRy, wallHeight * 0.68, segs, shape),
      innerPaths: [makeEllipseRing(origin, lowerRx, lowerRy, wallHeight * 0.68, segs, shape, true)],
      fillColor: hexToRgba(primarySeat, 0.98),
      strokeColor: hexToRgba(secondarySeat, 0.65),
      strokeWidth: 1,
      extruded: true,
    });
    polygons.push({
      id: `${stadium.id}-tier-lower`,
      path: makeEllipseRing(origin, lowerRx, lowerRy, wallHeight * 0.36, segs, shape),
      innerPaths: [makeEllipseRing(origin, innerRx, innerRy, wallHeight * 0.36, segs, shape, true)],
      fillColor: hexToRgba(secondarySeat, 0.96),
      strokeColor: hexToRgba(primarySeat, 0.75),
      strokeWidth: 1,
      extruded: true,
    });
  } else {
    polygons.push({
      id: `${stadium.id}-tier-single`,
      path: makeEllipseRing(origin, midRx, midRy, wallHeight * 0.56, segs, shape),
      innerPaths: [makeEllipseRing(origin, innerRx, innerRy, wallHeight * 0.56, segs, shape, true)],
      fillColor: hexToRgba(primarySeat, 0.98),
      strokeColor: hexToRgba(secondarySeat, 0.75),
      strokeWidth: 1,
      extruded: true,
    });
  }

  // 5. Pitch-side apron floor
  polygons.push({
    id: `${stadium.id}-apron`,
    path: makeEllipseRing(origin, innerRx + 0.5, innerRy + 0.5, 0.95, segs, shape),
    fillColor: 'rgba(21, 128, 61, 0.98)',
    extruded: true,
  });

  // 6. Authentic FIFA-ratio football pitch (105m x 68m -> ±52.5m x ±34m)
  const pitchHalfX = 52.5;
  const pitchHalfY = 34;
  if (pitchPattern === 'clasico') {
    polygons.push({
      id: `${stadium.id}-pitch-solid`,
      path: makeRectRing(origin, -pitchHalfX, -pitchHalfY, pitchHalfX, pitchHalfY, 1.35),
      fillColor: 'rgba(30, 150, 56, 1)',
      extruded: false,
    });
  } else if (pitchPattern === 'cuadros') {
    const cols = 6;
    const rows = 4;
    const cellW = (pitchHalfX * 2) / cols;
    const cellH = (pitchHalfY * 2) / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x0 = -pitchHalfX + c * cellW;
        const y0 = -pitchHalfY + r * cellH;
        polygons.push({
          id: `${stadium.id}-cell-${r}-${c}`,
          path: makeRectRing(origin, x0, y0, x0 + cellW, y0 + cellH, 1.35),
          fillColor: (r + c) % 2 === 0 ? 'rgba(34, 163, 62, 1)' : 'rgba(25, 134, 49, 1)',
          extruded: false,
        });
      }
    }
  } else {
    const stripeCount = 10;
    const stripeW = (pitchHalfX * 2) / stripeCount;
    for (let i = 0; i < stripeCount; i++) {
      const x0 = -pitchHalfX + i * stripeW;
      const x1 = x0 + stripeW;
      polygons.push({
        id: `${stadium.id}-stripe-${i}`,
        path: makeRectRing(origin, x0, -pitchHalfY, x1, pitchHalfY, 1.35),
        fillColor: i % 2 === 0 ? 'rgba(34, 163, 62, 1)' : 'rgba(27, 138, 51, 1)',
        extruded: false,
      });
    }
  }

  // 7. Hovering roof canopy ring (not extruded, leaving center open to show the green pitch!)
  if (stadium.customization.roofStyle !== 'abierta') {
    const innerScale =
      stadium.customization.roofStyle === 'parcial'
        ? 0.8
        : stadium.customization.roofStyle === 'retractil'
          ? 0.56
          : 0.64;
    const roofFill =
      stadium.customization.roofStyle === 'retractil'
        ? 'rgba(226, 232, 240, 0.72)'
        : 'rgba(241, 245, 249, 0.90)';
    polygons.push({
      id: `${stadium.id}-roof`,
      path: makeEllipseRing(origin, outerRx + 3, outerRy + 3, wallHeight + 0.8, segs, shape),
      innerPaths: [
        makeEllipseRing(
          origin,
          (outerRx + 3) * innerScale,
          (outerRy + 3) * innerScale,
          wallHeight + 0.8,
          segs,
          shape,
          true,
        ),
      ],
      fillColor: roofFill,
      strokeColor: stadium.customization.roofStyle === 'retractil' ? 'rgba(56, 189, 248, 0.8)' : 'rgba(15, 23, 42, 0.5)',
      strokeWidth: 1.8,
      extruded: false,
    });
  }

  // 8. Four corner floodlight towers rising outside the stadium bowl
  const txOff = outerRx * 0.89;
  const tyOff = outerRy * 0.89;
  const towerCorners: [number, number][] = [
    [-txOff, -tyOff],
    [txOff, -tyOff],
    [txOff, tyOff],
    [-txOff, tyOff],
  ];
  const towerHeight = wallHeight + 14;
  towerCorners.forEach(([tx, ty], idx) => {
    polygons.push({
      id: `${stadium.id}-tower-${idx}`,
      path: makeRectRing(origin, tx - 2.4, ty - 2.4, tx + 2.4, ty + 2.4, towerHeight),
      fillColor: 'rgba(51, 65, 85, 0.96)',
      strokeColor: facadeStyle === 'iluminada' ? 'rgba(250, 204, 21, 0.95)' : 'rgba(248, 250, 252, 0.85)',
      strokeWidth: 1,
      extruded: true,
    });
    polygons.push({
      id: `${stadium.id}-lamp-${idx}`,
      path: makeRectRing(origin, tx - 4.2, ty - 2.2, tx + 4.2, ty + 2.2, towerHeight + 0.6),
      fillColor: 'rgba(254, 249, 195, 0.98)',
      extruded: false,
    });
  });

  // 10. Crisp white FIFA pitch markings (touchlines, halfway line, center circle, boxes)
  const lineAlt = 1.6;
  polylines.push({
    id: `${stadium.id}-touchlines`,
    path: makeRectRing(origin, -pitchHalfX, -pitchHalfY, pitchHalfX, pitchHalfY, lineAlt),
    strokeColor: '#f8fafc',
    strokeWidth: 2,
  });
  polylines.push({
    id: `${stadium.id}-halfway`,
    path: [offsetMeters(origin, 0, -pitchHalfY, lineAlt), offsetMeters(origin, 0, pitchHalfY, lineAlt)],
    strokeColor: '#f8fafc',
    strokeWidth: 2,
  });
  polylines.push({
    id: `${stadium.id}-center-circle`,
    path: makeEllipseRing(origin, 9.15, 9.15, lineAlt, 24, 'oval'),
    strokeColor: '#f8fafc',
    strokeWidth: 2,
  });
  // Left & Right penalty areas (16.5m x 40.32m)
  polylines.push({
    id: `${stadium.id}-box-left`,
    path: makeRectRing(origin, -pitchHalfX, -20.16, -pitchHalfX + 16.5, 20.16, lineAlt),
    strokeColor: '#f8fafc',
    strokeWidth: 1.8,
  });
  polylines.push({
    id: `${stadium.id}-box-right`,
    path: makeRectRing(origin, pitchHalfX - 16.5, -20.16, pitchHalfX, 20.16, lineAlt),
    strokeColor: '#f8fafc',
    strokeWidth: 1.8,
  });
  // Left & Right 6-yard goal areas (5.5m x 18.32m)
  polylines.push({
    id: `${stadium.id}-six-left`,
    path: makeRectRing(origin, -pitchHalfX, -9.16, -pitchHalfX + 5.5, 9.16, lineAlt),
    strokeColor: '#f8fafc',
    strokeWidth: 1.6,
  });
  polylines.push({
    id: `${stadium.id}-six-right`,
    path: makeRectRing(origin, pitchHalfX - 5.5, -9.16, pitchHalfX, 9.16, lineAlt),
    strokeColor: '#f8fafc',
    strokeWidth: 1.6,
  });

  return {
    stadiumId: stadium.id,
    center: origin,
    flattenPath,
    polygons,
    polylines,
  };
}
