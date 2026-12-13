import { GRAVITATIONAL_CONSTANT, SPEED_OF_LIGHT, STEFAN_BOLTZMANN } from './constants';
import {
  circleToPolygon,
  fracturePolygonAtImpact,
  getObjectWorldPolygon,
  polygonArea,
  polygonCentroid,
  Vec2,
} from './geometry';
import { EnvironmentConfig, GravityBody, Material, SimObject } from './types';

export interface PhysicsStepOutput {
  objects: SimObject[];
  gravityBodies: GravityBody[];
  fractureEvents: number;
}

/**
 * Computes Schwarzschild radius r_s = 2GM/c^2 and photon sphere 1.5 r_s.
 */
export function getBlackHoleMetrics(body: GravityBody) {
  const rs = (2 * GRAVITATIONAL_CONSTANT * body.mass) / (SPEED_OF_LIGHT * SPEED_OF_LIGHT);
  // Kerr spin modifies prograde/retrograde equatorial photon orbit slightly
  const a = Math.max(-0.99, Math.min(0.99, body.spin));
  const rPhotonPrograde = rs * (1 + Math.cos((2 / 3) * Math.acos(-Math.abs(a))));
  const rPhotonStatic = 1.5 * rs;
  return { rs, rPhotonStatic, rPhotonPrograde };
}

/**
 * Computes total gravitational acceleration vector (gx, gy) at world point (x, y).
 */
export function getGravitationalFieldAt(
  x: number,
  y: number,
  gravityBodies: GravityBody[],
  labGravityY = 0
): Vec2 {
  let gx = 0;
  let gy = labGravityY;
  for (const gb of gravityBodies) {
    const dx = gb.x - x;
    const dy = gb.y - y;
    const r2 = dx * dx + dy * dy;
    const minR = Math.max(gb.radius * 0.25, 1e-6);
    const softR2 = Math.max(r2, minR * minR);
    const invR = 1 / Math.sqrt(softR2);
    const gMag = (GRAVITATIONAL_CONSTANT * gb.mass) / softR2;
    gx += gMag * dx * invR;
    gy += gMag * dy * invR;
  }
  return { x: gx, y: gy };
}

function getBoundingRadius(obj: SimObject): number {
  if (obj.kind === 'circle') return obj.radius;
  if (obj.vertices && obj.vertices.length > 0) {
    let maxR = 0;
    for (const v of obj.vertices) {
      const r = Math.hypot(v.x, v.y);
      if (r > maxR) maxR = r;
    }
    return maxR;
  }
  return Math.hypot(obj.width * 0.5, obj.height * 0.5);
}

/**
 * Computes moment of inertia (kg·m^2 per unit 1 m depth).
 */
export function computeInertia(obj: SimObject): number {
  if (obj.isStatic) return Infinity;
  if (obj.kind === 'circle') {
    return 0.5 * obj.mass * obj.radius * obj.radius;
  }
  return (1 / 12) * obj.mass * (obj.width * obj.width + obj.height * obj.height);
}

/**
 * Main physics step:
 * 1. N-body gravity integration (Symplectic Euler / Verlet) for GravityBodies and SimObjects
 * 2. Shallow-water fluid surface wave simulation
 * 3. Thermal conduction, optical heating, Stefan-Boltzmann radiative cooling & thermal expansion
 * 4. Rigid-body collision detection, stress calculation, plastic deformation & brittle glass fracture
 */
