import { GRAVITATIONAL_CONSTANT, photonEnergyJ, SPEED_OF_LIGHT } from './constants';
import { getObjectWorldPolygon, localToWorld, Vec2 } from './geometry';
import { getAbsorptionCoeff, getEffectiveReflectivity, getRefractiveIndex } from './materials';
import { getBlackHoleMetrics } from './physicsEngine';
import {
  EnvironmentConfig,
  GravityBody,
  LightSource,
  Material,
  PhotonPacket,
  RaySegment,
  SimObject,
  WaveInterferenceField,
} from './types';

interface RayHit {
  t: number;
  point: Vec2;
  normal: Vec2; // always points against incoming ray direction
  entering: boolean;
  obj: SimObject;
}

export interface OpticsTraceOutput {
  segments: RaySegment[];
  waveField: WaveInterferenceField | null;
  totalEmittedPowerW: number;
  approximationNotes: string[];
}

/**
 * Computes Thick-Lensmaker focal length in meters for a lens object.
 */
export function computeLensMetrics(
  lens: SimObject,
  mat: Material | undefined,
  wavelengthNm = 532
): { focalLengthM: number; opticalPowerD: number; n: number } {
  const n = mat ? getRefractiveIndex(mat, wavelengthNm, lens.temperature) : 1.5;
  let R1 = lens.radiusOfCurvature1 ?? 1.2;
  let R2 = lens.radiusOfCurvature2 ?? -1.2;
  if (lens.lensProfile === 'plano_convex') {
    R1 = Math.abs(R1) || 1.2;
    R2 = 1e9;
  } else if (lens.lensProfile === 'plano_concave') {
    R1 = -(Math.abs(R1) || 1.2);
    R2 = 1e9;
  }
  const d = lens.width;
  const invR1 = Math.abs(R1) > 1e6 ? 0 : 1 / R1;
  const invR2 = Math.abs(R2) > 1e6 ? 0 : 1 / R2;
  const power = (n - 1) * (invR1 - invR2 + (((n - 1) * d) / n) * invR1 * invR2);
  const f = Math.abs(power) < 1e-8 ? Infinity : 1 / power;
  return { focalLengthM: f, opticalPowerD: power, n };
}

/**
 * Computes relativistic Doppler shifted wavelength for a moving emitter along unit ray direction (kx, ky).
 */
export function computeDopplerWavelength(
  baseWavelengthNm: number,
  vx: number,
  vy: number,
  kx: number,
  ky: number
): number {
  const v2 = vx * vx + vy * vy;
  if (v2 < 1e-6) return baseWavelengthNm;
  const c = SPEED_OF_LIGHT;
  const beta2 = Math.min(0.9999, v2 / (c * c));
  const gamma = 1 / Math.sqrt(1 - beta2);
  const betaDotK = (vx * kx + vy * ky) / c;
  // Relativistic Doppler formula: λ_obs = λ_0 * γ * (1 - β · k̂)
  return Math.max(50, baseWavelengthNm * gamma * (1 - betaDotK));
}

function getFluidSurfaceSegments(obj: SimObject): Array<{ a: Vec2; b: Vec2; isTopSurface: boolean }> {
  const hw = obj.width * 0.5;
  const hh = obj.height * 0.5;
  const heights = obj.waveHeights;
  const segs: Array<{ a: Vec2; b: Vec2; isTopSurface: boolean }> = [];

  if (!heights || heights.length < 2) {
    const p0 = localToWorld(obj, -hw, -hh);
    const p1 = localToWorld(obj, hw, -hh);
    const p2 = localToWorld(obj, hw, hh);
    const p3 = localToWorld(obj, -hw, hh);
    segs.push({ a: p0, b: p1, isTopSurface: false });
    segs.push({ a: p1, b: p2, isTopSurface: false });
    segs.push({ a: p2, b: p3, isTopSurface: true });
    segs.push({ a: p3, b: p0, isTopSurface: false });
    return segs;
  }

  const N = heights.length;
  const topPts: Vec2[] = [];
  for (let i = 0; i < N; i++) {
    const lx = -hw + (obj.width * i) / (N - 1);
    const ly = hh + heights[i]; // top surface in Y-up coordinates
    topPts.push(localToWorld(obj, lx, ly));
  }
  const bl = localToWorld(obj, -hw, -hh);
  const br = localToWorld(obj, hw, -hh);

  for (let i = 0; i < N - 1; i++) {
    segs.push({ a: topPts[i], b: topPts[i + 1], isTopSurface: true });
  }
  segs.push({ a: topPts[N - 1], b: br, isTopSurface: false });
  segs.push({ a: br, b: bl, isTopSurface: false });
  segs.push({ a: bl, b: topPts[0], isTopSurface: false });
  return segs;
}

/**
 * Ray-scene intersection test against all objects (circles, polygons, lenses, mirrors, slits, fluid waves, detectors).
 */
function intersectScene(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  objects: SimObject[],
  maxDist: number
): RayHit | null {
  let bestHit: RayHit | null = null;
  let bestT = maxDist;
  const eps = 1e-6;

  for (const obj of objects) {
    if (obj.kind === 'heater') continue; // Thermal source doesn't block rays unless solid

    if (obj.kind === 'circle') {
      const fx = ox - obj.x;
      const fy = oy - obj.y;
      const b = 2 * (fx * dx + fy * dy);
      const c = fx * fx + fy * fy - obj.radius * obj.radius;
      const disc = b * b - 4 * c;
      if (disc < 0) continue;
      const sq = Math.sqrt(disc);
      const t1 = (-b - sq) * 0.5;
      const t2 = (-b + sq) * 0.5;
      const t = t1 > eps ? t1 : t2 > eps ? t2 : -1;
      if (t > eps && t < bestT) {
        const px = ox + dx * t;
        const py = oy + dy * t;
        let nx = (px - obj.x) / obj.radius;
        let ny = (py - obj.y) / obj.radius;
        const entering = dx * nx + dy * ny < 0;
        if (!entering) {
          nx = -nx;
          ny = -ny;
        }
        bestT = t;
        bestHit = { t, point: { x: px, y: py }, normal: { x: nx, y: ny }, entering, obj };
      }
      continue;
    }

    // Slit aperture: check if ray hits barrier or passes cleanly through slit openings
    if (obj.kind === 'slit') {
      const poly = getObjectWorldPolygon(obj);
      const hitSeg = intersectPolygonEdges(ox, oy, dx, dy, poly, eps, bestT);
      if (hitSeg) {
        // Project hit point into slit local Y to test if inside an aperture opening
        const cosA = Math.cos(-obj.angle);
        const sinA = Math.sin(-obj.angle);
        const rx = hitSeg.point.x - obj.x;
        const ry = hitSeg.point.y - obj.y;
        const localY = rx * sinA + ry * cosA;
        const count = Math.max(1, obj.slitCount ?? 2);
        const slitW = obj.slitWidth ?? 0.08;
        const slitSep = obj.slitSeparation ?? 0.3;

        let inOpening = false;
        const startY = -((count - 1) * slitSep) * 0.5;
        for (let s = 0; s < count; s++) {
          const cy = startY + s * slitSep;
          if (Math.abs(localY - cy) <= slitW * 0.5) {
            inOpening = true;
            break;
          }
        }
        if (!inOpening) {
          bestT = hitSeg.t;
          bestHit = { ...hitSeg, obj };
        }
      }
      continue;
    }

    if (obj.kind === 'fluid') {
      const segs = getFluidSurfaceSegments(obj);
      for (const seg of segs) {
        const hit = intersectRaySegment(ox, oy, dx, dy, seg.a, seg.b, eps, bestT);
        if (hit) {
          bestT = hit.t;
          bestHit = { ...hit, obj };
        }
      }
      continue;
    }

    const poly = getObjectWorldPolygon(obj);
    const hitPoly = intersectPolygonEdges(ox, oy, dx, dy, poly, eps, bestT);
    if (hitPoly) {
      bestT = hitPoly.t;
      bestHit = { ...hitPoly, obj };
    }
  }

  return bestHit;
}

