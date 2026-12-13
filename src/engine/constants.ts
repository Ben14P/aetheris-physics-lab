// Exact SI Physical Constants (CODATA 2018 / IAU)
export const SPEED_OF_LIGHT = 299_792_458; // m/s (exact)
export const GRAVITATIONAL_CONSTANT = 6.67430e-11; // m^3 kg^-1 s^-2
export const PLANCK_CONSTANT = 6.62607015e-34; // J·s (exact)
export const BOLTZMANN_CONSTANT = 1.380649e-23; // J/K (exact)
export const STEFAN_BOLTZMANN = 5.670374419e-8; // W m^-2 K^-4
export const SOLAR_MASS = 1.98847e30; // kg
export const EARTH_MASS = 5.97219e24; // kg
export const ASTRONOMICAL_UNIT = 1.495978707e11; // m

export const LASER_WAVELENGTH_PRESETS = [
  { name: 'UV-A', wavelengthNm: 365 },
  { name: 'Violet', wavelengthNm: 405 },
  { name: 'Blue', wavelengthNm: 450 },
  { name: 'Cyan', wavelengthNm: 488 },
  { name: 'Green', wavelengthNm: 532 },
  { name: 'Yellow (Na D)', wavelengthNm: 589 },
  { name: 'Orange', wavelengthNm: 612 },
  { name: 'Red (HeNe)', wavelengthNm: 632.8 },
  { name: 'Deep Red', wavelengthNm: 650 },
  { name: 'Near-IR', wavelengthNm: 850 },
];

export const TIME_SCALE_PRESETS = [
  { label: '10 s / s', value: 10 },
  { label: '1 s / s', value: 1 },
  { label: '100 ms / s', value: 1e-1 },
  { label: '1 ms / s', value: 1e-3 },
  { label: '1 µs / s', value: 1e-6 },
  { label: '10 ns / s', value: 1e-8 },
  { label: '1 ns / s', value: 1e-9 },
  { label: '100 ps / s', value: 1e-10 },
  { label: '10 ps / s', value: 1e-11 },
];

export const SPATIAL_SCALE_PRESETS = [
  { label: 'Nanometer (nm)', metersPerGrid: 1e-8, pixelsPerMeter: 1e10 },
  { label: 'Micrometer (µm)', metersPerGrid: 1e-5, pixelsPerMeter: 1e7 },
  { label: 'Millimeter (mm)', metersPerGrid: 1e-2, pixelsPerMeter: 1e4 },
  { label: 'Centimeter (cm)', metersPerGrid: 0.1, pixelsPerMeter: 1e3 },
  { label: 'Meter (m)', metersPerGrid: 1, pixelsPerMeter: 120 },
  { label: 'Kilometer (km)', metersPerGrid: 1e3, pixelsPerMeter: 0.12 },
  { label: 'Planetary (Mm)', metersPerGrid: 1e7, pixelsPerMeter: 1.2e-5 },
  { label: 'Astronomical (AU)', metersPerGrid: 1e10, pixelsPerMeter: 1e-9 },
];

/**
 * Converts wavelength in nanometers (380-780 nm visible, plus UV/IR false color)
 * into an RGB color string using Bruton's visible spectrum approximation.
 */
export function wavelengthToRGB(wavelengthNm: number, alpha = 1): { r: number; g: number; b: number; css: string; band: string } {
  let r = 0;
  let g = 0;
  let b = 0;
  let factor = 0;
  let band = 'Visible';

  if (wavelengthNm < 380) {
    band = 'UV (False Color)';
    r = 0.55;
    g = 0.25;
    b = 0.95;
    factor = 0.75;
  } else if (wavelengthNm >= 380 && wavelengthNm < 440) {
    r = -(wavelengthNm - 440) / (440 - 380);
    g = 0.0;
    b = 1.0;
  } else if (wavelengthNm >= 440 && wavelengthNm < 490) {
    r = 0.0;
    g = (wavelengthNm - 440) / (490 - 440);
    b = 1.0;
  } else if (wavelengthNm >= 490 && wavelengthNm < 510) {
    r = 0.0;
    g = 1.0;
    b = -(wavelengthNm - 510) / (510 - 490);
  } else if (wavelengthNm >= 510 && wavelengthNm < 580) {
    r = (wavelengthNm - 510) / (580 - 510);
    g = 1.0;
    b = 0.0;
  } else if (wavelengthNm >= 580 && wavelengthNm < 645) {
    r = 1.0;
    g = -(wavelengthNm - 645) / (645 - 580);
    b = 0.0;
  } else if (wavelengthNm >= 645 && wavelengthNm <= 780) {
    r = 1.0;
    g = 0.0;
    b = 0.0;
  } else {
    band = 'IR (False Color)';
    r = 0.85;
    g = 0.15;
    b = 0.15;
    factor = 0.65;
  }

  if (wavelengthNm >= 380 && wavelengthNm <= 780) {
    if (wavelengthNm >= 380 && wavelengthNm < 420) {
      factor = 0.3 + (0.7 * (wavelengthNm - 380)) / (420 - 380);
    } else if (wavelengthNm >= 420 && wavelengthNm < 701) {
      factor = 1.0;
    } else if (wavelengthNm >= 701 && wavelengthNm <= 780) {
      factor = 0.3 + (0.7 * (780 - wavelengthNm)) / (780 - 700);
    }
  }

  const gamma = 0.8;
  const R = Math.round(r === 0 ? 0 : 255 * Math.pow(r * factor, gamma));
  const G = Math.round(g === 0 ? 0 : 255 * Math.pow(g * factor, gamma));
  const B = Math.round(b === 0 ? 0 : 255 * Math.pow(b * factor, gamma));

  return {
    r: R,
    g: G,
    b: B,
    css: alpha < 1 ? `rgba(${R}, ${G}, ${B}, ${alpha})` : `rgb(${R}, ${G}, ${B})`,
    band,
  };
}

