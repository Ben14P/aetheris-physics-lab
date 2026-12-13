import React from 'react';
import { Copy, Trash2, Zap } from 'lucide-react';
import {
  formatDistanceSI,
  formatScientific,
  LASER_WAVELENGTH_PRESETS,
  photonEnergyEv,
  SOLAR_MASS,
  SPEED_OF_LIGHT,
  wavelengthToFrequencyHz,
  wavelengthToRGB,
} from '../engine/constants';
import { getRefractiveIndex } from '../engine/materials';
import { computeLensMetrics } from '../engine/opticsEngine';
import { getBlackHoleMetrics } from '../engine/physicsEngine';
import { EmissionMode, GravityBody, LensProfile, LightSource, Material, SimObject } from '../engine/types';
import { SelectionItem } from './LabCanvas';

interface InspectorPanelProps {
  selection: SelectionItem[];
  objects: SimObject[];
  lights: LightSource[];
  gravityBodies: GravityBody[];
  materials: Material[];
  onUpdateObject: (id: string, patch: Partial<SimObject>) => void;
  onUpdateLight: (id: string, patch: Partial<LightSource>) => void;
  onUpdateGravity: (id: string, patch: Partial<GravityBody>) => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  selection,
  objects,
  lights,
  gravityBodies,
  materials,
  onUpdateObject,
  onUpdateLight,
  onUpdateGravity,
  onDuplicateSelected,
  onDeleteSelected,
}) => {
  if (selection.length === 0) {
    return (
      <aside className="w-[320px] shrink-0 bg-[#0B0F17] border-l border-slate-800/90 p-4 flex flex-col justify-between overflow-y-auto">
        <div>
          <h2 className="text-sm font-semibold text-slate-200 mb-2">Properties Inspector</h2>
          <p className="text-xs text-slate-400 leading-relaxed mb-4">
            Select any object, light emitter, lens, fluid tank, detector, or gravitational body on the canvas to inspect and modify its physical parameters in real time.
          </p>
          <div className="border-t border-slate-800 pt-3 space-y-2 text-xs text-slate-400">
            <div className="font-medium text-slate-300">Workspace Controls</div>
            <div>· Drag items directly in world space</div>
            <div>· Shift+Click or drag box to multi-select</div>
            <div>· Drag handles to rotate or resize</div>
            <div>· Scroll wheel to zoom from nm to AU</div>
            <div>· Alt+Drag or Middle-Drag to pan</div>
          </div>
        </div>
        <div className="border-t border-slate-800 pt-3 text-[11px] font-mono text-slate-500">
          <div>c = 299,792,458 m/s</div>
          <div>G = 6.67430×10⁻¹¹ m³/kg·s²</div>
        </div>
      </aside>
    );
  }

  if (selection.length > 1) {
    return (
      <aside className="w-[320px] shrink-0 bg-[#0B0F17] border-l border-slate-800/90 p-4 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-200">{selection.length} Items Selected</h2>
          <div className="flex gap-1.5">
            <button
              onClick={onDuplicateSelected}
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
              title="Duplicate selected"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={onDeleteSelected}
              className="p-1.5 rounded bg-rose-950/70 hover:bg-rose-900 text-rose-300"
              title="Delete selected"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        <p className="text-xs text-slate-400">
          Drag any selected item on the stage to move the entire group together, or click an individual item to edit specific parameters.
        </p>
      </aside>
    );
  }

  const sel = selection[0];

  if (sel.kind === 'light') {
    const src = lights.find((l) => l.id === sel.id);
    if (!src) return null;
    const rgb = wavelengthToRGB(src.wavelengthNm);
    const freqTHz = wavelengthToFrequencyHz(src.wavelengthNm) / 1e12;
    const eV = photonEnergyEv(src.wavelengthNm);
    const speedFracC = Math.hypot(src.vx, src.vy) / SPEED_OF_LIGHT;

    return (
      <aside className="w-[320px] shrink-0 bg-[#0B0F17] border-l border-slate-800/90 flex flex-col h-full overflow-hidden">
        <InspectorHeader
          title={src.name}
          subtitle={`Light Source · ${src.type}`}
          onDuplicate={onDuplicateSelected}
          onDelete={onDeleteSelected}
        />
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
          <label className="flex items-center justify-between bg-slate-900/70 border border-slate-800 rounded px-2.5 py-2 cursor-pointer">
            <span className="font-medium text-slate-200">Emitter Enabled</span>
            <input
              type="checkbox"
              checked={src.enabled}
              onChange={(e) => onUpdateLight(src.id, { enabled: e.target.checked })}
            />
          </label>

          {/* Coordinates & Kinematics */}
          <Section title="Position & Doppler Velocity">
            <div className="grid grid-cols-2 gap-2">
              <NumField label="X (m)" value={src.x} step={0.05} onChange={(v) => onUpdateLight(src.id, { x: v })} />
              <NumField label="Y (m)" value={src.y} step={0.05} onChange={(v) => onUpdateLight(src.id, { y: v })} />
              <NumField
                label="Angle (°)"
                value={(src.angle * 180) / Math.PI}
                step={1}
                onChange={(v) => onUpdateLight(src.id, { angle: (v * Math.PI) / 180 })}
              />
              <NumField
                label="Ray Count"
                value={src.rayCount}
                step={1}
                onChange={(v) => onUpdateLight(src.id, { rayCount: Math.max(1, Math.min(96, Math.round(v))) })}
              />
            </div>
            <div className="grid grid-cols-2 gap-2 mt-2">
              <NumField label="Vx (m/s)" value={src.vx} step={1e6} onChange={(v) => onUpdateLight(src.id, { vx: v })} />
              <NumField label="Vy (m/s)" value={src.vy} step={1e6} onChange={(v) => onUpdateLight(src.id, { vy: v })} />
            </div>
            <div className="mt-1.5 text-[11px] font-mono text-slate-400">
              Speed: {(speedFracC * 100).toFixed(3)}% c
            </div>
          </Section>

          {/* Wavelength & Spectrum */}
          <Section title="Spectrum & Wavelength">
            <label className="flex items-center justify-between text-xs text-slate-300 mb-2 cursor-pointer">
              <span>Polychromatic / White Spectrum</span>
              <input
                type="checkbox"
                checked={!!src.polychromatic}
                onChange={(e) => onUpdateLight(src.id, { polychromatic: e.target.checked })}
              />
            </label>
            <div className="flex items-center justify-between mb-1">
              <span className="text-slate-400">Wavelength (λ)</span>
              <span className="font-mono font-semibold" style={{ color: rgb.css }}>
                {src.wavelengthNm.toFixed(1)} nm
              </span>
            </div>
            <input
              type="range"
              min={300}
              max={1000}
              step={1}
              value={src.wavelengthNm}
              onChange={(e) => onUpdateLight(src.id, { wavelengthNm: Number(e.target.value), polychromatic: false })}
              className="w-full mb-2"
            />
            <div className="flex flex-wrap gap-1 mb-2">
              {LASER_WAVELENGTH_PRESETS.slice(1, 8).map((p) => (
                <button
                  key={p.name}
                  onClick={() => onUpdateLight(src.id, { wavelengthNm: p.wavelengthNm, polychromatic: false })}
                  className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-slate-900 border border-slate-800 hover:border-cyan-500 text-slate-300"
                >
                  {p.wavelengthNm}
                </button>
              ))}
            </div>
            <div className="text-[11px] font-mono text-slate-400 space-y-0.5">
              <div>f = {freqTHz.toFixed(2)} THz</div>
              <div>E_photon = {eV.toFixed(3)} eV</div>
            </div>
          </Section>

          {/* Power, Beam Geometry & Polarization */}
          <Section title="Beam Geometry & Power">
            <div className="grid grid-cols-2 gap-2">
              <NumField label="Power (W)" value={src.powerWatts} step={1} onChange={(v) => onUpdateLight(src.id, { powerWatts: Math.max(0, v) })} />
              <NumField label="Intensity" value={src.intensity} step={0.1} onChange={(v) => onUpdateLight(src.id, { intensity: Math.max(0.05, v) })} />
              <NumField label="Diameter (m)" value={src.beamDiameter} step={0.02} onChange={(v) => onUpdateLight(src.id, { beamDiameter: Math.max(0.001, v) })} />
              <NumField label="Divergence (°)" value={src.divergenceDeg} step={0.2} onChange={(v) => onUpdateLight(src.id, { divergenceDeg: Math.max(0, v) })} />
            </div>
            {(src.type === 'spotlight' || src.type === 'flashlight') && (
              <div className="mt-2">
                <div className="flex justify-between text-slate-400 mb-1">
                  <span>Cone Spread Angle</span>
                  <span className="font-mono text-slate-200">{src.spreadAngleDeg.toFixed(1)}°</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={150}
                  step={1}
                  value={src.spreadAngleDeg}
                  onChange={(e) => onUpdateLight(src.id, { spreadAngleDeg: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
            )}
            <div className="mt-2">
              <div className="flex justify-between text-slate-400 mb-1">
                <span>Linear Polarization (0°=p, 90°=s)</span>
                <span className="font-mono text-slate-200">{src.polarizationDeg.toFixed(0)}°</span>
              </div>
              <input
                type="range"
                min={0}
                max={90}
                step={1}
                value={src.polarizationDeg}
                onChange={(e) => onUpdateLight(src.id, { polarizationDeg: Number(e.target.value) })}
                className="w-full"
              />
            </div>
          </Section>

          {/* Emission & Pulse Timing */}
          <Section title="Emission & Pulse Timing">
            <select
              value={src.emissionMode}
              onChange={(e) => onUpdateLight(src.id, { emissionMode: e.target.value as EmissionMode })}
              className="w-full bg-[#07090E] border border-slate-800 rounded px-2 py-1.5 text-xs text-slate-200 mb-2"
            >
              <option value="continuous">Continuous Wave (CW)</option>
              <option value="pulsed">Pulsed Emission</option>
              <option value="synchronized">Synchronized Source</option>
            </select>
            <div className="grid grid-cols-2 gap-2">
              <NumField
                label="Pulse Width (s)"
                value={src.pulseDurationS}
                step={0.05}
                onChange={(v) => onUpdateLight(src.id, { pulseDurationS: Math.max(1e-12, v) })}
              />
              <NumField
                label="Rep Freq (Hz)"
                value={src.pulseRepFreqHz}
                step={0.5}
                onChange={(v) => onUpdateLight(src.id, { pulseRepFreqHz: Math.max(0.01, v) })}
              />
            </div>
          </Section>
        </div>
      </aside>
    );
  }

  if (sel.kind === 'gravity') {
    const gb = gravityBodies.find((g) => g.id === sel.id);
    if (!gb) return null;
    const { rs, rPhotonStatic, rPhotonPrograde } = getBlackHoleMetrics(gb);
    const solarMasses = gb.mass / SOLAR_MASS;

    return (
      <aside className="w-[320px] shrink-0 bg-[#0B0F17] border-l border-slate-800/90 flex flex-col h-full overflow-hidden">
        <InspectorHeader
          title={gb.name}
          subtitle={`Gravitational Body · ${gb.type.replace('_', ' ')}`}
          onDuplicate={onDuplicateSelected}
          onDelete={onDeleteSelected}
        />
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
          <Section title="Position & Orbital Motion">
            <div className="grid grid-cols-2 gap-2">
              <NumField label="X (m)" value={gb.x} step={1e6} onChange={(v) => onUpdateGravity(gb.id, { x: v })} />
              <NumField label="Y (m)" value={gb.y} step={1e6} onChange={(v) => onUpdateGravity(gb.id, { y: v })} />
              <NumField label="Vx (m/s)" value={gb.vx} step={1e4} onChange={(v) => onUpdateGravity(gb.id, { vx: v })} />
              <NumField label="Vy (m/s)" value={gb.vy} step={1e4} onChange={(v) => onUpdateGravity(gb.id, { vy: v })} />
            </div>
            <label className="flex items-center justify-between text-xs text-slate-300 mt-2 cursor-pointer">
              <span>Fixed Anchor (Static)</span>
              <input
                type="checkbox"
                checked={gb.isStatic}
                onChange={(e) => onUpdateGravity(gb.id, { isStatic: e.target.checked })}
              />
            </label>
          </Section>

          <Section title="Mass, Radius & Relativistic Metrics">
            <div className="grid grid-cols-2 gap-2">
              <NumField
                label="Mass (M☉)"
                value={solarMasses}
                step={solarMasses > 10 ? 100 : 0.1}
                onChange={(v) => onUpdateGravity(gb.id, { mass: Math.max(1e15, v * SOLAR_MASS) })}
              />
              <NumField
                label="Radius (m)"
                value={gb.radius}
                step={gb.radius * 0.1}
                onChange={(v) => onUpdateGravity(gb.id, { radius: Math.max(1, v) })}
              />
            </div>
            <div className="mt-2">
              <div className="flex justify-between text-slate-400 mb-1">
                <span>Kerr Spin (a*)</span>
                <span className="font-mono text-slate-200">{gb.spin.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={-0.98}
                max={0.98}
                step={0.02}
                value={gb.spin}
                onChange={(e) => onUpdateGravity(gb.id, { spin: Number(e.target.value) })}
                className="w-full"
              />
            </div>
            <div className="mt-3 p-2.5 rounded bg-[#07090E] border border-slate-800 font-mono text-[11px] space-y-1 text-slate-300">
              <div>Mass: {formatScientific(gb.mass, 'kg', 3)}</div>
              <div>Schwarzschild r_s: {formatDistanceSI(rs, 3)}</div>
              <div>Photon Sphere (1.5 r_s): {formatDistanceSI(rPhotonStatic, 3)}</div>
              <div>Prograde Photon Orbit: {formatDistanceSI(rPhotonPrograde, 3)}</div>
            </div>
          </Section>
        </div>
      </aside>
    );
  }

  // SimObject Inspector
  const obj = objects.find((o) => o.id === sel.id);
  if (!obj) return null;
  const mat = materials.find((m) => m.id === obj.materialId);
  const n589 = mat ? getRefractiveIndex(mat, 589, obj.temperature) : 1;
  const lensInfo = obj.kind === 'lens' ? computeLensMetrics(obj, mat, 532) : null;

  return (
    <aside className="w-[320px] shrink-0 bg-[#0B0F17] border-l border-slate-800/90 flex flex-col h-full overflow-hidden">
      <InspectorHeader
        title={obj.name}
        subtitle={`Body · ${obj.kind}${obj.fracturedFromId ? ' (Fracture Shard)' : ''}`}
        onDuplicate={onDuplicateSelected}
        onDelete={onDeleteSelected}
      />
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
        <Section title="Material">
          <select
            value={obj.materialId}
            onChange={(e) => onUpdateObject(obj.id, { materialId: e.target.value })}
            className="w-full bg-[#07090E] border border-slate-800 rounded px-2.5 py-1.5 text-xs text-slate-200"
          >
            {materials.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          {mat && (
            <div className="mt-2 grid grid-cols-2 gap-1 text-[11px] font-mono text-slate-400">
              <div>n(589 nm, T): {n589.toFixed(4)}</div>
              <div>α_abs: {formatScientific(mat.absorptionCoeff, 'm⁻¹', 2)}</div>
              <div>ρ: {mat.density} kg/m³</div>
              <div>T_melt: {mat.meltingTemp.toFixed(0)} K</div>
            </div>
          )}
        </Section>

        <Section title="Coordinates, Motion & Mass">
          <div className="grid grid-cols-2 gap-2">
            <NumField label="X (m)" value={obj.x} step={0.05} onChange={(v) => onUpdateObject(obj.id, { x: v })} />
            <NumField label="Y (m)" value={obj.y} step={0.05} onChange={(v) => onUpdateObject(obj.id, { y: v })} />
            <NumField label="Vx (m/s)" value={obj.vx} step={0.5} onChange={(v) => onUpdateObject(obj.id, { vx: v })} />
            <NumField label="Vy (m/s)" value={obj.vy} step={0.5} onChange={(v) => onUpdateObject(obj.id, { vy: v })} />
            <NumField
              label="Angle (°)"
              value={(obj.angle * 180) / Math.PI}
              step={2}
              onChange={(v) => onUpdateObject(obj.id, { angle: (v * Math.PI) / 180 })}
            />
            <NumField label="Mass (kg)" value={obj.mass} step={0.1} onChange={(v) => onUpdateObject(obj.id, { mass: Math.max(0.01, v) })} />
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={obj.isStatic}
                onChange={(e) => onUpdateObject(obj.id, { isStatic: e.target.checked })}
              />
              <span>Fixed / Static</span>
            </label>
            <button
              onClick={() => onUpdateObject(obj.id, { isStatic: false, vx: obj.vx + 12 })}
              className="px-2 py-1 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25 flex items-center gap-1 text-[11px]"
              title="Apply +12 m/s horizontal impact impulse"
            >
              <Zap className="w-3 h-3" /> Launch +X
            </button>
          </div>
        </Section>

        <Section title="Dimensions">
          {obj.kind === 'circle' ? (
            <NumField
              label="Radius (m)"
              value={obj.radius}
              step={0.05}
              onChange={(v) => {
                const r = Math.max(0.01, v);
                onUpdateObject(obj.id, { radius: r, baseRadius: r });
              }}
            />
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <NumField
                label="Width (m)"
                value={obj.width}
                step={0.05}
                onChange={(v) => {
                  const w = Math.max(0.01, v);
                  onUpdateObject(obj.id, { width: w, baseWidth: w });
                }}
              />
              <NumField
                label="Height (m)"
                value={obj.height}
                step={0.05}
                onChange={(v) => {
                  const h = Math.max(0.01, v);
                  onUpdateObject(obj.id, { height: h, baseHeight: h });
                }}
              />
            </div>
          )}
        </Section>

        {obj.kind === 'lens' && (
          <Section title="Lens Curvature & Focal Length">
            <select
              value={obj.lensProfile ?? 'biconvex'}
              onChange={(e) => onUpdateObject(obj.id, { lensProfile: e.target.value as LensProfile })}
              className="w-full bg-[#07090E] border border-slate-800 rounded px-2 py-1.5 text-xs text-slate-200 mb-2"
            >
              <option value="biconvex">Biconvex</option>
              <option value="biconcave">Biconcave</option>
              <option value="plano_convex">Plano-Convex</option>
              <option value="plano_concave">Plano-Concave</option>
              <option value="meniscus">Meniscus</option>
            </select>
            <div className="grid grid-cols-2 gap-2">
              <NumField
                label="R₁ (m)"
                value={obj.radiusOfCurvature1 ?? 1.3}
                step={0.1}
                onChange={(v) => onUpdateObject(obj.id, { radiusOfCurvature1: v === 0 ? 0.1 : v })}
              />
              <NumField
                label="R₂ (m)"
                value={obj.radiusOfCurvature2 ?? -1.3}
                step={0.1}
                onChange={(v) => onUpdateObject(obj.id, { radiusOfCurvature2: v === 0 ? -0.1 : v })}
              />
            </div>
            {lensInfo && (
              <div className="mt-2 p-2 rounded bg-[#07090E] border border-slate-800 font-mono text-[11px] text-cyan-300 space-y-0.5">
                <div>f (532 nm): {Number.isFinite(lensInfo.focalLengthM) ? `${lensInfo.focalLengthM.toFixed(3)} m` : '∞'}</div>
                <div>Power: {lensInfo.opticalPowerD.toFixed(3)} D</div>
              </div>
            )}
          </Section>
        )}

        {obj.kind === 'slit' && (
          <Section title="Diffraction Aperture">
            <div className="grid grid-cols-3 gap-2">
              <NumField label="Slits" value={obj.slitCount ?? 2} step={1} onChange={(v) => onUpdateObject(obj.id, { slitCount: Math.max(1, Math.min(8, Math.round(v))) })} />
              <NumField label="Width (m)" value={obj.slitWidth ?? 0.1} step={0.02} onChange={(v) => onUpdateObject(obj.id, { slitWidth: Math.max(0.01, v) })} />
              <NumField label="Sep (m)" value={obj.slitSeparation ?? 0.4} step={0.05} onChange={(v) => onUpdateObject(obj.id, { slitSeparation: Math.max(0.02, v) })} />
            </div>
          </Section>
        )}

        {obj.kind === 'thinFilm' && (
          <Section title="Thin-Film Interference">
            <NumField
              label="Film Thickness (nm)"
              value={obj.filmThicknessNm ?? 266}
              step={10}
              onChange={(v) => onUpdateObject(obj.id, { filmThicknessNm: Math.max(10, v) })}
            />
          </Section>
        )}

        {obj.kind === 'detector' && (
          <Section title="Detector Telemetry">
            <div className="p-2.5 rounded bg-[#07090E] border border-slate-800 font-mono text-[11px] space-y-1 text-slate-200">
              <div>Incident Power: {(obj.detectedPowerW ?? 0).toFixed(3)} W</div>
              <div>Incident Rays: {obj.detectedRayCount ?? 0}</div>
              <div>Photon Count: {obj.detectedPhotons ?? 0}</div>
              <div>
                Measured λ: {obj.lastDetectedWavelengthNm ? `${obj.lastDetectedWavelengthNm.toFixed(2)} nm` : '—'}
              </div>
              {obj.lastDopplerShiftNm !== undefined && Math.abs(obj.lastDopplerShiftNm) > 0.01 && (
                <div className="text-cyan-400">
                  Doppler Δλ: {obj.lastDopplerShiftNm > 0 ? '+' : ''}
                  {obj.lastDopplerShiftNm.toFixed(2)} nm
                </div>
              )}
            </div>
          </Section>
        )}

        <Section title="Thermal & Mechanical State">
          <div className="grid grid-cols-2 gap-2">
            <NumField
              label="Temp (K)"
              value={obj.temperature}
              step={25}
              onChange={(v) => onUpdateObject(obj.id, { temperature: Math.max(2.7, v) })}
            />
            <NumField
              label="Heater (W)"
              value={obj.heaterPowerW ?? 0}
              step={500}
              onChange={(v) => onUpdateObject(obj.id, { heaterPowerW: Math.max(0, v) })}
            />
          </div>
          <div className="mt-2 font-mono text-[11px] text-slate-400 space-y-0.5">
            <div>Opt. Absorbed: {obj.absorbedPowerW.toFixed(3)} W</div>
            <div>Peak Stress: {formatScientific(obj.stressPa, 'Pa', 2)}</div>
            <div>State: {obj.isMolten ? 'Molten' : obj.plasticStrain > 0.001 ? 'Plastically Deformed' : 'Solid Elastic'}</div>
          </div>
        </Section>
      </div>
    </aside>
  );
};

const InspectorHeader: React.FC<{
  title: string;
  subtitle: string;
  onDuplicate: () => void;
  onDelete: () => void;
}> = ({ title, subtitle, onDuplicate, onDelete }) => (
  <div className="p-3.5 border-b border-slate-800/90 flex items-center justify-between gap-2">
    <div className="min-w-0">
      <div className="text-sm font-semibold text-slate-100 truncate">{title}</div>
      <div className="text-[11px] text-slate-400 truncate">{subtitle}</div>
    </div>
    <div className="flex items-center gap-1 shrink-0">
      <button onClick={onDuplicate} className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200" title="Duplicate">
        <Copy className="w-3.5 h-3.5" />
      </button>
      <button onClick={onDelete} className="p-1.5 rounded bg-rose-950/70 hover:bg-rose-900 text-rose-300" title="Delete">
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  </div>
);

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="border-t border-slate-800/80 pt-3 first:border-t-0 first:pt-0">
    <div className="text-[11px] font-semibold text-slate-300 mb-2">{title}</div>
    {children}
  </div>
);

const NumField: React.FC<{ label: string; value: number; step?: number; onChange: (v: number) => void }> = ({
  label,
  value,
  step = 0.1,
  onChange,
}) => (
  <label className="block">
    <span className="block text-[10px] text-slate-400 mb-0.5">{label}</span>
    <input
      type="number"
      step={step}
      value={Number.isFinite(value) ? Number(value.toPrecision(6)) : 0}
      onChange={(e) => {
        const parsed = parseFloat(e.target.value);
        if (!Number.isNaN(parsed)) onChange(parsed);
      }}
      className="w-full bg-[#07090E] border border-slate-800 rounded px-2 py-1 text-xs font-mono text-slate-200 focus:outline-none focus:border-cyan-500"
    />
  </label>
);
