import { LensProfile, SimObject } from './types';

export interface Vec2 {
  x: number;
  y: number;
}

export function rotatePoint(px: number, py: number, angle: number): Vec2 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: px * c - py * s, y: px * s + py * c };
}

export function localToWorld(obj: { x: number; y: number; angle: number }, lx: number, ly: number): Vec2 {
  const r = rotatePoint(lx, ly, obj.angle);
  return { x: obj.x + r.x, y: obj.y + r.y };
}

export function worldToLocal(obj: { x: number; y: number; angle: number }, wx: number, wy: number): Vec2 {
  const dx = wx - obj.x;
  const dy = wy - obj.y;
  const c = Math.cos(-obj.angle);
  const s = Math.sin(-obj.angle);
  return { x: dx * c - dy * s, y: dx * s + dy * c };
}

/**
 * Generates local-space polygon vertices for a lens (cross-section in XY plane,
 * optical axis along local X, aperture along local Y).
 * Uses circular arcs parameterized by R1 (left surface) and R2 (right surface).
 */
export function buildLensVertices(
  thickness: number,
  apertureHeight: number,
  R1: number,
  R2: number,
  profile: LensProfile = 'biconvex',
  segments = 20
): Vec2[] {
  const halfH = Math.max(0.01, apertureHeight * 0.5);
  const halfT = Math.max(0.002, thickness * 0.5);

  // Compute sagitta for each spherical surface along optical axis
  const sag = (y: number, R: number): number => {
    if (!Number.isFinite(R) || Math.abs(R) > 1e5 || Math.abs(R) < 1e-6) return 0;
    const absR = Math.max(Math.abs(R), halfH * 1.02);
    const val = absR * absR - y * y;
    const s = absR - Math.sqrt(Math.max(0, val));
    return R > 0 ? s : -s;
  };

  let effR1 = R1;
  let effR2 = R2;
  if (profile === 'plano_convex') {
    effR1 = Math.abs(R1) || 1;
    effR2 = 1e9;
  } else if (profile === 'plano_concave') {
    effR1 = -(Math.abs(R1) || 1);
    effR2 = 1e9;
  }

  // Left surface goes from top (+halfH) down to bottom (-halfH)
  // Right surface goes from bottom (-halfH) up to top (+halfH)
  // For biconvex: R1 > 0 bulges left (so x = -halfT + sag(y, R1) - maxSag1), wait:
  // Center thickness is `thickness` at y=0.
  // At y=0, left face is at x = -halfT, right face is at x = +halfT.
  // For convex left face (R1 > 0, center of curvature to the right): as |y| increases, x moves RIGHT (+sag).
  // For convex right face (R2 < 0, center of curvature to the left): as |y| increases, x moves LEFT (-sag).
  const pts: Vec2[] = [];
  for (let i = 0; i <= segments; i++) {
    const y = halfH - (2 * halfH * i) / segments;
    const x = -halfT + sag(y, effR1);
    pts.push({ x, y });
  }
  for (let i = 0; i <= segments; i++) {
    const y = -halfH + (2 * halfH * i) / segments;
    const x = halfT + sag(y, effR2);
    pts.push({ x, y });
  }

  // Ensure minimum positive thickness if concave curves touch
  for (let i = 0; i <= segments; i++) {
    const leftIdx = i;
    const rightIdx = pts.length - 1 - i;
    if (pts[leftIdx].x > pts[rightIdx].x - 0.002) {
      const mid = 0.5 * (pts[leftIdx].x + pts[rightIdx].x);
      pts[leftIdx].x = mid - 0.001;
      pts[rightIdx].x = mid + 0.001;
    }
  }

  return pts;
}

/**
 * Generates world-space polygon vertices for any SimObject (except circle).
 */
export function getObjectWorldPolygon(obj: SimObject): Vec2[] {
  if (obj.kind === 'lens') {
    const localPts = buildLensVertices(
      obj.width,
      obj.height,
      obj.radiusOfCurvature1 ?? 1.2,
      obj.radiusOfCurvature2 ?? -1.2,
      obj.lensProfile ?? 'biconvex',
      18
    );
    return localPts.map((p) => localToWorld(obj, p.x, p.y));
  }

  if ((obj.kind === 'prism' || obj.kind === 'polygon') && obj.vertices && obj.vertices.length >= 3) {
    return obj.vertices.map((p) => localToWorld(obj, p.x, p.y));
  }

  if (obj.kind === 'mirror' && obj.mirrorCurvature && Math.abs(obj.mirrorCurvature) > 1e-4) {
    // Curved mirror thin arc slab
    const halfH = obj.height * 0.5;
    const halfT = obj.width * 0.5;
    const R = 1 / obj.mirrorCurvature;
    const absR = Math.max(Math.abs(R), halfH * 1.05);
    const sign = R > 0 ? 1 : -1;
    const segs = 16;
    const pts: Vec2[] = [];
    for (let i = 0; i <= segs; i++) {
      const y = halfH - (2 * halfH * i) / segs;
      const s = sign * (absR - Math.sqrt(Math.max(0, absR * absR - y * y)));
      pts.push(localToWorld(obj, -halfT + s, y));
    }
    for (let i = segs; i >= 0; i--) {
      const y = halfH - (2 * halfH * i) / segs;
      const s = sign * (absR - Math.sqrt(Math.max(0, absR * absR - y * y)));
      pts.push(localToWorld(obj, halfT + s, y));
    }
    return pts;
  }

  // Default box / fluid / detector / heater / slit / thinFilm
  const hw = obj.width * 0.5;
  const hh = obj.height * 0.5;
  const corners = [
    { x: -hw, y: -hh },
    { x: hw, y: -hh },
    { x: hw, y: hh },
    { x: -hw, y: hh },
  ];
  return corners.map((c) => localToWorld(obj, c.x, c.y));
}