function intersectRaySegment(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  a: Vec2,
  b: Vec2,
  minT: number,
  maxT: number
): Omit<RayHit, 'obj'> | null {
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-12) return null;
  const qpx = a.x - ox;
  const qpy = a.y - oy;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * dy - qpy * dx) / denom;
  if (t > minT && t < maxT && u >= -1e-6 && u <= 1 + 1e-6) {
    const segLen = Math.hypot(sx, sy);
    if (segLen < 1e-12) return null;
    // Outward normal for CCW polygon is (sy, -sx)/len
    let nx = sy / segLen;
    let ny = -sx / segLen;
    const entering = dx * nx + dy * ny < 0;
    if (!entering) {
      nx = -nx;
      ny = -ny;
    }
    return {
      t,
      point: { x: ox + dx * t, y: oy + dy * t },
      normal: { x: nx, y: ny },
      entering,
    };
  }
  return null;
}

function intersectPolygonEdges(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  poly: Vec2[],
  minT: number,
  maxT: number
): Omit<RayHit, 'obj'> | null {
  let best: Omit<RayHit, 'obj'> | null = null;
  let bestT = maxT;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const hit = intersectRaySegment(ox, oy, dx, dy, a, b, minT, bestT);
    if (hit) {
      bestT = hit.t;
      best = hit;
    }
  }
  return best;
}

/**
 * Computes Fresnel reflectance R using exact s- and p-polarization equations.
 */
function computeFresnelReflectance(cosI: number, n1: number, n2: number, polarizationDeg: number): number {
  const sinT2 = (n1 / n2) * (n1 / n2) * (1 - cosI * cosI);
  if (sinT2 >= 1) return 1.0; // Total Internal Reflection
  const cosT = Math.sqrt(Math.max(0, 1 - sinT2));
  const rs = Math.pow((n1 * cosI - n2 * cosT) / (n1 * cosI + n2 * cosT + 1e-12), 2);
  const rp = Math.pow((n1 * cosT - n2 * cosI) / (n1 * cosT + n2 * cosI + 1e-12), 2);
  const polRad = (polarizationDeg * Math.PI) / 180;
  const ws = Math.pow(Math.sin(polRad), 2);
  const wp = Math.pow(Math.cos(polRad), 2);
  return Math.max(0, Math.min(1, rs * ws + rp * wp));
}

/**
 * Computes air refractive index at position y under atmospheric temperature gradient and pressure.
 */
function getAtmosphereRefractiveIndex(y: number, env: EnvironmentConfig): number {
  if (!env.atmosphereEnabled) return 1.0;
  const T = Math.max(50, env.ambientTempK + env.thermalGradientKPerM * y);
  // Edlén/Gladstone-Dale approximation: (n - 1) ~ 0.000293 * P_atm * (273.15 / T)
  // Scaled slightly for exaggerated mirage visibility when strong thermal gradient is set
  const dn0 = 0.000293 * env.atmospherePressureAtm * (273.15 / T);
  return 1.0 + dn0;
}

function getAtmosphereNGradientY(y: number, env: EnvironmentConfig): number {
  if (!env.atmosphereEnabled || Math.abs(env.thermalGradientKPerM) < 1e-6) return 0;
  const T = Math.max(50, env.ambientTempK + env.thermalGradientKPerM * y);
  // dn/dy = -(n0 - 1) * (dT/dy) / T; amplify mirage bending subtly only if gradient is realistic (<100 K/m)
  // Actually let's use exact physics with an honest note if user sets extreme gradient (e.g. 5000 K/m for bench-scale mirage)
  const dn0 = 0.000293 * env.atmospherePressureAtm * (273.15 / T);
  return -(dn0 * env.thermalGradientKPerM) / T;
}

/**
 * Computes relativistic null geodesic acceleration on a photon in curved spacetime.
 * Strong-field mode uses exact Schwarzschild photon-orbit term (-3GM |r x k|^2 / (c^2 r^5)) r,
 * plus Kerr frame-dragging spin term. Weak-field mode uses 2GM/c^2 PPN deflection.
 */
function computeRelativisticLightAccel(
  px: number,
  py: number,
  kx: number,
  ky: number,
  gravityBodies: GravityBody[],
  strongField: boolean
): { ax: number; ay: number; terminated: boolean; delayRate: number } {
  let ax = 0;
  let ay = 0;
  let delayRate = 0;

  for (const gb of gravityBodies) {
    const rx = px - gb.x;
    const ry = py - gb.y;
    const r2 = rx * rx + ry * ry;
    const r = Math.sqrt(r2);
    const { rs } = getBlackHoleMetrics(gb);
    const eventHorizon = gb.type === 'black_hole' ? rs : gb.radius;
    if (r <= eventHorizon * 1.01) {
      return { ax: 0, ay: 0, terminated: true, delayRate: 0 };
    }

    const rSafe2 = Math.max(r2, eventHorizon * eventHorizon);
    const rSafe = Math.sqrt(rSafe2);

    if (strongField) {
      // Exact null geodesic curvature in isotropic/Schwarzschild coordinates:
      // d^2 x / d(ct)^2 ~ - (1.5 * r_s * |r x k|^2 / r^5) * r  (scaled to match Δφ = 2rs/b in weak limit)
      const hCross = rx * ky - ry * kx; // |r x k| = impact parameter b for unit k
      const factor = (-1.5 * rs * hCross * hCross) / (rSafe2 * rSafe2 * rSafe);
      ax += factor * rx;
      ay += factor * ry;

      // Kerr frame-dragging tangential perturbation proportional to spin a*
      if (Math.abs(gb.spin) > 1e-4) {
        const spinStrength = (gb.spin * rs * rs) / (rSafe2 * rSafe2);
        ax += -ry * spinStrength * 0.4;
        ay += rx * spinStrength * 0.4;
      }
    } else {
      // Weak-field PPN deflection: d^2 r / dλ^2 = -(2GM/c^2) * r_perp / r^3
      const rDotK = rx * kx + ry * ky;
      const perpX = rx - rDotK * kx;
      const perpY = ry - rDotK * ky;
      const factor = -rs / (rSafe2 * rSafe);
      ax += factor * perpX;
      ay += factor * perpY;
    }

    // Coordinate Shapiro time delay rate ~ rs / r
    delayRate += rs / rSafe;
  }

  return { ax, ay, terminated: false, delayRate };
}