export function photonEnergyJ(wavelengthNm: number): number {
  const lambdaM = Math.max(1e-12, wavelengthNm * 1e-9);
  return (PLANCK_CONSTANT * SPEED_OF_LIGHT) / lambdaM;
}

export function photonEnergyEv(wavelengthNm: number): number {
  return photonEnergyJ(wavelengthNm) / 1.602176634e-19;
}

export function wavelengthToFrequencyHz(wavelengthNm: number): number {
  return SPEED_OF_LIGHT / Math.max(1e-12, wavelengthNm * 1e-9);
}

/**
 * Formats a distance in meters with appropriate SI prefix from nm to AU.
 */
export function formatDistanceSI(meters: number, decimals = 3): string {
  const abs = Math.abs(meters);
  if (abs === 0) return '0 m';
  if (abs >= 0.1 * ASTRONOMICAL_UNIT) {
    return `${(meters / ASTRONOMICAL_UNIT).toFixed(decimals)} AU`;
  }
  if (abs >= 1e6) {
    return `${(meters / 1e6).toFixed(decimals)} Mm`;
  }
  if (abs >= 1e3) {
    return `${(meters / 1e3).toFixed(decimals)} km`;
  }
  if (abs >= 1) {
    return `${meters.toFixed(decimals)} m`;
  }
  if (abs >= 1e-2) {
    return `${(meters * 1e2).toFixed(decimals)} cm`;
  }
  if (abs >= 1e-3) {
    return `${(meters * 1e3).toFixed(decimals)} mm`;
  }
  if (abs >= 1e-6) {
    return `${(meters * 1e6).toFixed(decimals)} µm`;
  }
  if (abs >= 1e-9) {
    return `${(meters * 1e9).toFixed(decimals)} nm`;
  }
  return `${meters.toExponential(2)} m`;
}

export function formatTimeSI(seconds: number): string {
  const abs = Math.abs(seconds);
  if (abs === 0) return '0.000 s';
  if (abs >= 3600) return `${(seconds / 3600).toFixed(3)} h`;
  if (abs >= 60) return `${(seconds / 60).toFixed(3)} min`;
  if (abs >= 1) return `${seconds.toFixed(4)} s`;
  if (abs >= 1e-3) return `${(seconds * 1e3).toFixed(3)} ms`;
  if (abs >= 1e-6) return `${(seconds * 1e6).toFixed(3)} µs`;
  if (abs >= 1e-9) return `${(seconds * 1e9).toFixed(3)} ns`;
  if (abs >= 1e-12) return `${(seconds * 1e12).toFixed(3)} ps`;
  return `${seconds.toExponential(3)} s`;
}

export function formatScientific(value: number, unit = '', sig = 3): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  let numStr: string;
  if (abs === 0) {
    numStr = '0';
  } else if (abs >= 1e5 || abs < 1e-3) {
    numStr = value.toExponential(sig - 1);
  } else {
    numStr = value.toPrecision(sig);
  }
  return unit ? `${numStr} ${unit}` : numStr;
}

/**
 * Calibrated temperature heatmap colormap (Inferno-inspired scientific scale:
 * 200 K deep indigo -> 300 K dark slate/blue -> 600 K violet-red -> 1200 K orange -> 2500 K+ bright yellow-white)
 */
export function temperatureToColor(tempK: number, minK = 250, maxK = 1800, alpha = 0.85): string {
  const t = Math.max(0, Math.min(1, (tempK - minK) / Math.max(1, maxK - minK)));
  let r = 0;
  let g = 0;
  let b = 0;
  if (t < 0.25) {
    const u = t / 0.25;
    r = Math.round(18 + u * 65);
    g = Math.round(35 + u * 10);
    b = Math.round(110 + u * 50);
  } else if (t < 0.5) {
    const u = (t - 0.25) / 0.25;
    r = Math.round(83 + u * 120);
    g = Math.round(45 + u * 15);
    b = Math.round(160 - u * 80);
  } else if (t < 0.75) {
    const u = (t - 0.5) / 0.25;
    r = Math.round(203 + u * 47);
    g = Math.round(60 + u * 105);
    b = Math.round(80 - u * 60);
  } else {
    const u = (t - 0.75) / 0.25;
    r = Math.round(250 + u * 5);
    g = Math.round(165 + u * 85);
    b = Math.round(20 + u * 180);
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