export function stepPhysics(
  objectsIn: SimObject[],
  gravityBodiesIn: GravityBody[],
  materialsMap: Map<string, Material>,
  env: EnvironmentConfig,
  dt: number
): PhysicsStepOutput {
  if (dt <= 0) {
    return { objects: objectsIn, gravityBodies: gravityBodiesIn, fractureEvents: 0 };
  }

  // Sub-step if dt is large relative to orbital or collision velocities for numerical stability
  const maxSubSteps = 4;
  const subDt = dt / maxSubSteps;

  let objects = objectsIn.map((o) => ({ ...o }));
  const gravityBodies = gravityBodiesIn.map((g) => ({ ...g }));
  let fractureEvents = 0;

  for (let sub = 0; sub < maxSubSteps; sub++) {
    // 1. Mutual N-body gravity among GravityBodies
    if (gravityBodies.length > 1) {
      const accX = new Float64Array(gravityBodies.length);
      const accY = new Float64Array(gravityBodies.length);
      for (let i = 0; i < gravityBodies.length; i++) {
        for (let j = i + 1; j < gravityBodies.length; j++) {
          const a = gravityBodies[i];
          const b = gravityBodies[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const r2 = Math.max(dx * dx + dy * dy, Math.pow(a.radius + b.radius, 2) * 0.25);
          const r = Math.sqrt(r2);
          const f = GRAVITATIONAL_CONSTANT / (r2 * r);
          accX[i] += f * b.mass * dx;
          accY[i] += f * b.mass * dy;
          accX[j] -= f * a.mass * dx;
          accY[j] -= f * a.mass * dy;
        }
      }
      for (let i = 0; i < gravityBodies.length; i++) {
        const gb = gravityBodies[i];
        if (gb.isStatic) continue;
        gb.vx += accX[i] * subDt;
        gb.vy += accY[i] * subDt;
        gb.x += gb.vx * subDt;
        gb.y += gb.vy * subDt;
      }
    } else if (gravityBodies.length === 1 && !gravityBodies[0].isStatic) {
      gravityBodies[0].x += gravityBodies[0].vx * subDt;
      gravityBodies[0].y += gravityBodies[0].vy * subDt;
    }

    // 2. Integrate SimObject kinematics under gravity
    for (const obj of objects) {
      if (!obj.isStatic) {
        const g = getGravitationalFieldAt(obj.x, obj.y, gravityBodies, env.labGravityY);
        obj.vx += g.x * subDt;
        obj.vy += g.y * subDt;
        obj.x += obj.vx * subDt;
        obj.y += obj.vy * subDt;
        obj.angle += obj.omega * subDt;
      }
      // Stress decays gradually between impacts
      obj.stressPa = obj.stressPa * Math.exp(-subDt * 4.0);
    }

    // 3. Fluid shallow-water wave solver
    for (const obj of objects) {
      if (obj.kind === 'fluid') {
        const N = obj.waveHeights?.length || 48;
        if (!obj.waveHeights || obj.waveHeights.length !== N) {
          obj.waveHeights = new Array(N).fill(0);
          obj.waveVelocities = new Array(N).fill(0);
        }
        const h = obj.waveHeights;
        const v = obj.waveVelocities!;
        const c = obj.waveSpeed ?? 0.8;
        const dx = obj.width / Math.max(1, N - 1);
        const cfl = Math.min(0.45, (c * subDt) / Math.max(1e-4, dx));
        const c2 = cfl * cfl;
        const damping = Math.exp(-0.25 * subDt);
        const nextV = v.slice();
        for (let i = 1; i < N - 1; i++) {
          const lap = h[i - 1] - 2 * h[i] + h[i + 1];
          nextV[i] = (v[i] + lap * (c2 / Math.max(1e-6, subDt))) * damping;
        }
        for (let i = 1; i < N - 1; i++) {
          h[i] += nextV[i] * subDt;
          // Clamp wave height to container bounds
          h[i] = Math.max(-obj.height * 0.35, Math.min(obj.height * 0.35, h[i]));
        }
        obj.waveVelocities = nextV;
      }
    }

    // 4. Collisions, energy transfer, stress & brittle fracture
    const newlyCreatedShards: SimObject[] = [];
    const fracturedIds = new Set<string>();

    for (let i = 0; i < objects.length; i++) {
      for (let j = i + 1; j < objects.length; j++) {
        const a = objects[i];
        const b = objects[j];
        if (a.isStatic && b.isStatic) continue;
        if (fracturedIds.has(a.id) || fracturedIds.has(b.id)) continue;
        // Slits/detectors/fluids don't shatter rigid solids as rigid walls unless appropriate
        if (a.kind === 'detector' || b.kind === 'detector') continue;

        const ra = getBoundingRadius(a);
        const rb = getBoundingRadius(b);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist > ra + rb) continue;

        // Detailed penetration test
        const contact = resolveContactGeometry(a, b);
        if (!contact) continue;

        const { nx, ny, depth, contactX, contactY } = contact;

        // Fluid splash interaction
        if (a.kind === 'fluid' || b.kind === 'fluid') {
          const fluid = a.kind === 'fluid' ? a : b;
          const solid = a.kind === 'fluid' ? b : a;
          if (fluid.waveVelocities && fluid.waveHeights) {
            const relX = (solid.x - (fluid.x - fluid.width * 0.5)) / Math.max(1e-6, fluid.width);
            const idx = Math.max(1, Math.min(fluid.waveHeights.length - 2, Math.floor(relX * fluid.waveHeights.length)));
            fluid.waveVelocities[idx] -= Math.min(2.5, Math.abs(solid.vy) * 0.5 + 0.3);
            if (!solid.isStatic) {
              solid.vx *= Math.exp(-1.5 * subDt);
              solid.vy *= Math.exp(-2.5 * subDt);
            }
          }
          continue;
        }

        const matA = materialsMap.get(a.materialId);
        const matB = materialsMap.get(b.materialId);
        if (!matA || !matB) continue;

        const invMassA = a.isStatic ? 0 : 1 / Math.max(1e-6, a.mass);
        const invMassB = b.isStatic ? 0 : 1 / Math.max(1e-6, b.mass);
        const invMassSum = invMassA + invMassB;
        if (invMassSum <= 0) continue;

        // Positional correction
        const corr = (Math.max(depth - 1e-4, 0) / invMassSum) * 0.85;
        if (!a.isStatic) {
          a.x -= nx * corr * invMassA;
          a.y -= ny * corr * invMassA;
        }
        if (!b.isStatic) {
          b.x += nx * corr * invMassB;
          b.y += ny * corr * invMassB;
        }

        const rAx = contactX - a.x;
        const rAy = contactY - a.y;
        const rBx = contactX - b.x;
        const rBy = contactY - b.y;

        const vAx = a.vx - a.omega * rAy;
        const vAy = a.vy + a.omega * rAx;
        const vBx = b.vx - b.omega * rBy;
        const vBy = b.vy + b.omega * rBx;

        const relVx = vBx - vAx;
        const relVy = vBy - vAy;
        const velAlongNormal = relVx * nx + relVy * ny;

        if (velAlongNormal > 0) continue;

        const invIa = a.isStatic ? 0 : 1 / Math.max(1e-8, computeInertia(a));
        const invIb = b.isStatic ? 0 : 1 / Math.max(1e-8, computeInertia(b));

        const rACrossN = rAx * ny - rAy * nx;
        const rBCrossN = rBx * ny - rBy * nx;
        const denom = invMassSum + rACrossN * rACrossN * invIa + rBCrossN * rBCrossN * invIb;

        const e = Math.min(matA.restitution, matB.restitution);
        const jImp = (-(1 + e) * velAlongNormal) / Math.max(1e-12, denom);

        const impX = jImp * nx;
        const impY = jImp * ny;

        if (!a.isStatic) {
          a.vx -= impX * invMassA;
          a.vy -= impY * invMassA;
          a.omega -= (rAx * impY - rAy * impX) * invIa;
        }
        if (!b.isStatic) {
          b.vx += impX * invMassB;
          b.vy += impY * invMassB;
          b.omega += (rBx * impY - rBy * impX) * invIb;
        }

        // Compute effective impact stress: sigma ~ sqrt(E* * rho_eff) * |v_n| (1D elastic shock impedance)
        const eStar = (matA.youngsModulus * matB.youngsModulus) / Math.max(1, matA.youngsModulus + matB.youngsModulus);
        const impSpeed = Math.abs(velAlongNormal);
        const stressA = Math.sqrt(eStar * matA.density) * impSpeed * 0.08;
        const stressB = Math.sqrt(eStar * matB.density) * impSpeed * 0.08;

        a.stressPa = Math.max(a.stressPa, stressA);
        b.stressPa = Math.max(b.stressPa, stressB);

        // Inelastic kinetic energy dissipated as thermal heating
        const dissipatedJ = 0.5 * (1 - e * e) * (impSpeed * impSpeed) / invMassSum;
        if (dissipatedJ > 0) {
          const heatA = 0.5 * dissipatedJ;
          const heatB = 0.5 * dissipatedJ;
          a.temperature += heatA / Math.max(1, a.mass * matA.specificHeat);
          b.temperature += heatB / Math.max(1, b.mass * matB.specificHeat);
        }

        // Conductive heat exchange on contact
        const avgK = (matA.thermalConductivity * matB.thermalConductivity) /
          Math.max(1e-4, matA.thermalConductivity + matB.thermalConductivity);
        const heatFlow = avgK * (b.temperature - a.temperature) * subDt * 0.2;
        if (!a.isStatic) a.temperature += heatFlow / Math.max(1, a.mass * matA.specificHeat);
        if (!b.isStatic) b.temperature -= heatFlow / Math.max(1, b.mass * matB.specificHeat);

        // Evaluate brittle fracture or plastic deformation
        const tryFracture = (target: SimObject, mat: Material, stress: number, impactDirX: number, impactDirY: number) => {
          if (env.fractureModel === 'plastic_yield' || mat.brittleness < 0.65) {
            if (stress > mat.tensileStrength) {
              target.plasticStrain += (stress - mat.tensileStrength) / Math.max(1, mat.youngsModulus);
            }
            return;
          }
          if ((target.fractureDepth ?? 0) >= 2) return;
          if (target.mass < 0.02) return;
          if (stress <= mat.tensileStrength) return;

          const poly =
            target.kind === 'circle'
              ? circleToPolygon(target.x, target.y, target.radius, 14)
              : getObjectWorldPolygon(target);
          const fragMode = env.fractureModel === 'radial_impact' ? 'radial_impact' : 'voronoi_brittle';
          const shardPolys = fracturePolygonAtImpact(poly, contactX, contactY, fragMode, 9, objects.length + newlyCreatedShards.length);
          if (shardPolys.length < 2) return;

          const totalArea = Math.max(1e-9, polygonArea(poly));
          fracturedIds.add(target.id);
          fractureEvents++;

          shardPolys.forEach((sPoly, idx) => {
            const area = polygonArea(sPoly);
            const centroid = polygonCentroid(sPoly);
            const localVerts = sPoly.map((p) => ({ x: p.x - centroid.x, y: p.y - centroid.y }));
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
            for (const lv of localVerts) {
              if (lv.x < minX) minX = lv.x;
              if (lv.x > maxX) maxX = lv.x;
              if (lv.y < minY) minY = lv.y;
              if (lv.y > maxY) maxY = lv.y;
            }
            const massFrac = Math.max(0.03, area / totalArea);
            const outDx = centroid.x - contactX;
            const outDy = centroid.y - contactY;
            const outLen = Math.max(1e-5, Math.hypot(outDx, outDy));
            const burstSpeed = Math.min(8.0, impSpeed * 0.25 + 0.45);

            newlyCreatedShards.push({
              id: `${target.id}_shard_${idx}_${Math.round(Math.random() * 1e5)}`,
              name: `${target.name} Shard`,
              kind: 'polygon',
              materialId: target.materialId,
              x: centroid.x,
              y: centroid.y,
              vx: target.vx + (outDx / outLen) * burstSpeed + impactDirX * impSpeed * 0.12,
              vy: target.vy + (outDy / outLen) * burstSpeed + impactDirY * impSpeed * 0.12,
              angle: 0,
              omega: (Math.random() - 0.5) * 4.5,
              isStatic: false,
              radius: Math.max(maxX - minX, maxY - minY) * 0.5,
              width: maxX - minX,
              height: maxY - minY,
              vertices: localVerts,
              baseRadius: Math.max(maxX - minX, maxY - minY) * 0.5,
              baseWidth: maxX - minX,
              baseHeight: maxY - minY,
              baseVertices: localVerts.map((v) => ({ ...v })),
              mass: Math.max(0.01, target.mass * massFrac),
              temperature: target.temperature,
              absorbedPowerW: 0,
              stressPa: stress * 0.6,
              plasticStrain: 0,
              isMolten: target.isMolten,
              fracturedFromId: target.id,
              fractureDepth: (target.fractureDepth ?? 0) + 1,
            });
          });
        };

        tryFracture(a, matA, stressA, -nx, -ny);
        tryFracture(b, matB, stressB, nx, ny);
      }
    }

    if (fracturedIds.size > 0) {
      objects = objects.filter((o) => !fracturedIds.has(o.id)).concat(newlyCreatedShards);
    }
  }

  // 5. Thermal heating, radiative/convective cooling, melting & thermal expansion (once per step)
  for (const obj of objects) {
    const mat = materialsMap.get(obj.materialId);
    if (!mat) continue;

    // Heat input from optical absorption + internal heater element
    const heatPower = (obj.absorbedPowerW || 0) + (obj.heaterPowerW || 0);
    // Radiative + convective cooling power
    const surfaceArea = obj.kind === 'circle' ? 2 * Math.PI * obj.radius : 2 * (obj.width + obj.height);
    const radPower = mat.emissivity * STEFAN_BOLTZMANN * surfaceArea * (Math.pow(obj.temperature, 4) - Math.pow(env.ambientTempK, 4));
    const hConv = env.atmosphereEnabled ? 12 * env.atmospherePressureAtm : 0.5; // W/(m^2·K)
    const convPower = hConv * surfaceArea * (obj.temperature - env.ambientTempK);

    const netPower = heatPower - radPower - convPower;
    const heatCapacity = Math.max(0.5, obj.mass * mat.specificHeat);
    // Thermal step scaling: allow visible thermal equilibration when dt is small or normal
    const effThermalDt = Math.min(dt, 5.0);
    obj.temperature = Math.max(2.7, obj.temperature + (netPower * effThermalDt) / heatCapacity);
    obj.isMolten = obj.temperature >= mat.meltingTemp;

    // Linear thermal expansion ΔL / L0 = α_L (T - T0)
    const dT = obj.temperature - 293.15;
    const expansionFactor = Math.max(0.5, Math.min(2.5, 1 + mat.thermalExpansion * dT));
    obj.radius = obj.baseRadius * expansionFactor;
    obj.width = obj.baseWidth * expansionFactor;
    obj.height = obj.baseHeight * expansionFactor;
    if (obj.baseVertices && obj.vertices) {
      obj.vertices = obj.baseVertices.map((v) => ({
        x: v.x * expansionFactor,
        y: v.y * expansionFactor,
      }));
    }
  }

  return { objects, gravityBodies, fractureEvents };
}