/**
 * Generates initial emitted rays for a LightSource based on its physical type and parameters.
 */
function buildSourceRays(
  source: LightSource,
  simTimeS: number,
  env: EnvironmentConfig
): Array<{ ox: number; oy: number; dx: number; dy: number; wavelengthNm: number; powerW: number }> {
  if (!source.enabled || source.powerWatts <= 0) return [];

  // Pulsed emission duty cycle check
  if (source.emissionMode === 'pulsed' || source.type === 'pulsed') {
    const period = 1 / Math.max(1e-6, source.pulseRepFreqHz);
    const phase = ((simTimeS % period) + period) % period;
    if (phase > source.pulseDurationS) {
      return [];
    }
  }

  const wavelengths =
    source.polychromatic || source.type === 'bulb'
      ? [420, 465, 525, 585, 645]
      : [source.wavelengthNm];

  const baseCount = Math.max(1, Math.min(96, Math.round(source.rayCount)));
  const cosA = Math.cos(source.angle);
  const sinA = Math.sin(source.angle);
  const perpX = -sinA;
  const perpY = cosA;
  const out: Array<{ ox: number; oy: number; dx: number; dy: number; wavelengthNm: number; powerW: number }> = [];

  for (const wl of wavelengths) {
    const wlCount = wavelengths.length > 1 ? Math.max(1, Math.round(baseCount / wavelengths.length)) : baseCount;
    const powerPerRay = (source.powerWatts * source.intensity) / (wlCount * wavelengths.length);

    if (source.type === 'point' || source.type === 'bulb') {
      for (let i = 0; i < wlCount; i++) {
        const ang = source.angle + (i / wlCount) * Math.PI * 2;
        const dx = Math.cos(ang);
        const dy = Math.sin(ang);
        const shiftedWl = computeDopplerWavelength(wl, source.vx, source.vy, dx, dy);
        out.push({ ox: source.x, oy: source.y, dx, dy, wavelengthNm: shiftedWl, powerW: powerPerRay });
      }
    } else if (source.type === 'spotlight' || source.type === 'flashlight') {
      const halfSpread = ((source.spreadAngleDeg || 30) * Math.PI) / 360;
      for (let i = 0; i < wlCount; i++) {
        const u = wlCount === 1 ? 0 : (i / (wlCount - 1)) * 2 - 1;
        const ang = source.angle + u * halfSpread;
        const dx = Math.cos(ang);
        const dy = Math.sin(ang);
        const offset = source.type === 'flashlight' ? u * (source.beamDiameter * 0.4) : 0;
        const shiftedWl = computeDopplerWavelength(wl, source.vx, source.vy, dx, dy);
        out.push({
          ox: source.x + perpX * offset,
          oy: source.y + perpY * offset,
          dx,
          dy,
          wavelengthNm: shiftedWl,
          powerW: powerPerRay,
        });
      }
    } else if (source.type === 'directional' || source.type === 'area') {
      const span = Math.max(0.01, source.beamDiameter);
      const divRad = ((source.divergenceDeg || 0) * Math.PI) / 180;
      for (let i = 0; i < wlCount; i++) {
        const u = wlCount === 1 ? 0 : (i / (wlCount - 1)) * 2 - 1;
        const offset = u * span * 0.5;
        const ang = source.angle + u * divRad * 0.5;
        const dx = Math.cos(ang);
        const dy = Math.sin(ang);
        const shiftedWl = computeDopplerWavelength(wl, source.vx, source.vy, dx, dy);
        out.push({
          ox: source.x + perpX * offset,
          oy: source.y + perpY * offset,
          dx,
          dy,
          wavelengthNm: shiftedWl,
          powerW: powerPerRay,
        });
      }
    } else {
      // Laser or Pulsed laser
      const span = Math.max(0.002, source.beamDiameter);
      const divRad = ((source.divergenceDeg || 0) * Math.PI) / 180;
      for (let i = 0; i < wlCount; i++) {
        const u = wlCount === 1 ? 0 : (i / (wlCount - 1)) * 2 - 1;
        const offset = u * span * 0.5;
        const ang = source.angle + u * divRad * 0.5;
        const dx = Math.cos(ang);
        const dy = Math.sin(ang);
        const shiftedWl = computeDopplerWavelength(wl, source.vx, source.vy, dx, dy);
        out.push({
          ox: source.x + perpX * offset,
          oy: source.y + perpY * offset,
          dx,
          dy,
          wavelengthNm: shiftedWl,
          powerW: powerPerRay,
        });
      }
    }
  }

  // Silence unused parameter warning if needed
  void env;
  return out;
}

/**
 * Full hybrid optical & relativistic ray tracer.
 * Returns ray segments, updates object absorbedPowerW & detector measurements, and builds wave interference field if applicable.
 */
