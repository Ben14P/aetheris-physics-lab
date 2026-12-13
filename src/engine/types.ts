export type MaterialCategory = 'transparent' | 'metal' | 'dielectric_opaque' | 'fluid' | 'custom';

export interface Material {
  id: string;
  name: string;
  category: MaterialCategory;
  isCustom?: boolean;
  isTransparent: boolean;
  isFluid?: boolean;

  // Optical properties
  cauchyA: number; // n(λ) = A + B/λ^2 + C/λ^4 (λ in µm)
  cauchyB: number;
  cauchyC: number;
  dn_dT: number; // K^-1 thermo-optic coefficient
  absorptionCoeff: number; // m^-1 base Beer-Lambert alpha
  spectralTint?: [number, number, number]; // Optional RGB transmission multiplier
  reflectivity: number; // Base specular reflectivity (0..1 for metals; Fresnel governs dielectrics)
  roughness: number; // Surface roughness (0..1)

  // Thermal properties
  density: number; // kg/m^3
  thermalConductivity: number; // W/(m·K)
  specificHeat: number; // J/(kg·K)
  meltingTemp: number; // K
  thermalExpansion: number; // K^-1 linear coefficient alpha_L
  emissivity: number; // 0..1 radiative emissivity

  // Mechanical & fracture properties
  youngsModulus: number; // Pa
  tensileStrength: number; // Pa (fracture threshold)
  restitution: number; // 0..1 coefficient of restitution
  brittleness: number; // 0..1 (>0.65 brittle fracture, <0.65 plastic/elastic deformation)

  // Visual presentation color (base)
  color: string;
}

export type OpticalMode = 'hybrid' | 'geometric' | 'wave' | 'photon' | 'relativistic';
export type FractureModel = 'voronoi_brittle' | 'radial_impact' | 'plastic_yield';

export type SimObjectKind =
  | 'circle'
  | 'box'
  | 'prism'
  | 'polygon'
  | 'lens'
  | 'mirror'
  | 'slit'
  | 'thinFilm'
  | 'fluid'
  | 'detector'
  | 'heater';

export type LensProfile = 'biconvex' | 'biconcave' | 'plano_convex' | 'plano_concave' | 'meniscus';

export interface SimObject {
  id: string;
  name: string;
  kind: SimObjectKind;
  materialId: string;

  // Spatial transform (SI meters, radians)
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  omega: number;
  isStatic: boolean;

  // Base dimensions (SI meters)
  radius: number; // for circle / sphere
  width: number; // for box / mirror / slit / fluid / detector / heater / lens thickness
  height: number; // for box / mirror / slit / fluid / detector / heater / lens aperture
  vertices?: Array<{ x: number; y: number }>; // local-space polygon vertices for prism / shard

  // Reference dimensions at T0 = 293.15 K for thermal expansion
  baseRadius: number;
  baseWidth: number;
  baseHeight: number;
  baseVertices?: Array<{ x: number; y: number }>;

  // Lens / Mirror specific parameters
  lensProfile?: LensProfile;
  radiusOfCurvature1?: number; // R1 (m, positive = convex toward left)
  radiusOfCurvature2?: number; // R2 (m, negative = convex toward right)
  mirrorCurvature?: number; // 0 = flat, >0 concave, <0 convex (1/R)

  // Slit / Diffraction parameters
  slitCount?: number; // 1, 2, or grating
  slitWidth?: number; // a (m)
  slitSeparation?: number; // d (m)

  // Thin film parameters
  filmThicknessNm?: number; // nm

  // Fluid surface heightfield (relative vertical displacements along width)
  waveHeights?: number[];
  waveVelocities?: number[];
  waveSpeed?: number; // c_w m/s

  // Thermal & Mechanical state
  mass: number; // kg
  temperature: number; // K
  absorbedPowerW: number; // W instantaneous optical power absorbed
  heaterPowerW?: number; // W internal heating element
  stressPa: number; // Peak mechanical stress (Pa)
  plasticStrain: number; // Accumulated plastic deformation
  isMolten: boolean;
  fracturedFromId?: string;
  fractureDepth?: number;

  // Detector readout state
  detectedPowerW?: number;
  detectedPhotons?: number;
  detectedRayCount?: number;
  lastDetectedWavelengthNm?: number;
  lastDopplerShiftNm?: number;
}

export type LightSourceType =
  | 'laser'
  | 'point'
  | 'spotlight'
  | 'directional'
  | 'area'
  | 'flashlight'
  | 'pulsed'
  | 'bulb';

export type EmissionMode = 'continuous' | 'pulsed' | 'synchronized';