/**
 * Contact geometry between circle-circle, circle-polygon, and polygon-polygon (SAT).
 */
function resolveContactGeometry(
  a: SimObject,
  b: SimObject
): { nx: number; ny: number; depth: number; contactX: number; contactY: number } | null {
  if (a.kind === 'circle' && b.kind === 'circle') {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy);
    const sumR = a.radius + b.radius;
    if (dist >= sumR || dist < 1e-12) return null;
    const nx = dx / dist;
    const ny = dy / dist;
    return {
      nx,
      ny,
      depth: sumR - dist,
      contactX: a.x + nx * a.radius,
      contactY: a.y + ny * a.radius,
    };
  }

  if (a.kind === 'circle' || b.kind === 'circle') {
    const circle = a.kind === 'circle' ? a : b;
    const polyObj = a.kind === 'circle' ? b : a;
    const poly = getObjectWorldPolygon(polyObj);
    let bestDist = Infinity;
    let bestPt: Vec2 = { x: circle.x, y: circle.y };

    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i];
      const p2 = poly[(i + 1) % poly.length];
      const ex = p2.x - p1.x;
      const ey = p2.y - p1.y;
      const len2 = ex * ex + ey * ey;
      const t = len2 > 1e-12 ? Math.max(0, Math.min(1, ((circle.x - p1.x) * ex + (circle.y - p1.y) * ey) / len2)) : 0;
      const cx = p1.x + t * ex;
      const cy = p1.y + t * ey;
      const d = Math.hypot(circle.x - cx, circle.y - cy);
      if (d < bestDist) {
        bestDist = d;
        bestPt = { x: cx, y: cy };
      }
    }

    if (bestDist >= circle.radius) return null;
    let nx = bestPt.x - circle.x;
    let ny = bestPt.y - circle.y;
    const len = Math.hypot(nx, ny);
    if (len < 1e-10) {
      nx = polyObj.x - circle.x;
      ny = polyObj.y - circle.y;
      const l2 = Math.max(1e-10, Math.hypot(nx, ny));
      nx /= l2;
      ny /= l2;
    } else {
      nx /= len;
      ny /= len;
    }
    const sign = a.kind === 'circle' ? 1 : -1;
    return {
      nx: nx * sign,
      ny: ny * sign,
      depth: circle.radius - bestDist,
      contactX: bestPt.x,
      contactY: bestPt.y,
    };
  }

  // Polygon vs Polygon SAT
  const polyA = getObjectWorldPolygon(a);
  const polyB = getObjectWorldPolygon(b);
  let minOverlap = Infinity;
  let bestNx = 0;
  let bestNy = 0;

  const testAxes = (poly: Vec2[]) => {
    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i];
      const p2 = poly[(i + 1) % poly.length];
      const ex = p2.x - p1.x;
      const ey = p2.y - p1.y;
      const len = Math.hypot(ex, ey);
      if (len < 1e-12) continue;
      const ax = -ey / len;
      const ay = ex / len;

      let minA = Infinity, maxA = -Infinity;
      for (const p of polyA) {
        const proj = p.x * ax + p.y * ay;
        if (proj < minA) minA = proj;
        if (proj > maxA) maxA = proj;
      }
      let minB = Infinity, maxB = -Infinity;
      for (const p of polyB) {
        const proj = p.x * ax + p.y * ay;
        if (proj < minB) minB = proj;
        if (proj > maxB) maxB = proj;
      }
      const overlap = Math.min(maxA, maxB) - Math.max(minA, minB);
      if (overlap <= 0) return false;
      if (overlap < minOverlap) {
        minOverlap = overlap;
        bestNx = ax;
        bestNy = ay;
      }
    }
    return true;
  };

  if (!testAxes(polyA)) return null;
  if (!testAxes(polyB)) return null;

  const dirX = b.x - a.x;
  const dirY = b.y - a.y;
  if (dirX * bestNx + dirY * bestNy < 0) {
    bestNx = -bestNx;
    bestNy = -bestNy;
  }

  return {
    nx: bestNx,
    ny: bestNy,
    depth: minOverlap,
    contactX: 0.5 * (a.x + b.x),
    contactY: 0.5 * (a.y + b.y),
  };
}
