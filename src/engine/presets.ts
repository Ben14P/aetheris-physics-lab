import { ASTRONOMICAL_UNIT, EARTH_MASS, SOLAR_MASS, SPEED_OF_LIGHT } from './constants';
import {
  EnvironmentConfig,
  ExperimentPreset,
  GravityBody,
  GravityBodyType,
  LightSource,
  LightSourceType,
  Material,
  OverlayConfig,
  SimObject,
  SimObjectKind,
} from './types';

export const DEFAULT_ENVIRONMENT: EnvironmentConfig = {
  opticalMode: 'hybrid',
  fractureModel: 'voronoi_brittle',
  ambientTempK: 293.15,
  labGravityY: 0,
  atmosphereEnabled: false,
  atmospherePreset: 'vacuum',
  atmospherePressureAtm: 1.0,
  thermalGradientKPerM: 0,
  rayleighStrength: 0.4,
  mieStrength: 0.2,
  turbulenceStrength: 0,
  maxRayBounces: 10,
  enableFresnelSplitting: true,
  enableDispersion: true,
  enableRelativisticLensing: true,
  strongFieldRelativity: true,
  enableFiniteLightSpeed: true,
};

export const DEFAULT_OVERLAYS: OverlayConfig = {
  showGrid: true,
  showRays: true,
  showRayNormals: false,
  showWavefronts: false,
  showThermalMap: false,
  showStressMap: false,
  showSpacetimeGrid: true,
  showGravityVectors: false,
  showVelocityVectors: false,
  showFocalPoints: true,
  showLabels: true,
};

export function createSimObject(
  kind: SimObjectKind,
  x: number,
  y: number,
  material: Material,
  overrides: Partial<SimObject> = {}
): SimObject {
  const id = `obj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const radius = overrides.radius ?? 0.5;
  const width = overrides.width ?? (kind === 'mirror' || kind === 'slit' || kind === 'thinFilm' ? 0.08 : kind === 'lens' ? 0.28 : 1.0);
  const height = overrides.height ?? (kind === 'lens' || kind === 'mirror' || kind === 'slit' ? 1.8 : 0.8);

  let vertices = overrides.vertices;
  if (kind === 'prism' && !vertices) {
    const s = 0.85;
    vertices = [
      { x: 0, y: s * 0.65 },
      { x: -s * 0.58, y: -s * 0.45 },
      { x: s * 0.58, y: -s * 0.45 },
    ];
  }

  const area =
    kind === 'circle'
      ? Math.PI * radius * radius
      : vertices
        ? 0.5 * width * height
        : width * height;
  const mass = overrides.mass ?? Math.max(0.05, area * material.density * 0.05);

  const labelMap: Record<SimObjectKind, string> = {
    circle: 'Sphere',
    box: 'Block',
    prism: 'Equilateral Prism',
    polygon: 'Polygon',
    lens: 'Optical Lens',
    mirror: 'Mirror',
    slit: 'Diffraction Slit',
    thinFilm: 'Thin Film Coating',
    fluid: 'Water Tank',
    detector: 'Optical Detector',
    heater: 'Thermal Heater',
  };

  const baseObj: SimObject = {
    id,
    name: overrides.name ?? `${material.name.split(' ')[0]} ${labelMap[kind]}`,
    kind,
    materialId: material.id,
    x,
    y,
    vx: 0,
    vy: 0,
    angle: 0,
    omega: 0,
    isStatic: kind === 'slit' || kind === 'detector' || kind === 'fluid' || kind === 'heater' || kind === 'lens' || kind === 'mirror',
    radius,
    width,
    height,
    vertices,
    baseRadius: radius,
    baseWidth: width,
    baseHeight: height,
    baseVertices: vertices ? vertices.map((v) => ({ ...v })) : undefined,
    lensProfile: kind === 'lens' ? 'biconvex' : undefined,
    radiusOfCurvature1: kind === 'lens' ? 1.4 : undefined,
    radiusOfCurvature2: kind === 'lens' ? -1.4 : undefined,
    mirrorCurvature: kind === 'mirror' ? 0 : undefined,
    slitCount: kind === 'slit' ? 2 : undefined,
    slitWidth: kind === 'slit' ? 0.12 : undefined,
    slitSeparation: kind === 'slit' ? 0.45 : undefined,
    filmThicknessNm: kind === 'thinFilm' ? 266 : undefined,
    waveHeights: kind === 'fluid' ? new Array(56).fill(0) : undefined,
    waveVelocities: kind === 'fluid' ? new Array(56).fill(0) : undefined,
    waveSpeed: kind === 'fluid' ? 1.1 : undefined,
    mass,
    temperature: 293.15,
    absorbedPowerW: 0,
    heaterPowerW: kind === 'heater' ? 1500 : 0,
    stressPa: 0,
    plasticStrain: 0,
    isMolten: false,
    ...overrides,
  };

  return baseObj;
}

export function createLightSource(
  type: LightSourceType,
  x: number,
  y: number,
  overrides: Partial<LightSource> = {}
): LightSource {
  const id = `light_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const nameMap: Record<LightSourceType, string> = {
    laser: 'Laser Emitter',
    point: 'Point Source',
    spotlight: 'Spotlight',
    directional: 'Collimated Beam',
    area: 'Area Emitter',
    flashlight: 'Flashlight',
    pulsed: 'Pulsed Laser',
    bulb: 'Incandescent Bulb',
  };

  return {
    id,
    name: overrides.name ?? nameMap[type],
    type,
    enabled: true,
    x,
    y,
    vx: 0,
    vy: 0,
    angle: 0,
    wavelengthNm: type === 'bulb' ? 580 : 532,
    polychromatic: type === 'bulb',
    powerWatts: type === 'laser' || type === 'pulsed' ? 5.0 : 25.0,
    intensity: 1.0,
    beamDiameter: type === 'laser' || type === 'pulsed' ? 0.08 : type === 'directional' || type === 'area' ? 1.2 : 0.25,
    spreadAngleDeg: type === 'spotlight' ? 35 : type === 'flashlight' ? 24 : 15,
    divergenceDeg: type === 'laser' ? 0 : 0.5,
    polarizationDeg: 45,
    pulseDurationS: 0.25,
    pulseRepFreqHz: 2.0,
    emissionMode: type === 'pulsed' ? 'pulsed' : 'continuous',
    rayCount: type === 'point' || type === 'bulb' ? 28 : type === 'laser' || type === 'pulsed' ? 5 : 15,
    colorTempK: type === 'bulb' ? 3200 : undefined,
    ...overrides,
  };
}