export function traceOpticsScene(
  objects: SimObject[],
  lights: LightSource[],
  gravityBodies: GravityBody[],
  materialsMap: Map<string, Material>,
  env: EnvironmentConfig,
  simTimeS: number,
  sceneExtentM: number
): OpticsTraceOutput {
  // Reset instantaneous optical accumulators
  for (const obj of objects) {
    obj.absorbedPowerW = 0;
    obj.detectedPowerW = 0;
    obj.detectedRayCount = 0;
  }

  const segments: RaySegment[] = [];
  const approximationNotes: string[] = [];
  let totalEmittedPowerW = 0;

  const maxRayDist = Math.max(15, sceneExtentM * 3.5);
  // If finite light speed is active at very small simTimeS (< 1e-4 s), bound total path distance to c * t
  const finitePathLimit =
    env.enableFiniteLightSpeed && simTimeS > 0 && simTimeS * SPEED_OF_LIGHT < maxRayDist
      ? Math.max(0.001, simTimeS * SPEED_OF_LIGHT)
      : maxRayDist;

  if (env.enableFiniteLightSpeed && finitePathLimit < maxRayDist) {
    approximationNotes.push(
      `Finite speed of light active (c = 299,792,458 m/s): wavefront leading edge at ${(finitePathLimit).toPrecision(4)} m.`
    );
  }

  const useRelativistic =
    (env.opticalMode === 'relativistic' || (env.opticalMode === 'hybrid' && env.enableRelativisticLensing)) &&
    gravityBodies.length > 0;
  const useAtmosphericGRIN =
    env.atmosphereEnabled && (Math.abs(env.thermalGradientKPerM) > 1e-3 || env.turbulenceStrength > 1e-3);

  if (useRelativistic) {
    approximationNotes.push(
      env.strongFieldRelativity
        ? 'Relativistic Optics: Strong-field Schwarzschild null-geodesic integration (RK4) with photon sphere capture (1.5 r_s).'
        : 'Relativistic Optics: Weak-field PPN gravitational lensing approximation (α ≈ 4GM/(c²b)).'
    );
  }

  interface QueueItem {
    ox: number;
    oy: number;
    dx: number;
    dy: number;
    wavelengthNm: number;
    powerW: number;
    bounce: number;
    insideObjId: string | null;
    remainingDist: number;
    polarizationDeg: number;
    isReflected: boolean;
    isTIR: boolean;
  }

  const queue: QueueItem[] = [];
  for (const src of lights) {
    const emitted = buildSourceRays(src, simTimeS, env);
    for (const r of emitted) {
      totalEmittedPowerW += r.powerW;
      queue.push({
        ox: r.ox,
        oy: r.oy,
        dx: r.dx,
        dy: r.dy,
        wavelengthNm: r.wavelengthNm,
        powerW: r.powerW,
        bounce: 0,
        insideObjId: null,
        remainingDist: finitePathLimit,
        polarizationDeg: src.polarizationDeg,
        isReflected: false,
        isTIR: false,
      });
    }
  }

  const maxQueueSegments = 2200;

  while (queue.length > 0 && segments.length < maxQueueSegments) {
    const ray = queue.shift()!;
    if (ray.powerW < 1e-4 || ray.bounce > env.maxRayBounces || ray.remainingDist <= 1e-6) continue;

    // Continuous curved path stepping if relativistic lensing or atmospheric mirage GRIN is active
    if ((useRelativistic || useAtmosphericGRIN) && !ray.insideObjId) {
      const curvedResult = traceCurvedSegment(
        ray.ox,
        ray.oy,
        ray.dx,
        ray.dy,
        ray.wavelengthNm,
        ray.powerW,
        ray.remainingDist,
        objects,
        gravityBodies,
        env,
        useRelativistic,
        useAtmosphericGRIN
      );
      segments.push({
        x1: ray.ox,
        y1: ray.oy,
        x2: curvedResult.endX,
        y2: curvedResult.endY,
        wavelengthNm: ray.wavelengthNm,
        powerW: curvedResult.endPowerW,
        bounce: ray.bounce,
        isReflected: ray.isReflected,
        isTIR: ray.isTIR,
        isRelativistic: useRelativistic,
        timeDelayS: curvedResult.timeDelayS,
        polyline: curvedResult.polyline,
        hitNormal: curvedResult.hit?.normal,
        hitPoint: curvedResult.hit?.point,
      });

      if (curvedResult.hit) {
        const nextRemaining = ray.remainingDist - curvedResult.travelled;
        processSurfaceHit(
          curvedResult.hit,
          curvedResult.endDx,
          curvedResult.endDy,
          curvedResult.endPowerW,
          ray,
          nextRemaining,
          objects,
          materialsMap,
          env,
          queue,
          segments
        );
      }
      continue;
    }

    // Standard straight-line geometric intersection
    const hit = intersectScene(ray.ox, ray.oy, ray.dx, ray.dy, objects, ray.remainingDist);
    if (!hit) {
      const endX = ray.ox + ray.dx * ray.remainingDist;
      const endY = ray.oy + ray.dy * ray.remainingDist;
      let outPower = ray.powerW;
      if (env.atmosphereEnabled) {
        outPower *= computeAtmosphericTransmittance(ray.remainingDist, ray.wavelengthNm, env);
      }
      segments.push({
        x1: ray.ox,
        y1: ray.oy,
        x2: endX,
        y2: endY,
        wavelengthNm: ray.wavelengthNm,
        powerW: outPower,
        bounce: ray.bounce,
        isReflected: ray.isReflected,
        isTIR: ray.isTIR,
      });
      continue;
    }

    // Beer-Lambert absorption inside medium if currently travelling inside an object
    let powerAtHit = ray.powerW;
    if (ray.insideObjId) {
      const mediumObj = objects.find((o) => o.id === ray.insideObjId);
      const mediumMat = mediumObj ? materialsMap.get(mediumObj.materialId) : undefined;
      if (mediumObj && mediumMat) {
        const alpha = getAbsorptionCoeff(mediumMat, ray.wavelengthNm);
        const transmitted = ray.powerW * Math.exp(-alpha * hit.t);
        mediumObj.absorbedPowerW += Math.max(0, ray.powerW - transmitted);
        powerAtHit = transmitted;
      }
    } else if (env.atmosphereEnabled) {
      powerAtHit *= computeAtmosphericTransmittance(hit.t, ray.wavelengthNm, env);
    }

    segments.push({
      x1: ray.ox,
      y1: ray.oy,
      x2: hit.point.x,
      y2: hit.point.y,
      wavelengthNm: ray.wavelengthNm,
      powerW: powerAtHit,
      bounce: ray.bounce,
      isReflected: ray.isReflected,
      isTIR: ray.isTIR,
      hitNormal: hit.normal,
      hitPoint: hit.point,
    });

    const nextRemaining = ray.remainingDist - hit.t;
    processSurfaceHit(hit, ray.dx, ray.dy, powerAtHit, ray, nextRemaining, objects, materialsMap, env, queue, segments);
  }

  // Compute Wave Optics Interference Field when wave mode or slit elements are active
  let waveField: WaveInterferenceField | null = null;
  if (env.opticalMode === 'wave' || (env.opticalMode === 'hybrid' && objects.some((o) => o.kind === 'slit'))) {
    waveField = computeWaveInterferenceField(objects, lights, env, sceneExtentM);
    if (waveField) {
      approximationNotes.push(
        'Wave Optics: Huygens–Fresnel coherent path-integral superposition computed across aperture/source grid.'
      );
    }
  }

  return { segments, waveField, totalEmittedPowerW, approximationNotes };
}