export interface LightSource {
  id: string;
  name: string;
  type: LightSourceType;
  enabled: boolean;

  // Kinematics (supports moving Doppler sources!)
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number; // radians

  // Optical properties
  wavelengthNm: number;
  polychromatic?: boolean; // e.g., bulb or white-light dispersion
  powerWatts: number;
  intensity: number; // multiplier 0.1..10
  beamDiameter: number; // m
  spreadAngleDeg: number; // cone angle for spotlight/flashlight
  divergenceDeg: number; // angular divergence
  polarizationDeg: number; // 0 = p-polarized (in-plane), 90 = s-polarized
  pulseDurationS: number;
  pulseRepFreqHz: number;
  emissionMode: EmissionMode;
  rayCount: number;
  colorTempK?: number; // for physical bulb blackbody spectrum
}

export type GravityBodyType = 'planet' | 'star' | 'neutron_star' | 'black_hole';

export interface GravityBody {
  id: string;
  name: string;
  type: GravityBodyType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  mass: number; // kg
  radius: number; // m
  spin: number; // dimensionless Kerr spin parameter a* in [-0.99, 0.99]
  temperature: number; // K
  isStatic: boolean;
}

export interface RaySegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  wavelengthNm: number;
  powerW: number;
  bounce: number;
  isReflected?: boolean;
  isTIR?: boolean;
  isRelativistic?: boolean;
  timeDelayS?: number;
  // Curved relativistic / atmospheric path points
  polyline?: Array<{ x: number; y: number }>;
  // Surface interaction diagnostics
  hitNormal?: { x: number; y: number };
  hitPoint?: { x: number; y: number };
  angleIncidenceDeg?: number;
  angleRefractionDeg?: number;
}

export interface PhotonPacket {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  wavelengthNm: number;
  energyJ: number;
  bounces: number;
  trail: Array<{ x: number; y: number }>;
  alive: boolean;
  detected?: boolean;
}

export interface WaveInterferenceField {
  originX: number;
  originY: number;
  width: number;
  height: number;
  cols: number;
  rows: number;
  intensities: Float32Array; // normalized [0..1]
  screenProfile: number[]; // intensity profile along right edge
  wavelengthNm: number;
  fringeSpacingM: number;
}

export interface EnvironmentConfig {
  opticalMode: OpticalMode;
  fractureModel: FractureModel;
  ambientTempK: number; // K
  labGravityY: number; // m/s^2 (default 0 for top-down optical bench, -9.81 for drop tests)
  atmosphereEnabled: boolean;
  atmospherePreset: 'vacuum' | 'earth_stp' | 'mars_co2' | 'dense_haze' | 'mirage_desert';
  atmospherePressureAtm: number;
  thermalGradientKPerM: number; // dT/dy for mirage refraction
  rayleighStrength: number; // 0..5
  mieStrength: number; // 0..5
  turbulenceStrength: number; // 0..1
  maxRayBounces: number;
  enableFresnelSplitting: boolean;
  enableDispersion: boolean;
  enableRelativisticLensing: boolean;
  strongFieldRelativity: boolean; // true = Schwarzschild strong-field, false = weak-field PPN
  enableFiniteLightSpeed: boolean; // propagate wavefronts at exact c/n for ultra-slow time scales
}

export interface OverlayConfig {
  showGrid: boolean;
  showRays: boolean;
  showRayNormals: boolean;
  showWavefronts: boolean;
  showThermalMap: boolean;
  showStressMap: boolean;
  showSpacetimeGrid: boolean;
  showGravityVectors: boolean;
  showVelocityVectors: boolean;
  showFocalPoints: boolean;
  showLabels: boolean;
}

export interface TelemetrySample {
  tSim: number;
  tReal: number;
  selectedSpeed: number;
  selectedTempK: number;
  selectedRefractiveIndex: number;
  selectedMass: number;
  selectedGravityG: number;
  totalOpticalPowerW: number;
  detectorPowerW: number;
  detectorPhotons: number;
  detectedWavelengthNm: number;
  systemKineticEnergyJ: number;
}

export interface ExperimentPreset {
  id: string;
  name: string;
  category: 'Optics' | 'Wave & Quantum' | 'Relativity & Gravity' | 'Thermal & Mechanics' | 'Fluids & Atmosphere';
  summary: string;
  approximationNote?: string;
  recommendedTimeScale: number;
  recommendedTimeStep: number;
  camera: { x: number; y: number; pixelsPerMeter: number };
  environment: Partial<EnvironmentConfig>;
  overlays: Partial<OverlayConfig>;
  objects: SimObject[];
  lights: LightSource[];
  gravityBodies: GravityBody[];
}