export function createGravityBody(
  type: GravityBodyType,
  x: number,
  y: number,
  overrides: Partial<GravityBody> = {}
): GravityBody {
  const id = `grav_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const defaults: Record<GravityBodyType, { name: string; mass: number; radius: number; temp: number }> = {
    planet: { name: 'Earth-Mass Planet', mass: EARTH_MASS, radius: 6.371e6, temp: 288 },
    star: { name: 'Solar-Mass Star', mass: SOLAR_MASS, radius: 6.96e8, temp: 5778 },
    neutron_star: { name: 'Neutron Star', mass: 1.8 * SOLAR_MASS, radius: 1.2e4, temp: 6e5 },
    black_hole: { name: 'Stellar Black Hole', mass: 10 * SOLAR_MASS, radius: 29532, temp: 0.00001 },
  };
  const d = defaults[type];
  return {
    id,
    name: overrides.name ?? d.name,
    type,
    x,
    y,
    vx: 0,
    vy: 0,
    mass: overrides.mass ?? d.mass,
    radius: overrides.radius ?? d.radius,
    spin: overrides.spin ?? (type === 'black_hole' ? 0.35 : 0),
    temperature: overrides.temperature ?? d.temp,
    isStatic: overrides.isStatic ?? true,
    ...overrides,
  };
}

export function buildExperimentPresets(materialsMap: Map<string, Material>): ExperimentPreset[] {
  const mat = (id: string) => materialsMap.get(id) ?? Array.from(materialsMap.values())[0];

  // 1. Laser through Glass Sphere
  const sphereObj = createSimObject('circle', 0.4, 0, mat('glass_crown'), {
    name: 'Crown Glass Sphere',
    radius: 0.9,
    isStatic: true,
  });
  const sphereLaser = createLightSource('laser', -2.8, 0.38, {
    name: '532 nm Green Laser',
    wavelengthNm: 532,
    beamDiameter: 0.14,
    rayCount: 7,
    powerWatts: 10,
  });

  // 2. Multiple Internal Reflections (Optical Cavities / Diamond)
  const tirBlock = createSimObject('box', 0.3, 0, mat('diamond'), {
    name: 'Diamond Light Guide',
    width: 2.8,
    height: 0.55,
    isStatic: true,
  });
  const tirLaser = createLightSource('laser', -2.1, -0.08, {
    name: '450 nm Blue Laser',
    wavelengthNm: 450,
    angle: 0.48,
    beamDiameter: 0.04,
    rayCount: 3,
    powerWatts: 8,
  });

  // 3. Light passing through a Prism (Chromatic Dispersion)
  const prismObj = createSimObject('prism', 0.1, 0, mat('glass_flint'), {
    name: 'SF11 Flint Prism',
    isStatic: true,
    vertices: [
      { x: 0, y: 0.9 },
      { x: -0.85, y: -0.58 },
      { x: s0(0.85), y: -0.58 },
    ],
  });
  const whiteLaser = createLightSource('laser', -2.7, 0.15, {
    name: 'Polychromatic White Beam',
    polychromatic: true,
    wavelengthNm: 550,
    angle: -0.05,
    beamDiameter: 0.08,
    rayCount: 15,
    powerWatts: 15,
  });

  // 4. Diffraction through a narrow opening (Single & Double Slit)
  const slitObj = createSimObject('slit', -0.4, 0, mat('black_absorber'), {
    name: 'Double-Slit Aperture',
    width: 0.1,
    height: 2.6,
    slitCount: 2,
    slitWidth: 0.1,
    slitSeparation: 0.42,
    isStatic: true,
  });
  const slitLaser = createLightSource('directional', -2.5, 0, {
    name: 'Coherent 532 nm Wavefront',
    wavelengthNm: 532,
    beamDiameter: 1.4,
    rayCount: 18,
    powerWatts: 12,
  });
  const slitDetector = createSimObject('detector', 2.4, 0, mat('black_absorber'), {
    name: 'Interference Screen',
    width: 0.12,
    height: 2.6,
    isStatic: true,
  });

  // 5. Two-Wave Interference
  const waveSrc1 = createLightSource('point', -1.4, 0.55, {
    name: 'Coherent Source A',
    wavelengthNm: 532,
    rayCount: 16,
    powerWatts: 10,
  });
  const waveSrc2 = createLightSource('point', -1.4, -0.55, {
    name: 'Coherent Source B',
    wavelengthNm: 532,
    rayCount: 16,
    powerWatts: 10,
  });

  // 6. Light Bending Around a Massive Object (Gravitational Lensing)
  const lensStar = createGravityBody('star', 0.2, 0, {
    name: 'Compact Massive Lens (4000 M☉)',
    mass: 4000 * SOLAR_MASS,
    radius: 3.0e7, // Scaled compact star for visible deflection
  });
  const starRays = createLightSource('directional', -2.8e8, 0, {
    name: 'Distant Quasar Light',
    wavelengthNm: 488,
    beamDiameter: 2.6e8,
    rayCount: 19,
    powerWatts: 50,
  });

  // 7. Binary Gravitational Lensing
  const binA = createGravityBody('black_hole', 0.0, 6.5e7, {
    name: 'Binary Lens A (18,000 M☉)',
    mass: 18000 * SOLAR_MASS,
    radius: (2 * 6.6743e-11 * 18000 * SOLAR_MASS) / (SPEED_OF_LIGHT * SPEED_OF_LIGHT),
    vy: 0,
    vx: 2.8e7,
    isStatic: false,
  });
  const binB = createGravityBody('black_hole', 0.0, -6.5e7, {
    name: 'Binary Lens B (18,000 M☉)',
    mass: 18000 * SOLAR_MASS,
    radius: (2 * 6.6743e-11 * 18000 * SOLAR_MASS) / (SPEED_OF_LIGHT * SPEED_OF_LIGHT),
    vy: 0,
    vx: -2.8e7,
    isStatic: false,
  });
  const binRays = createLightSource('directional', -3.0e8, 0, {
    name: 'Background Source Array',
    wavelengthNm: 589,
    beamDiameter: 3.0e8,
    rayCount: 22,
    powerWatts: 60,
  });

  // 8. Black Hole Photon Sphere
  const bhMass = 50000 * SOLAR_MASS; // r_s ≈ 147,660 km = 1.477e8 m
  const bhRs = (2 * 6.6743e-11 * bhMass) / (SPEED_OF_LIGHT * SPEED_OF_LIGHT);
  const bhMain = createGravityBody('black_hole', 0.3e8, 0, {
    name: 'Black Hole (50,000 M☉)',
    mass: bhMass,
    radius: bhRs,
    spin: 0.65,
    isStatic: true,
  });
  const bhLaserFan = createLightSource('directional', -4.2e8, 1.8e8, {
    name: 'Grazing Photon Probe',
    wavelengthNm: 450,
    beamDiameter: 4.0e8,
    rayCount: 26,
    powerWatts: 80,
  });

  // 9. Thermal Expansion of a Metal Object
  const copperRod = createSimObject('box', 0, 0, mat('copper'), {
    name: 'Copper Test Bar',
    width: 2.4,
    height: 0.45,
    temperature: 293.15,
    isStatic: true,
  });
  const heater = createSimObject('heater', 0, -0.35, mat('ceramic'), {
    name: 'Induction Heater (40 kW)',
    width: 1.8,
    height: 0.16,
    heaterPowerW: 45000,
    temperature: 1200,
    isStatic: true,
  });
  const highPowerLaser = createLightSource('laser', -2.6, 0.25, {
    name: 'High-Power Heating Laser (5 kW)',
    wavelengthNm: 650,
    powerWatts: 5000,
    beamDiameter: 0.12,
    rayCount: 5,
    angle: -0.06,
  });

  // 10. Heating Glass & Thermo-Optic Refractive-Index Drift
  const heatedFlint = createSimObject('prism', 0, 0, mat('glass_flint'), {
    name: 'Heated SF11 Prism (dn/dT)',
    temperature: 293.15,
    heaterPowerW: 12000,
    isStatic: true,
    vertices: [
      { x: 0, y: 0.9 },
      { x: -0.85, y: -0.58 },
      { x: 0.85, y: -0.58 },
    ],
  });
  const probeLaser = createLightSource('laser', -2.5, 0.12, {
    name: '632.8 nm HeNe Probe',
    wavelengthNm: 632.8,
    beamDiameter: 0.04,
    rayCount: 3,
    powerWatts: 5,
  });
  const driftDetector = createSimObject('detector', 2.4, -0.65, mat('black_absorber'), {
    name: 'Refraction Angle Sensor',
    width: 0.14,
    height: 1.5,
    isStatic: true,
  });

  // 11. Light Passing Through Shattered Glass
  const glassPane = createSimObject('box', 0.2, 0, mat('glass_standard'), {
    name: 'Target Glass Pane',
    width: 0.38,
    height: 1.9,
    isStatic: false,
    mass: 1.6,
  });
  const steelImpactor = createSimObject('circle', -1.8, 0.05, mat('steel'), {
    name: 'Steel Impactor',
    radius: 0.22,
    vx: 14.0,
    vy: 0,
    mass: 2.5,
    isStatic: false,
  });
  const shatterLaser = createLightSource('directional', -2.6, 0, {
    name: '650 nm Diagnostics Beam',
    wavelengthNm: 650,
    beamDiameter: 1.5,
    rayCount: 16,
    powerWatts: 12,
  });

  // 12. Comparing Impacts Across Materials (Glass vs Ceramic vs Steel vs Rubber)
  const targetGlass = createSimObject('box', 1.2, 1.0, mat('glass_standard'), {
    name: 'Soda-Lime Glass',
    width: 0.35,
    height: 0.65,
    isStatic: false,
    mass: 0.9,
  });
  const targetCeramic = createSimObject('box', 1.2, 0.15, mat('ceramic'), {
    name: 'Alumina Ceramic',
    width: 0.35,
    height: 0.65,
    isStatic: false,
    mass: 1.4,
  });
  const targetRubber = createSimObject('box', 1.2, -0.75, mat('rubber'), {
    name: 'Vulcanized Rubber',
    width: 0.35,
    height: 0.65,
    isStatic: false,
    mass: 0.6,
  });
  const proj1 = createSimObject('circle', -1.5, 1.0, mat('steel'), {
    name: 'Impactor 1',
    radius: 0.16,
    vx: 12,
    mass: 1.5,
    isStatic: false,
  });
  const proj2 = createSimObject('circle', -1.5, 0.15, mat('steel'), {
    name: 'Impactor 2',
    radius: 0.16,
    vx: 12,
    mass: 1.5,
    isStatic: false,
  });
  const proj3 = createSimObject('circle', -1.5, -0.75, mat('steel'), {
    name: 'Impactor 3',
    radius: 0.16,
    vx: 12,
    mass: 1.5,
    isStatic: false,
  });

  // 13. Convex Lens Focal-Length Experiment
  const biconvex = createSimObject('lens', -0.2, 0, mat('glass_crown'), {
    name: 'Biconvex Crown Lens (R=1.3 m)',
    width: 0.28,
    height: 1.85,
    lensProfile: 'biconvex',
    radiusOfCurvature1: 1.3,
    radiusOfCurvature2: -1.3,
    isStatic: true,
  });
  const lensCollimated = createLightSource('directional', -2.6, 0, {
    name: 'Collimated Test Beam',
    wavelengthNm: 532,
    beamDiameter: 1.5,
    rayCount: 15,
    powerWatts: 10,
  });

  // 14. Doppler Effect with Moving Light Source
  const movingSource = createLightSource('laser', -2.2, 0, {
    name: 'Relativistic Emitter (0.35c)',
    wavelengthNm: 532,
    vx: 0.35 * SPEED_OF_LIGHT,
    vy: 0,
    beamDiameter: 0.18,
    rayCount: 7,
    powerWatts: 15,
  });
  const dopplerDetector = createSimObject('detector', 2.3, 0, mat('black_absorber'), {
    name: 'Spectrometer Sensor',
    width: 0.15,
    height: 1.6,
    isStatic: true,
  });

  // 15. Water Tank Surface Waves & Refraction
  const waterTank = createSimObject('fluid', 0, -0.45, mat('water'), {
    name: 'Water Ripple Tank',
    width: 4.8,
    height: 1.5,
    isStatic: true,
    waveHeights: Array.from({ length: 56 }, (_, i) => Math.sin((i / 55) * Math.PI * 5) * 0.08),
    waveVelocities: Array.from({ length: 56 }, (_, i) => Math.cos((i / 55) * Math.PI * 5) * 0.25),
    waveSpeed: 1.4,
  });
  const waterLaser = createLightSource('spotlight', -1.8, 1.35, {
    name: 'Air-Water Spotlight',
    wavelengthNm: 488,
    angle: -0.62,
    spreadAngleDeg: 28,
    rayCount: 17,
    powerWatts: 20,
  });

  // 16. Atmospheric Mirage & Scattering
  const mirageLaser = createLightSource('laser', -3.0, 0.45, {
    name: 'Horizon Grazing Beam',
    wavelengthNm: 589,
    angle: -0.07,
    beamDiameter: 0.15,
    rayCount: 9,
    powerWatts: 12,
  });
  const mirageGround = createSimObject('box', 0, -0.8, mat('concrete'), {
    name: 'Sun-Heated Desert Surface',
    width: 6.5,
    height: 0.3,
    temperature: 345,
    isStatic: true,
  });

  return [
    {
      id: 'glass_sphere',
      name: 'Laser Through Glass Sphere',
      category: 'Optics',
      summary: 'Traces Fresnel partial reflection, Snell refraction, Beer-Lambert absorption, and internal caustics through a crown glass sphere.',
      recommendedTimeScale: 1,
      recommendedTimeStep: 1 / 60,
      camera: { x: 0.2, y: 0, pixelsPerMeter: 145 },
      environment: { ...DEFAULT_ENVIRONMENT, enableFiniteLightSpeed: false },
      overlays: { ...DEFAULT_OVERLAYS, showRayNormals: true },
      objects: [sphereObj],
      lights: [sphereLaser],
      gravityBodies: [],
    },
    {
      id: 'internal_reflections',
      name: 'Multiple Internal Reflections',
      category: 'Optics',
      summary: 'Total internal reflection waveguide trapping a 450 nm blue laser inside a high-index diamond slab (n ≈ 2.44).',
      recommendedTimeScale: 1,
      recommendedTimeStep: 1 / 60,
      camera: { x: 0.1, y: 0, pixelsPerMeter: 155 },
      environment: { ...DEFAULT_ENVIRONMENT, maxRayBounces: 18, enableFiniteLightSpeed: false },
      overlays: { ...DEFAULT_OVERLAYS },
      objects: [tirBlock],
      lights: [tirLaser],
      gravityBodies: [],
    },
    {
      id: 'prism_dispersion',
      name: 'Chromatic Dispersion in Flint Prism',
      category: 'Optics',
      summary: 'Polychromatic light separating by wavelength inside an SF11 flint prism via Cauchy dispersion equations.',
      recommendedTimeScale: 1,
      recommendedTimeStep: 1 / 60,
      camera: { x: 0.2, y: 0, pixelsPerMeter: 145 },
      environment: { ...DEFAULT_ENVIRONMENT, enableDispersion: true, enableFiniteLightSpeed: false },
      overlays: { ...DEFAULT_OVERLAYS },
      objects: [prismObj],
      lights: [whiteLaser],
      gravityBodies: [],
    },
    {
      id: 'slit_diffraction',
      name: 'Double-Slit Diffraction & Interference',
      category: 'Wave & Quantum',
      summary: 'Huygens-Fresnel wave superposition through an adjustable dual-slit aperture producing constructive/destructive fringes.',
      approximationNote: 'Wave interference uses scaled Fraunhofer aperture geometry so fringes are clearly resolved alongside geometric rays.',
      recommendedTimeScale: 1,
      recommendedTimeStep: 1 / 60,
      camera: { x: 0.3, y: 0, pixelsPerMeter: 140 },
      environment: { ...DEFAULT_ENVIRONMENT, opticalMode: 'wave', enableFiniteLightSpeed: false },
      overlays: { ...DEFAULT_OVERLAYS, showWavefronts: true },
      objects: [slitObj, slitDetector],
      lights: [slitLaser],
      gravityBodies: [],
    },
    {
      id: 'two_wave_interference',
      name: 'Two-Wave Coherent Interference',
      category: 'Wave & Quantum',
      summary: 'Two coherent 532 nm sources interfering across 2D space, showing nodal lines and phase superposition.',
      recommendedTimeScale: 1,
      recommendedTimeStep: 1 / 60,
      camera: { x: 0.2, y: 0, pixelsPerMeter: 145 },
      environment: { ...DEFAULT_ENVIRONMENT, opticalMode: 'wave', enableFiniteLightSpeed: false },
      overlays: { ...DEFAULT_OVERLAYS, showWavefronts: true },
      objects: [],
      lights: [waveSrc1, waveSrc2],
      gravityBodies: [],
    },
    {
      id: 'gravitational_lensing',
      name: 'Gravitational Lensing & Einstein Bending',
      category: 'Relativity & Gravity',
      summary: 'Null-geodesic ray integration bending distant light around a compact massive star, forming focal caustics.',
      approximationNote: 'Uses strong-field Schwarzschild null-geodesic curvature around a compact 4,000 M☉ test mass.',
      recommendedTimeScale: 1,
      recommendedTimeStep: 1 / 60,
      camera: { x: 0, y: 0, pixelsPerMeter: 1.2e-6 },
      environment: {
        ...DEFAULT_ENVIRONMENT,
        opticalMode: 'relativistic',
        enableRelativisticLensing: true,
        strongFieldRelativity: true,
        enableFiniteLightSpeed: false,
      },
      overlays: { ...DEFAULT_OVERLAYS, showSpacetimeGrid: true },
      objects: [],
      lights: [starRays],
      gravityBodies: [lensStar],
    },
    {
      id: 'binary_lensing',
      name: 'Binary Gravitational Lensing',
      category: 'Relativity & Gravity',
      summary: 'Orbiting binary black holes dynamically distorting spacetime curvature and splitting incoming light trajectories.',
      recommendedTimeScale: 1,
      recommendedTimeStep: 1 / 60,
      camera: { x: 0, y: 0, pixelsPerMeter: 1.05e-6 },
      environment: {
        ...DEFAULT_ENVIRONMENT,
        opticalMode: 'relativistic',
        enableRelativisticLensing: true,
        strongFieldRelativity: true,
        enableFiniteLightSpeed: false,
      },
      overlays: { ...DEFAULT_OVERLAYS, showSpacetimeGrid: true, showVelocityVectors: true },
      objects: [],
      lights: [binRays],
      gravityBodies: [binA, binB],
    },
    {
      id: 'black_hole_photon_sphere',
      name: 'Black Hole Photon Sphere',
      category: 'Relativity & Gravity',
      summary: 'Grazing photons near a Kerr black hole demonstrating event horizon capture (r_s) and photon sphere orbiting (1.5 r_s).',
      recommendedTimeScale: 1,
      recommendedTimeStep: 1 / 60,
      camera: { x: 0, y: 0, pixelsPerMeter: 8.5e-7 },
      environment: {
        ...DEFAULT_ENVIRONMENT,
        opticalMode: 'relativistic',
        enableRelativisticLensing: true,
        strongFieldRelativity: true,
        enableFiniteLightSpeed: false,
      },
      overlays: { ...DEFAULT_OVERLAYS, showSpacetimeGrid: true },
      objects: [],
      lights: [bhLaserFan],
      gravityBodies: [bhMain],
    },
    {
      id: 'thermal_expansion',
      name: 'Thermal Expansion of Copper',
      category: 'Thermal & Mechanics',
      summary: 'Heats a copper bar via induction heater and high-power laser, visibly expanding dimensions via ΔL/L₀ = α·ΔT.',
      recommendedTimeScale: 1,
      recommendedTimeStep: 1 / 30,
      camera: { x: 0, y: 0, pixelsPerMeter: 145 },
      environment: { ...DEFAULT_ENVIRONMENT, enableFiniteLightSpeed: false },
      overlays: { ...DEFAULT_OVERLAYS, showThermalMap: true },
      objects: [copperRod, heater],
      lights: [highPowerLaser],
      gravityBodies: [],
    },
    {
      id: 'thermo_optic_glass',
      name: 'Heating Glass & Refractive Drift',
      category: 'Thermal & Mechanics',
      summary: 'Heats an SF11 flint prism (dn/dT = 1.1×10⁻⁵ K⁻¹) while measuring beam deflection shift on the detector.',
      recommendedTimeScale: 1,
      recommendedTimeStep: 1 / 30,
      camera: { x: 0.1, y: -0.1, pixelsPerMeter: 145 },
      environment: { ...DEFAULT_ENVIRONMENT, enableFiniteLightSpeed: false },
      overlays: { ...DEFAULT_OVERLAYS, showThermalMap: true },
      objects: [heatedFlint, driftDetector],
      lights: [probeLaser],
      gravityBodies: [],
    },
    {
      id: 'shattered_glass_optics',
      name: 'Light Through Shattered Glass',
      category: 'Thermal & Mechanics',
      summary: 'Steel impactor fractures a glass pane into individual dynamic shards; every shard continues refracting and reflecting the laser.',
      approximationNote: 'Brittle fracture uses Voronoi stress-cell fragmentation at the impact site while preserving exact Cauchy glass properties on every shard.',
      recommendedTimeScale: 0.15,
      recommendedTimeStep: 1 / 240,
      camera: { x: 0.2, y: 0, pixelsPerMeter: 140 },
      environment: { ...DEFAULT_ENVIRONMENT, fractureModel: 'voronoi_brittle', enableFiniteLightSpeed: false },
      overlays: { ...DEFAULT_OVERLAYS, showStressMap: true },
      objects: [glassPane, steelImpactor],
      lights: [shatterLaser],
      gravityBodies: [],
    },
    {
      id: 'material_impact_comparison',
      name: 'Material Impact Comparison',
      category: 'Thermal & Mechanics',
      summary: 'Side-by-side collision comparison between brittle glass, alumina ceramic, and elastic vulcanized rubber.',
      recommendedTimeScale: 0.18,
      recommendedTimeStep: 1 / 240,
      camera: { x: 0, y: 0.1, pixelsPerMeter: 140 },
      environment: { ...DEFAULT_ENVIRONMENT, fractureModel: 'voronoi_brittle', enableFiniteLightSpeed: false },
      overlays: { ...DEFAULT_OVERLAYS, showStressMap: true, showVelocityVectors: true },
      objects: [targetGlass, targetCeramic, targetRubber, proj1, proj2, proj3],
      lights: [],
      gravityBodies: [],
    },
    {
      id: 'convex_lens_focal',
      name: 'Convex Lens Focal-Length Bench',
      category: 'Optics',
      summary: 'Collimated 532 nm beam converging through a biconvex N-BK7 lens with computed thick-lens focal point markers.',
      recommendedTimeScale: 1,
      recommendedTimeStep: 1 / 60,
      camera: { x: 0.4, y: 0, pixelsPerMeter: 135 },
      environment: { ...DEFAULT_ENVIRONMENT, enableFiniteLightSpeed: false },
      overlays: { ...DEFAULT_OVERLAYS, showFocalPoints: true },
      objects: [biconvex],
      lights: [lensCollimated],
      gravityBodies: [],
    },
    {
      id: 'doppler_shift',
      name: 'Relativistic Doppler Light Source',
      category: 'Wave & Quantum',
      summary: 'A source travelling at 0.35c emits 532 nm green light blueshifted toward violet/blue in the forward direction.',
      recommendedTimeScale: 1e-9,
      recommendedTimeStep: 1e-11,
      camera: { x: 0, y: 0, pixelsPerMeter: 135 },
      environment: { ...DEFAULT_ENVIRONMENT, enableFiniteLightSpeed: true },
      overlays: { ...DEFAULT_OVERLAYS, showVelocityVectors: true },
      objects: [dopplerDetector],
      lights: [movingSource],
      gravityBodies: [],
    },
    {
      id: 'water_surface_waves',
      name: 'Water Surface Waves & Refraction',
      category: 'Fluids & Atmosphere',
      summary: 'Shallow-water wave tank dynamically refracting and shimmering an incoming 488 nm cyan spotlight.',
      recommendedTimeScale: 1,
      recommendedTimeStep: 1 / 60,
      camera: { x: 0, y: 0.1, pixelsPerMeter: 130 },
      environment: { ...DEFAULT_ENVIRONMENT, enableFiniteLightSpeed: false },
      overlays: { ...DEFAULT_OVERLAYS },
      objects: [waterTank],
      lights: [waterLaser],
      gravityBodies: [],
    },
    {
      id: 'atmospheric_mirage',
      name: 'Atmospheric Mirage & Scattering',
      category: 'Fluids & Atmosphere',
      summary: 'Strong thermal gradient (dT/dy) creates continuous refractive-index air curvature, bending grazing light upward like a desert mirage.',
      approximationNote: 'Thermal gradient dT/dy is amplified to 22,000 K/m so atmospheric eikonal curvature is visible across a 6 m laboratory span.',
      recommendedTimeScale: 1,
      recommendedTimeStep: 1 / 60,
      camera: { x: 0, y: 0, pixelsPerMeter: 125 },
      environment: {
        ...DEFAULT_ENVIRONMENT,
        atmosphereEnabled: true,
        atmospherePreset: 'mirage_desert',
        atmospherePressureAtm: 1.0,
        thermalGradientKPerM: -22000,
        rayleighStrength: 1.5,
        mieStrength: 0.8,
        turbulenceStrength: 0.15,
        enableFiniteLightSpeed: false,
      },
      overlays: { ...DEFAULT_OVERLAYS, showThermalMap: true },
      objects: [mirageGround],
      lights: [mirageLaser],
      gravityBodies: [],
    },
  ];
}

function s0(v: number): number {
  return v;
}