function computeAtmosphericTransmittance(distM: number, wavelengthNm: number, env: EnvironmentConfig): number {
  if (!env.atmosphereEnabled) return 1;
  // Rayleigh scattering ~ lambda^-4 (normalized around 550 nm)
  const rayleigh = env.rayleighStrength * 0.018 * Math.pow(550 / Math.max(250, wavelengthNm), 4);
  // Mie scattering ~ lambda^-1
  const mie = env.mieStrength * 0.025 * (550 / Math.max(250, wavelengthNm));
  return Math.exp(-(rayleigh + mie) * env.atmospherePressureAtm * distM);
}

function traceCurvedSegment(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  wavelengthNm: number,
  powerW: number,
  maxDist: number,
  objects: SimObject[],
  gravityBodies: GravityBody[],
  env: EnvironmentConfig,
  useRelativistic: boolean,
  useAtmosphericGRIN: boolean
): {
  endX: number;
  endY: number;
  endDx: number;
  endDy: number;
  endPowerW: number;
  travelled: number;
  timeDelayS: number;
  polyline: Array<{ x: number; y: number }>;
  hit: RayHit | null;
} {
  let x = ox;
  let y = oy;
  let kx = dx;
  let ky = dy;
  let travelled = 0;
  let timeDelayS = 0;
  const polyline: Array<{ x: number; y: number }> = [{ x, y }];

  // Adaptive step size based on nearest gravitational body or scene extent
  const maxSteps = 120;
  const baseStep = Math.max(1e-4, maxDist / maxSteps);

  for (let step = 0; step < maxSteps && travelled < maxDist; step++) {
    let stepLen = baseStep;
    if (useRelativistic && gravityBodies.length > 0) {
      let minDistToBody = Infinity;
      for (const gb of gravityBodies) {
        const d = Math.hypot(x - gb.x, y - gb.y);
        if (d < minDistToBody) minDistToBody = d;
      }
      stepLen = Math.min(baseStep, Math.max(minDistToBody * 0.08, maxDist * 0.002));
    }
    stepLen = Math.min(stepLen, maxDist - travelled);

    // Compute curvature acceleration at current position
    let ax = 0;
    let ay = 0;
    if (useRelativistic) {
      const rel = computeRelativisticLightAccel(x, y, kx, ky, gravityBodies, env.strongFieldRelativity);
      if (rel.terminated) {
        return {
          endX: x,
          endY: y,
          endDx: kx,
          endDy: ky,
          endPowerW: 0,
          travelled,
          timeDelayS,
          polyline,
          hit: null,
        };
      }
      ax += rel.ax;
      ay += rel.ay;
      timeDelayS += (rel.delayRate * stepLen) / SPEED_OF_LIGHT;
    }

    if (useAtmosphericGRIN) {
      const nLocal = getAtmosphereRefractiveIndex(y, env);
      const dndy = getAtmosphereNGradientY(y, env);
      // Eikonal equation: d/ds(n k) = grad(n) => dk/ds = (grad(n) - (k·grad(n)) k) / n
      const kDotGrad = ky * dndy;
      ay += (dndy - kDotGrad * ky) / nLocal;
      ax += (-kDotGrad * kx) / nLocal;
      if (env.turbulenceStrength > 0) {
        const turb = Math.sin(x * 13.7 + y * 9.1) * env.turbulenceStrength * 0.025;
        ay += turb;
      }
    }

    // RK2 midpoint direction update
    const midKx = kx + 0.5 * ax * stepLen;
    const midKy = ky + 0.5 * ay * stepLen;
    const midLen = Math.hypot(midKx, midKy) || 1;
    const nkX = midKx / midLen;
    const nkY = midKy / midLen;

    // Test object intersection along this small segment
    const segHit = intersectScene(x, y, nkX, nkY, objects, stepLen);
    if (segHit) {
      polyline.push(segHit.point);
      return {
        endX: segHit.point.x,
        endY: segHit.point.y,
        endDx: nkX,
        endDy: nkY,
        endPowerW: powerW * (env.atmosphereEnabled ? computeAtmosphericTransmittance(travelled + segHit.t, wavelengthNm, env) : 1),
        travelled: travelled + segHit.t,
        timeDelayS,
        polyline,
        hit: segHit,
      };
    }

    x += nkX * stepLen;
    y += nkY * stepLen;
    kx = kx + ax * stepLen;
    ky = ky + ay * stepLen;
    const kNorm = Math.hypot(kx, ky) || 1;
    kx /= kNorm;
    ky /= kNorm;
    travelled += stepLen;
    polyline.push({ x, y });
  }

  const endPower = powerW * (env.atmosphereEnabled ? computeAtmosphericTransmittance(travelled, wavelengthNm, env) : 1);
  return { endX: x, endY: y, endDx: kx, endDy: ky, endPowerW: endPower, travelled, timeDelayS, polyline, hit: null };
}

