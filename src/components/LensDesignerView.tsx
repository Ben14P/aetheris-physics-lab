import React, { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { LASER_WAVELENGTH_PRESETS, wavelengthToRGB } from '../engine/constants';
import { buildLensVertices } from '../engine/geometry';
import { getRefractiveIndex } from '../engine/materials';
import { computeLensMetrics, traceOpticsScene } from '../engine/opticsEngine';
import { createLightSource, createSimObject, DEFAULT_ENVIRONMENT } from '../engine/presets';
import { LensProfile, Material, SimObject } from '../engine/types';

interface LensDesignerViewProps {
  materials: Material[];
  onInsertLensToLab: (lens: SimObject) => void;
  onInsertOpticalSystemToLab: (lenses: SimObject[]) => void;
}

export const LensDesignerView: React.FC<LensDesignerViewProps> = ({
  materials,
  onInsertLensToLab,
  onInsertOpticalSystemToLab,
}) => {
  const transparentMats = useMemo(() => materials.filter((m) => m.isTransparent), [materials]);
  const [profile, setProfile] = useState<LensProfile>('biconvex');
  const [materialId, setMaterialId] = useState<string>(transparentMats[1]?.id || transparentMats[0]?.id || 'glass_crown');
  const [r1, setR1] = useState(1.2);
  const [r2, setR2] = useState(-1.2);
  const [thickness, setThickness] = useState(0.28);
  const [aperture, setAperture] = useState(1.8);
  const [wavelengthNm, setWavelengthNm] = useState(532);
  const [objectDistM, setObjectDistM] = useState(2.5);
  const [showChromatic, setShowChromatic] = useState(false);

  // Multi-lens secondary element toggle
  const [enableSecondLens, setEnableSecondLens] = useState(false);
  const [lens2Offset, setLens2Offset] = useState(1.2);
  const [lens2Profile, setLens2Profile] = useState<LensProfile>('biconcave');
  const [lens2R1, setLens2R1] = useState(-1.4);
  const [lens2R2, setLens2R2] = useState(1.4);
  const [lens2MatId, setLens2MatId] = useState<string>(transparentMats[2]?.id || transparentMats[0]?.id || 'glass_flint');

  const materialsMap = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const mat1 = materialsMap.get(materialId) ?? transparentMats[0];
  const mat2 = materialsMap.get(lens2MatId) ?? transparentMats[0];

  const primaryLens = useMemo(
    () =>
      createSimObject('lens', 0, 0, mat1, {
        name: `Designed ${profile.replace('_', ' ')} Lens`,
        width: thickness,
        height: aperture,
        baseWidth: thickness,
        baseHeight: aperture,
        lensProfile: profile,
        radiusOfCurvature1: r1,
        radiusOfCurvature2: r2,
        isStatic: true,
      }),
    [mat1, profile, thickness, aperture, r1, r2]
  );

  const secondaryLens = useMemo(
    () =>
      createSimObject('lens', lens2Offset, 0, mat2, {
        name: `Secondary ${lens2Profile.replace('_', ' ')} Lens`,
        width: 0.2,
        height: aperture * 0.9,
        baseWidth: 0.2,
        baseHeight: aperture * 0.9,
        lensProfile: lens2Profile,
        radiusOfCurvature1: lens2R1,
        radiusOfCurvature2: lens2R2,
        isStatic: true,
      }),
    [lens2Offset, mat2, lens2Profile, aperture, lens2R1, lens2R2]
  );

  const metrics1 = computeLensMetrics(primaryLens, mat1, wavelengthNm);
  const metrics2 = enableSecondLens ? computeLensMetrics(secondaryLens, mat2, wavelengthNm) : null;

  // Thin-lens combined focal length & magnification
  const f1 = metrics1.focalLengthM;
  const f2 = metrics2 ? metrics2.focalLengthM : Infinity;
  const effPower =
    enableSecondLens && Number.isFinite(f1) && Number.isFinite(f2)
      ? 1 / f1 + 1 / f2 - lens2Offset / (f1 * f2)
      : 1 / f1;
  const effectiveFocalM = Math.abs(effPower) < 1e-8 ? Infinity : 1 / effPower;

  // Image distance s_i = (s_o * f) / (s_o - f), magnification M = -s_i / s_o
  const imageDistM =
    Number.isFinite(effectiveFocalM) && Math.abs(objectDistM - effectiveFocalM) > 1e-5
      ? (objectDistM * effectiveFocalM) / (objectDistM - effectiveFocalM)
      : Infinity;
  const magnification = Number.isFinite(imageDistM) ? -imageDistM / objectDistM : Infinity;

  // Real ray-trace preview across the designed optical bench
  const traceResult = useMemo(() => {
    const objs = enableSecondLens ? [primaryLens, secondaryLens] : [primaryLens];
    const light = createLightSource('directional', -2.6, 0, {
      wavelengthNm,
      polychromatic: showChromatic,
      beamDiameter: aperture * 0.82,
      rayCount: showChromatic ? 15 : 13,
      powerWatts: 10,
    });
    return traceOpticsScene(
      objs,
      [light],
      [],
      materialsMap,
      { ...DEFAULT_ENVIRONMENT, enableFresnelSplitting: false, enableFiniteLightSpeed: false },
      0,
      5.5
    );
  }, [primaryLens, secondaryLens, enableSecondLens, wavelengthNm, showChromatic, aperture, materialsMap]);

  // SVG Coordinate projection: world x in [-2.8, 3.6], y in [-1.6, 1.6] -> 820 x 410
  const svgW = 820;
  const svgH = 410;
  const ppm = 120;
  const toSvg = (wx: number, wy: number) => ({
    x: 340 + wx * ppm,
    y: svgH * 0.5 - wy * ppm,
  });

  const lens1Verts = buildLensVertices(thickness, aperture, r1, r2, profile, 24).map((p) => toSvg(p.x, p.y));
  const lens2Verts = enableSecondLens
    ? buildLensVertices(0.2, aperture * 0.9, lens2R1, lens2R2, lens2Profile, 24).map((p) => toSvg(p.x + lens2Offset, p.y))
    : [];

  const n486 = getRefractiveIndex(mat1, 486.1, 293.15);
  const n587 = getRefractiveIndex(mat1, 587.6, 293.15);
  const n656 = getRefractiveIndex(mat1, 656.3, 293.15);
  const abbeNumber = (n587 - 1) / Math.max(1e-6, n486 - n656);

  return (
    <div className="flex-1 h-full flex overflow-hidden bg-[#07090E]">
      {/* Controls Column */}
      <div className="w-[340px] shrink-0 bg-[#0B0F17] border-r border-slate-800 p-4 overflow-y-auto space-y-4 text-xs">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">Optical Lens Designer</h2>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Design spherical, convex, concave, or multi-element doublet systems using exact thick-lens and Snell ray tracing.
          </p>
        </div>

        <div className="space-y-2.5 border-t border-slate-800 pt-3">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Lens Profile</label>
            <select
              value={profile}
              onChange={(e) => {
                const p = e.target.value as LensProfile;
                setProfile(p);
                if (p === 'biconvex') { setR1(1.2); setR2(-1.2); }
                else if (p === 'biconcave') { setR1(-1.2); setR2(1.2); }
                else if (p === 'plano_convex') { setR1(1.1); setR2(1e9); }
                else if (p === 'plano_concave') { setR1(-1.1); setR2(1e9); }
                else { setR1(1.0); setR2(1.8); }
              }}
              className="w-full bg-[#07090E] border border-slate-800 rounded px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="biconvex">Biconvex Converging</option>
              <option value="biconcave">Biconcave Diverging</option>
              <option value="plano_convex">Plano-Convex</option>
              <option value="plano_concave">Plano-Concave</option>
              <option value="meniscus">Positive/Negative Meniscus</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Optical Glass / Medium</label>
            <select
              value={materialId}
              onChange={(e) => setMaterialId(e.target.value)}
              className="w-full bg-[#07090E] border border-slate-800 rounded px-2.5 py-1.5 text-xs text-slate-200"
            >
              {transparentMats.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} (n={getRefractiveIndex(m, wavelengthNm).toFixed(3)})
                </option>
              ))}
            </select>
          </div>

          <SliderRow label="Front Curvature R₁" unit="m" min={-4} max={4} step={0.05} value={r1} onChange={(v) => setR1(Math.abs(v) < 0.3 ? (v >= 0 ? 0.3 : -0.3) : v)} />
          <SliderRow label="Back Curvature R₂" unit="m" min={-4} max={4} step={0.05} value={r2} onChange={(v) => setR2(Math.abs(v) < 0.3 ? (v >= 0 ? 0.3 : -0.3) : v)} />
          <SliderRow label="Center Thickness d" unit="m" min={0.06} max={0.8} step={0.02} value={thickness} onChange={setThickness} />
          <SliderRow label="Aperture Diameter" unit="m" min={0.6} max={2.4} step={0.05} value={aperture} onChange={setAperture} />
        </div>

        <div className="space-y-2.5 border-t border-slate-800 pt-3">
          <div className="flex justify-between text-slate-300">
            <span>Test Wavelength</span>
            <span className="font-mono text-cyan-300">{wavelengthNm} nm</span>
          </div>
          <input type="range" min={380} max={750} step={1} value={wavelengthNm} onChange={(e) => setWavelengthNm(Number(e.target.value))} className="w-full" />
          <div className="flex flex-wrap gap-1">
            {LASER_WAVELENGTH_PRESETS.slice(1, 7).map((p) => (
              <button
                key={p.name}
                onClick={() => setWavelengthNm(p.wavelengthNm)}
                className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-slate-900 border border-slate-800 text-slate-300"
              >
                {p.wavelengthNm}
              </button>
            ))}
          </div>
          <label className="flex items-center justify-between text-slate-300 cursor-pointer">
            <span>Polychromatic Dispersion Fan</span>
            <input type="checkbox" checked={showChromatic} onChange={(e) => setShowChromatic(e.target.checked)} />
          </label>
          <SliderRow label="Virtual Object Distance s₀" unit="m" min={0.5} max={10} step={0.1} value={objectDistM} onChange={setObjectDistM} />
        </div>

        {/* Multi-lens doublet builder */}
        <div className="space-y-2 border-t border-slate-800 pt-3">
          <label className="flex items-center justify-between font-semibold text-slate-200 cursor-pointer">
            <span>Combine Second Lens (Doublet)</span>
            <input type="checkbox" checked={enableSecondLens} onChange={(e) => setEnableSecondLens(e.target.checked)} />
          </label>
          {enableSecondLens && (
            <div className="space-y-2 pl-2 border-l border-slate-800">
              <SliderRow label="Element Spacing" unit="m" min={0.35} max={2.2} step={0.05} value={lens2Offset} onChange={setLens2Offset} />
              <select
                value={lens2Profile}
                onChange={(e) => {
                  const p = e.target.value as LensProfile;
                  setLens2Profile(p);
                  if (p === 'biconvex') { setLens2R1(1.3); setLens2R2(-1.3); }
                  else { setLens2R1(-1.4); setLens2R2(1.4); }
                }}
                className="w-full bg-[#07090E] border border-slate-800 rounded px-2 py-1 text-xs text-slate-200"
              >
                <option value="biconcave">Biconcave (Flint Achromat Element)</option>
                <option value="biconvex">Biconvex (Relay Element)</option>
              </select>
              <select
                value={lens2MatId}
                onChange={(e) => setLens2MatId(e.target.value)}
                className="w-full bg-[#07090E] border border-slate-800 rounded px-2 py-1 text-xs text-slate-200"
              >
                {transparentMats.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="pt-2 space-y-2">
          <button
            onClick={() =>
              enableSecondLens
                ? onInsertOpticalSystemToLab([primaryLens, secondaryLens])
                : onInsertLensToLab(primaryLens)
            }
            className="w-full py-2 px-3 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-medium flex items-center justify-center gap-1.5 transition-colors"
          >
            <Plus className="w-4 h-4" />
            {enableSecondLens ? 'Insert Lens System into Lab' : 'Insert Lens into Lab'}
          </button>
        </div>
      </div>

      {/* Live Optical Bench Preview & Metrics */}
      <div className="flex-1 flex flex-col p-5 gap-4 overflow-y-auto">
        <div className="grid grid-cols-4 gap-3">
          <MetricBox label="Effective Focal Length (f)" value={Number.isFinite(effectiveFocalM) ? `${effectiveFocalM.toFixed(3)} m` : '∞'} />
          <MetricBox label="Optical Power" value={`${effPower.toFixed(3)} D`} />
          <MetricBox label="Refractive Index n(λ)" value={metrics1.n.toFixed(4)} sub={`Abbe V_d ≈ ${abbeNumber.toFixed(1)}`} />
          <MetricBox
            label={`Magnification (s₀=${objectDistM.toFixed(1)} m)`}
            value={Number.isFinite(magnification) ? `${magnification.toFixed(2)}×` : '∞ (Collimated)'}
            sub={Number.isFinite(imageDistM) ? `s_i = ${imageDistM.toFixed(2)} m` : undefined}
          />
        </div>

        <div className="flex-1 min-h-[380px] bg-[#0B0F17] border border-slate-800 rounded-lg flex items-center justify-center p-3">
          <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-full max-h-[520px]">
            {/* Optical Axis */}
            <line x1={0} y1={svgH * 0.5} x2={svgW} y2={svgH * 0.5} stroke="#334155" strokeDasharray="5 5" strokeWidth={1} />
            {/* Primary Lens */}
            <polygon
              points={lens1Verts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
              fill="rgba(56, 189, 248, 0.22)"
              stroke="#7dd3fc"
              strokeWidth={1.5}
            />
            {enableSecondLens && (
              <polygon
                points={lens2Verts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                fill="rgba(167, 139, 250, 0.22)"
                stroke="#c4b5fd"
                strokeWidth={1.5}
              />
            )}

            {/* Traced Rays */}
            {traceResult.segments.map((seg, i) => {
              const p1 = toSvg(seg.x1, seg.y1);
              const p2 = toSvg(seg.x2, seg.y2);
              const rgb = wavelengthToRGB(seg.wavelengthNm);
              return (
                <line
                  key={i}
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={rgb.css}
                  strokeOpacity={0.82}
                  strokeWidth={1.6}
                />
              );
            })}

            {/* Focal Point Markers */}
            {Number.isFinite(effectiveFocalM) && Math.abs(effectiveFocalM) < 4.5 && (
              <>
                {[
                  { x: -effectiveFocalM, label: 'F₁' },
                  { x: effectiveFocalM + (enableSecondLens ? lens2Offset * 0.5 : 0), label: 'F₂' },
                ].map((fp) => {
                  const pt = toSvg(fp.x, 0);
                  return (
                    <g key={fp.label}>
                      <circle cx={pt.x} cy={pt.y} r={4.5} fill="#f59e0b" />
                      <text x={pt.x + 7} y={pt.y - 8} fill="#fbbf24" fontSize={12} fontFamily="JetBrains Mono">
                        {fp.label} ({fp.x.toFixed(2)} m)
                      </text>
                    </g>
                  );
                })}
              </>
            )}
          </svg>
        </div>
      </div>
    </div>
  );
};

const SliderRow: React.FC<{
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
}> = ({ label, unit, min, max, step, value, onChange }) => (
  <div>
    <div className="flex justify-between text-slate-300 mb-1">
      <span>{label}</span>
      <span className="font-mono text-slate-200">
        {value.toFixed(2)} {unit}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full"
    />
  </div>
);

const MetricBox: React.FC<{ label: string; value: string; sub?: string }> = ({ label, value, sub }) => (
  <div className="bg-[#0B0F17] border border-slate-800 rounded p-3">
    <div className="text-[11px] text-slate-400">{label}</div>
    <div className="text-lg font-mono font-semibold text-slate-100 mt-0.5">{value}</div>
    {sub && <div className="text-[11px] font-mono text-cyan-400 mt-0.5">{sub}</div>}
  </div>
);