export function polygonArea(verts: Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

export function polygonCentroid(verts: Vec2[]): Vec2 {
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    const cross = a.x * b.y - b.x * a.y;
    area += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  area *= 0.5;
  if (Math.abs(area) < 1e-12) {
    const n = verts.length || 1;
    return {
      x: verts.reduce((s, p) => s + p.x, 0) / n,
      y: verts.reduce((s, p) => s + p.y, 0) / n,
    };
  }
  return { x: cx / (6 * area), y: cy / (6 * area) };
}

/**
 * Clips a convex polygon against a half-plane: (p - origin) · normal <= 0
 */
function clipPolygonHalfPlane(poly: Vec2[], origin: Vec2, normal: Vec2): Vec2[] {
  if (poly.length < 3) return [];
  const out: Vec2[] = [];
  const dist = (p: Vec2) => (p.x - origin.x) * normal.x + (p.y - origin.y) * normal.y;

  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = dist(a);
    const db = dist(b);
    const insideA = da <= 1e-9;
    const insideB = db <= 1e-9;

    if (insideA && insideB) {
      out.push(b);
    } else if (insideA && !insideB) {
      const t = da / (da - db);
      out.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
    } else if (!insideA && insideB) {
      const t = da / (da - db);
      out.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
      out.push(b);
    }
  }
  return out;
}

/**
 * Approximates a circle as a 16-gon for shattering when fractured.
 */
export function circleToPolygon(x: number, y: number, r: number, segs = 16): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r });
  }
  return pts;
}

/**
 * Generates Voronoi / radial brittle fracture shards from a parent polygon around an impact point.
 * Each shard is returned in world coordinates so it can immediately become an optical SimObject.
 */
export function fracturePolygonAtImpact(
  worldPoly: Vec2[],
  impactX: number,
  impactY: number,
  mode: 'voronoi_brittle' | 'radial_impact',
  shardCount = 10,
  seedOffset = 1
): Vec2[][] {
  if (worldPoly.length < 3) return [];
  const centroid = polygonCentroid(worldPoly);
  let maxR = 0;
  for (const p of worldPoly) {
    const d = Math.hypot(p.x - centroid.x, p.y - centroid.y);
    if (d > maxR) maxR = d;
  }

  // Deterministic pseudo-random helper for repeatable experiments
  let s = Math.floor(Math.abs(impactX * 73856 + impactY * 19349 + seedOffset * 83492)) % 2147483647;
  if (s <= 0) s = 12345;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  // Generate Voronoi seeds biased near impact point for realistic stress concentration
  const seeds: Vec2[] = [];
  if (mode === 'radial_impact') {
    const rings = 2;
    const perRing = Math.max(4, Math.floor(shardCount / rings));
    for (let ring = 0; ring < rings; ring++) {
      const rr = maxR * (0.18 + ring * 0.45);
      for (let k = 0; k < perRing; k++) {
        const ang = (k / perRing) * Math.PI * 2 + ring * 0.4 + (rand() - 0.5) * 0.35;
        seeds.push({
          x: impactX + Math.cos(ang) * rr,
          y: impactY + Math.sin(ang) * rr,
        });
      }
    }
  } else {
    for (let i = 0; i < shardCount; i++) {
      const ang = rand() * Math.PI * 2;
      const dist = Math.pow(rand(), 1.35) * maxR * 0.95;
      const mix = 0.65;
      const sx = impactX * mix + centroid.x * (1 - mix) + Math.cos(ang) * dist;
      const sy = impactY * mix + centroid.y * (1 - mix) + Math.sin(ang) * dist;
      seeds.push({ x: sx, y: sy });
    }
  }

  const shards: Vec2[][] = [];
  for (let i = 0; i < seeds.length; i++) {
    let cell = worldPoly.slice();
    const si = seeds[i];
    for (let j = 0; j < seeds.length; j++) {
      if (i === j) continue;
      const sj = seeds[j];
      const mx = 0.5 * (si.x + sj.x);
      const my = 0.5 * (si.y + sj.y);
      const nx = sj.x - si.x;
      const ny = sj.y - si.y;
      const len = Math.hypot(nx, ny);
      if (len < 1e-12) continue;
      cell = clipPolygonHalfPlane(cell, { x: mx, y: my }, { x: nx / len, y: ny / len });
      if (cell.length < 3) break;
    }
    if (cell.length >= 3 && polygonArea(cell) > 1e-6) {
      shards.push(cell);
    }
  }

  return shards;
}

export function pointInPolygon(px: number, py: number, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-18) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInObject(px: number, py: number, obj: SimObject): boolean {
  if (obj.kind === 'circle') {
    return Math.hypot(px - obj.x, py - obj.y) <= obj.radius;
  }
  const poly = getObjectWorldPolygon(obj);
  return pointInPolygon(px, py, poly);
}