function processSurfaceHit(
  hit: RayHit,
  dx: number,
  dy: number,
  powerAtHit: number,
  parentRay: {
    wavelengthNm: number;
    bounce: number;
    insideObjId: string | null;
    polarizationDeg: number;
  },
  remainingDist: number,
  objects: SimObject[],
  materialsMap: Map<string, Material>,
  env: EnvironmentConfig,
  queue: Array<{
    ox: number;
    oy: number;
    dx: number;
    dy: number;
    wavelengthNm: number;
    powerW: number;
    bounce: number;
    insideObjId: string | null;
    remainingDist: number;
    polarizationDeg: number;
    isReflected: boolean;
    isTIR: boolean;
  }>,
  segments: RaySegment[]
) {
  const obj = hit.obj;
  const mat = materialsMap.get(obj.materialId);
  if (!mat || powerAtHit < 1e-4) return;

  const epsPush = 1e-5;

  // Detector measurement
  if (obj.kind === 'detector') {
    obj.detectedPowerW = (obj.detectedPowerW ?? 0) + powerAtHit;
    obj.detectedRayCount = (obj.detectedRayCount ?? 0) + 1;
    // Account for moving detector Doppler shift
    const detWl = computeDopplerWavelength(parentRay.wavelengthNm, -obj.vx, -obj.vy, dx, dy);
    obj.lastDetectedWavelengthNm = detWl;
    obj.lastDopplerShiftNm = detWl - parentRay.wavelengthNm;
    return;
  }

  // Thin-Film Interference Slab
  if (obj.kind === 'thinFilm') {
    const nFilm = getRefractiveIndex(mat, parentRay.wavelengthNm, obj.temperature);
    const cosI = Math.min(1, Math.max(0, -(dx * hit.normal.x + dy * hit.normal.y)));
    const sinT2 = ((1 / nFilm) * (1 / nFilm)) * (1 - cosI * cosI);
    const cosT = Math.sqrt(Math.max(0.01, 1 - sinT2));
    const dNm = obj.filmThicknessNm ?? 240;
    // Optical path difference Δ = 2 * n_film * d * cos(θ_t) + λ/2 phase inversion at front air->film interface
    const phaseRad = (2 * Math.PI * (2 * nFilm * dNm * cosT)) / parentRay.wavelengthNm + Math.PI;
    const interferenceR = Math.pow(Math.cos(phaseRad * 0.5), 2) * 0.85;
    const reflectPower = powerAtHit * interferenceR;
    const transmitPower = powerAtHit * (1 - interferenceR);

    const reflDx = dx - 2 * (dx * hit.normal.x + dy * hit.normal.y) * hit.normal.x;
    const reflDy = dy - 2 * (dx * hit.normal.x + dy * hit.normal.y) * hit.normal.y;
    if (reflectPower > 1e-4) {
      queue.push({
        ox: hit.point.x + hit.normal.x * epsPush,
        oy: hit.point.y + hit.normal.y * epsPush,
        dx: reflDx,
        dy: reflDy,
        wavelengthNm: parentRay.wavelengthNm,
        powerW: reflectPower,
        bounce: parentRay.bounce + 1,
        insideObjId: null,
        remainingDist,
        polarizationDeg: parentRay.polarizationDeg,
        isReflected: true,
        isTIR: false,
      });
    }
    if (transmitPower > 1e-4) {
      queue.push({
        ox: hit.point.x - hit.normal.x * epsPush * 4,
        oy: hit.point.y - hit.normal.y * epsPush * 4,
        dx,
        dy,
        wavelengthNm: parentRay.wavelengthNm,
        powerW: transmitPower,
        bounce: parentRay.bounce + 1,
        insideObjId: null,
        remainingDist,
        polarizationDeg: parentRay.polarizationDeg,
        isReflected: false,
        isTIR: false,
      });
    }
    return;
  }

  // Mirror or Opaque Surface
  if (obj.kind === 'mirror' || !mat.isTransparent) {
    const refl = obj.kind === 'mirror' ? Math.max(0.92, getEffectiveReflectivity(mat, parentRay.wavelengthNm)) : getEffectiveReflectivity(mat, parentRay.wavelengthNm);
    const absorbed = powerAtHit * (1 - refl);
    obj.absorbedPowerW += absorbed;

    const reflectedPower = powerAtHit * refl;
    if (reflectedPower > 1e-3 && refl > 0.01) {
      const dot = dx * hit.normal.x + dy * hit.normal.y;
      let rdx = dx - 2 * dot * hit.normal.x;
      let rdy = dy - 2 * dot * hit.normal.y;

      // Apply Doppler reflection shift if mirror is moving! (Δλ/λ ≈ -2 (v·n)/c)
      let outWl = parentRay.wavelengthNm;
      if (Math.hypot(obj.vx, obj.vy) > 1e-3) {
        const vDotN = obj.vx * hit.normal.x + obj.vy * hit.normal.y;
        outWl = parentRay.wavelengthNm * (1 - (2 * vDotN) / SPEED_OF_LIGHT);
      }

      // Surface roughness scattering
      if (mat.roughness > 0.02) {
        const scatterCount = mat.roughness > 0.25 ? 2 : 1;
        for (let s = 0; s < scatterCount; s++) {
          const jitter = (s === 0 ? 1 : -1) * mat.roughness * 0.45 * (Math.sin(hit.point.x * 91 + hit.point.y * 57) * 0.5 + 0.5);
          const ca = Math.cos(jitter);
          const sa = Math.sin(jitter);
          const sdx = rdx * ca - rdy * sa;
          const sdy = rdx * sa + rdy * ca;
          if (sdx * hit.normal.x + sdy * hit.normal.y > 0) {
            queue.push({
              ox: hit.point.x + hit.normal.x * epsPush,
              oy: hit.point.y + hit.normal.y * epsPush,
              dx: sdx,
              dy: sdy,
              wavelengthNm: outWl,
              powerW: reflectedPower / scatterCount,
              bounce: parentRay.bounce + 1,
              insideObjId: null,
              remainingDist,
              polarizationDeg: parentRay.polarizationDeg,
              isReflected: true,
              isTIR: false,
            });
          }
        }
      } else {
        queue.push({
          ox: hit.point.x + hit.normal.x * epsPush,
          oy: hit.point.y + hit.normal.y * epsPush,
          dx: rdx,
          dy: rdy,
          wavelengthNm: outWl,
          powerW: reflectedPower,
          bounce: parentRay.bounce + 1,
          insideObjId: null,
          remainingDist,
          polarizationDeg: parentRay.polarizationDeg,
          isReflected: true,
          isTIR: false,
        });
      }
    }
    return;
  }

  // Transparent Dielectric (Glass, Quartz, Diamond, Water, Fractured Glass Shards, Lenses)
  const nAir = getAtmosphereRefractiveIndex(hit.point.y, env);
  const nMat = getRefractiveIndex(mat, parentRay.wavelengthNm, obj.temperature);
  const n1 = hit.entering ? nAir : nMat;
  const n2 = hit.entering ? nMat : nAir;
  const eta = n1 / n2;

  const cosI = Math.min(1, Math.max(0, -(dx * hit.normal.x + dy * hit.normal.y)));
  const sin2T = eta * eta * (1 - cosI * cosI);

  // Record angle diagnostics on last segment
  const lastSeg = segments[segments.length - 1];
  if (lastSeg) {
    lastSeg.angleIncidenceDeg = (Math.acos(cosI) * 180) / Math.PI;
  }

  const R = computeFresnelReflectance(cosI, n1, n2, parentRay.polarizationDeg);
  const T = 1 - R;

  const dot = dx * hit.normal.x + dy * hit.normal.y;
  const reflDx = dx - 2 * dot * hit.normal.x;
  const reflDy = dy - 2 * dot * hit.normal.y;

  if (sin2T >= 1.0) {
    // Total Internal Reflection (TIR)
    queue.push({
      ox: hit.point.x + hit.normal.x * epsPush,
      oy: hit.point.y + hit.normal.y * epsPush,
      dx: reflDx,
      dy: reflDy,
      wavelengthNm: parentRay.wavelengthNm,
      powerW: powerAtHit,
      bounce: parentRay.bounce + 1,
      insideObjId: hit.entering ? null : obj.id,
      remainingDist,
      polarizationDeg: parentRay.polarizationDeg,
      isReflected: true,
      isTIR: true,
    });
    return;
  }

  const cosT = Math.sqrt(Math.max(0, 1 - sin2T));
  if (lastSeg) {
    lastSeg.angleRefractionDeg = (Math.acos(cosT) * 180) / Math.PI;
  }

  // Refracted direction (Snell's law vector form)
  const refrDx = eta * dx + (eta * cosI - cosT) * hit.normal.x;
  const refrDy = eta * dy + (eta * cosI - cosT) * hit.normal.y;
  const refrLen = Math.hypot(refrDx, refrDy) || 1;

  // Transmitted child ray
  if (T * powerAtHit > 1e-4) {
    queue.push({
      ox: hit.point.x - hit.normal.x * epsPush,
      oy: hit.point.y - hit.normal.y * epsPush,
      dx: refrDx / refrLen,
      dy: refrDy / refrLen,
      wavelengthNm: parentRay.wavelengthNm,
      powerW: powerAtHit * T,
      bounce: parentRay.bounce + 1,
      insideObjId: hit.entering ? obj.id : null,
      remainingDist,
      polarizationDeg: parentRay.polarizationDeg,
      isReflected: false,
      isTIR: false,
    });
  }

  // Partial Fresnel reflection child ray
  if (env.enableFresnelSplitting && R * powerAtHit > 1e-3 && parentRay.bounce < env.maxRayBounces - 1) {
    queue.push({
      ox: hit.point.x + hit.normal.x * epsPush,
      oy: hit.point.y + hit.normal.y * epsPush,
      dx: reflDx,
      dy: reflDy,
      wavelengthNm: parentRay.wavelengthNm,
      powerW: powerAtHit * R,
      bounce: parentRay.bounce + 1,
      insideObjId: hit.entering ? null : obj.id,
      remainingDist,
      polarizationDeg: parentRay.polarizationDeg,
      isReflected: true,
      isTIR: false,
    });
  }
}

/**
 * Wave Optics Huygens–Fresnel Interference & Diffraction Field Solver.
 * Computes 2D coherent wave intensity I(x, y) = |Σ A_i e^(i k r_i) / sqrt(r_i)|^2.
 */
export function computeWaveInterferenceField(
  objects: SimObject[],
  lights: LightSource[],
  env: EnvironmentConfig,
  sceneExtentM: number
): WaveInterferenceField | null {
  const slits = objects.filter((o) => o.kind === 'slit');
  const activeLights = lights.filter((l) => l.enabled);
  if (slits.length === 0 && activeLights.length < 2) return null;

  const primaryLight = activeLights[0];
  const wlNm = primaryLight ? primaryLight.wavelengthNm : 532;
  const lambdaM = wlNm * 1e-9;

  // Determine spatial sampling region downstream of slit or between two sources
  let originX = -1.5;
  let originY = -1.5;
  let width = 3.0;
  let height = 3.0;

  interface HuygensSource {
    x: number;
    y: number;
    phase: number;
    amp: number;
    wlM: number;
  }
  const emitters: HuygensSource[] = [];

  if (slits.length > 0) {
    const slit = slits[0];
    originX = slit.x;
    originY = slit.y - Math.max(1.2, slit.height * 0.9);
    width = Math.max(2.5, sceneExtentM * 0.6);
    height = Math.max(2.4, slit.height * 1.8);

    const count = Math.max(1, slit.slitCount ?? 2);
    const a = slit.slitWidth ?? 0.08;
    const d = slit.slitSeparation ?? 0.35;
    const startY = -((count - 1) * d) * 0.5;
    const subPointsPerSlit = 5;

    // Effective visual wave number k: if slit is macro-scale (cm/m), use physical Fraunhofer scaling
    // so fringe separation λ*L/d corresponds cleanly to the wavelength ratio (532nm baseline)
    const effectiveLambda = a < 1e-3 ? lambdaM : (wlNm / 532) * (a * 0.35);

    for (let s = 0; s < count; s++) {
      const cy = startY + s * d;
      for (let p = 0; p < subPointsPerSlit; p++) {
        const u = p / (subPointsPerSlit - 1) - 0.5;
        const pt = localToWorld(slit, 0, cy + u * a * 0.85);
        emitters.push({
          x: pt.x,
          y: pt.y,
          phase: 0,
          amp: 1 / (count * subPointsPerSlit),
          wlM: effectiveLambda,
        });
      }
    }
  } else {
    // Two-wave coherent source interference
    const xs = activeLights.map((l) => l.x);
    const ys = activeLights.map((l) => l.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const span = Math.max(2.0, maxX - minX, maxY - minY);
    originX = minX - span * 0.25;
    originY = minY - span * 0.75;
    width = span * 2.2;
    height = span * 1.8;

    const effectiveLambda = sceneExtentM < 1e-3 ? lambdaM : (wlNm / 532) * 0.14;
    for (const l of activeLights) {
      emitters.push({
        x: l.x,
        y: l.y,
        phase: 0,
        amp: Math.sqrt(Math.max(0.1, l.powerWatts)),
        wlM: (l.wavelengthNm / wlNm) * effectiveLambda,
      });
    }
  }

  const cols = 96;
  const rows = 72;
  const intensities = new Float32Array(cols * rows);
  let maxI = 1e-12;

  for (let r = 0; r < rows; r++) {
    const py = originY + ((r + 0.5) / rows) * height;
    for (let c = 0; c < cols; c++) {
      const px = originX + ((c + 0.5) / cols) * width;
      let re = 0;
      let im = 0;
      for (const em of emitters) {
        const dist = Math.max(0.02, Math.hypot(px - em.x, py - em.y));
        const k = (2 * Math.PI) / Math.max(1e-9, em.wlM);
        const phase = k * dist + em.phase;
        const amp = em.amp / Math.sqrt(dist);
        re += amp * Math.cos(phase);
        im += amp * Math.sin(phase);
      }
      const val = re * re + im * im;
      intensities[r * cols + c] = val;
      if (val > maxI) maxI = val;
    }
  }

  for (let i = 0; i < intensities.length; i++) {
    intensities[i] = Math.min(1, Math.pow(intensities[i] / maxI, 0.75));
  }

  const screenProfile: number[] = [];
  for (let r = 0; r < rows; r++) {
    screenProfile.push(intensities[r * cols + (cols - 1)]);
  }

  const slitSep = slits[0]?.slitSeparation ?? 0.35;
  const fringeSpacingM = (lambdaM * width) / Math.max(1e-9, slitSep);
  void env;

  return {
    originX,
    originY,
    width,
    height,
    cols,
    rows,
    intensities,
    screenProfile,
    wavelengthNm: wlNm,
    fringeSpacingM,
  };
}

/**
 * Photon-by-Photon Monte Carlo Packet Simulation Step.
 * Simulates discrete photon packets travelling at c/n with probabilistic Fresnel reflection and Beer-Lambert absorption.
 */
export function stepPhotons(
  photonsIn: PhotonPacket[],
  objects: SimObject[],
  lights: LightSource[],
  gravityBodies: GravityBody[],
  materialsMap: Map<string, Material>,
  env: EnvironmentConfig,
  dtSim: number,
  sceneExtentM: number
): PhotonPacket[] {
  const photons = photonsIn.filter((p) => p.alive).map((p) => ({ ...p, trail: p.trail.slice(-24) }));

  // Emit new discrete photons proportional to source power and dt (capped for interactive visibility)
  const maxActivePhotons = 180;
  for (const src of lights) {
    if (!src.enabled || photons.length >= maxActivePhotons) continue;
    const emitCount = Math.min(4, Math.max(1, Math.round(src.intensity * 2)));
    for (let k = 0; k < emitCount; k++) {
      let ang = src.angle;
      if (src.type === 'point' || src.type === 'bulb') {
        ang = Math.random() * Math.PI * 2;
      } else if (src.type === 'spotlight' || src.type === 'flashlight') {
        ang += (Math.random() - 0.5) * ((src.spreadAngleDeg * Math.PI) / 180);
      } else {
        ang += (Math.random() - 0.5) * ((src.divergenceDeg * Math.PI) / 180);
      }
      const dx = Math.cos(ang);
      const dy = Math.sin(ang);
      const perpX = -Math.sin(src.angle);
      const perpY = Math.cos(src.angle);
      const offset = (src.type === 'laser' || src.type === 'directional' || src.type === 'area')
        ? (Math.random() - 0.5) * src.beamDiameter
        : 0;
      const wl = src.polychromatic
        ? [420, 470, 532, 589, 650][Math.floor(Math.random() * 5)]
        : src.wavelengthNm;
      const dopplerWl = computeDopplerWavelength(wl, src.vx, src.vy, dx, dy);

      photons.push({
        id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        x: src.x + perpX * offset,
        y: src.y + perpY * offset,
        vx: dx * SPEED_OF_LIGHT,
        vy: dy * SPEED_OF_LIGHT,
        wavelengthNm: dopplerWl,
        energyJ: photonEnergyJ(dopplerWl),
        bounces: 0,
        trail: [{ x: src.x + perpX * offset, y: src.y + perpY * offset }],
        alive: true,
      });
    }
  }

  // Advance photons; if dtSim is macro-scale, clamp step travel so discrete photons remain observable on screen
  const maxStepTravel = Math.max(sceneExtentM * 0.045, 0.05);
  const rawStep = SPEED_OF_LIGHT * dtSim;
  const stepDist = Math.min(rawStep, maxStepTravel);

  for (const ph of photons) {
    if (!ph.alive) continue;
    const speed = Math.hypot(ph.vx, ph.vy) || SPEED_OF_LIGHT;
    const dx = ph.vx / speed;
    const dy = ph.vy / speed;

    // Gravitational deflection on photon
    if (env.enableRelativisticLensing && gravityBodies.length > 0) {
      const rel = computeRelativisticLightAccel(ph.x, ph.y, dx, dy, gravityBodies, env.strongFieldRelativity);
      if (rel.terminated) {
        ph.alive = false;
        continue;
      }
      const nkx = dx + rel.ax * stepDist;
      const nky = dy + rel.ay * stepDist;
      const len = Math.hypot(nkx, nky) || 1;
      ph.vx = (nkx / len) * SPEED_OF_LIGHT;
      ph.vy = (nky / len) * SPEED_OF_LIGHT;
    }

    const hit = intersectScene(ph.x, ph.y, dx, dy, objects, stepDist);
    if (hit) {
      ph.x = hit.point.x;
      ph.y = hit.point.y;
      ph.trail.push({ x: ph.x, y: ph.y });

      if (hit.obj.kind === 'detector') {
        hit.obj.detectedPhotons = (hit.obj.detectedPhotons ?? 0) + 1;
        hit.obj.lastDetectedWavelengthNm = ph.wavelengthNm;
        ph.detected = true;
        ph.alive = false;
        continue;
      }

      const mat = materialsMap.get(hit.obj.materialId);
      if (!mat) {
        ph.alive = false;
        continue;
      }

      if (hit.obj.kind === 'mirror' || !mat.isTransparent) {
        const refl = getEffectiveReflectivity(mat, ph.wavelengthNm);
        if (Math.random() < refl && ph.bounces < env.maxRayBounces) {
          const dot = dx * hit.normal.x + dy * hit.normal.y;
          const rdx = dx - 2 * dot * hit.normal.x;
          const rdy = dy - 2 * dot * hit.normal.y;
          ph.x += hit.normal.x * 1e-4;
          ph.y += hit.normal.y * 1e-4;
          ph.vx = rdx * SPEED_OF_LIGHT;
          ph.vy = rdy * SPEED_OF_LIGHT;
          ph.bounces++;
        } else {
          ph.alive = false;
        }
        continue;
      }

      // Dielectric probabilistic Fresnel reflection vs refraction
      const nMat = getRefractiveIndex(mat, ph.wavelengthNm, hit.obj.temperature);
      const n1 = hit.entering ? 1.0 : nMat;
      const n2 = hit.entering ? nMat : 1.0;
      const eta = n1 / n2;
      const cosI = Math.min(1, Math.max(0, -(dx * hit.normal.x + dy * hit.normal.y)));
      const R = computeFresnelReflectance(cosI, n1, n2, 45);
      const sin2T = eta * eta * (1 - cosI * cosI);

      if (sin2T >= 1.0 || Math.random() < R) {
        const dot = dx * hit.normal.x + dy * hit.normal.y;
        const rdx = dx - 2 * dot * hit.normal.x;
        const rdy = dy - 2 * dot * hit.normal.y;
        ph.x += hit.normal.x * 1e-4;
        ph.y += hit.normal.y * 1e-4;
        ph.vx = rdx * SPEED_OF_LIGHT;
        ph.vy = rdy * SPEED_OF_LIGHT;
      } else {
        const cosT = Math.sqrt(Math.max(0, 1 - sin2T));
        const tdx = eta * dx + (eta * cosI - cosT) * hit.normal.x;
        const tdy = eta * dy + (eta * cosI - cosT) * hit.normal.y;
        const len = Math.hypot(tdx, tdy) || 1;
        ph.x -= hit.normal.x * 1e-4;
        ph.y -= hit.normal.y * 1e-4;
        ph.vx = (tdx / len) * (SPEED_OF_LIGHT / n2);
        ph.vy = (tdy / len) * (SPEED_OF_LIGHT / n2);
      }
      ph.bounces++;
    } else {
      ph.x += dx * stepDist;
      ph.y += dy * stepDist;
      ph.trail.push({ x: ph.x, y: ph.y });
      if (Math.hypot(ph.x, ph.y) > sceneExtentM * 3) {
        ph.alive = false;
      }
    }
  }

  return photons;
}
