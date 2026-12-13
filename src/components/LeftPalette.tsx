import React, { useMemo, useState } from 'react';
import {
  CircleDot,
  Flame,
  Focus,
  Layers,
  Orbit,
  Plus,
  Search,
  Sparkles,
  Sun,
  Waves,
  Wind,
} from 'lucide-react';
import { getRefractiveIndex } from '../engine/materials';
import {
  EnvironmentConfig,
  FractureModel,
  GravityBodyType,
  LightSourceType,
  Material,
  OpticalMode,
  SimObjectKind,
} from '../engine/types';

interface LeftPaletteProps {
  materials: Material[];
  activeMaterialId: string;
  onSelectMaterialId: (id: string) => void;
  onApplyMaterialToSelection: (materialId: string) => void;
  onSpawnObject: (kind: SimObjectKind, materialId?: string) => void;
  onSpawnLight: (type: LightSourceType) => void;
  onSpawnGravity: (type: GravityBodyType) => void;
  onOpenMaterialEditor: () => void;
  environment: EnvironmentConfig;
  onChangeEnvironment: (updater: (prev: EnvironmentConfig) => EnvironmentConfig) => void;
  approximationNotes: string[];
}

interface CatalogEntry {
  id: string;
  label: string;
  subtitle: string;
  category: 'light' | 'optics' | 'solid' | 'gravity';
  payload: string;
  action: () => void;
}

export const LeftPalette: React.FC<LeftPaletteProps> = ({
  materials,
  activeMaterialId,
  onSelectMaterialId,
  onApplyMaterialToSelection,
  onSpawnObject,
  onSpawnLight,
  onSpawnGravity,
  onOpenMaterialEditor,
  environment,
  onChangeEnvironment,
  approximationNotes,
}) => {
  const [tab, setTab] = useState<'library' | 'materials' | 'environment'>('library');
  const [search, setSearch] = useState('');
  const [matFilter, setMatFilter] = useState<'all' | 'transparent' | 'metal' | 'dielectric_opaque' | 'fluid'>('all');

  const catalog: CatalogEntry[] = useMemo(
    () => [
      // Light Sources
      { id: 'l_laser', label: 'Laser Emitter', subtitle: 'Coherent collimated beam', category: 'light', payload: 'light:laser', action: () => onSpawnLight('laser') },
      { id: 'l_point', label: 'Point Light', subtitle: '360° isotropic emission', category: 'light', payload: 'light:point', action: () => onSpawnLight('point') },
      { id: 'l_spot', label: 'Spotlight', subtitle: 'Adjustable angular cone', category: 'light', payload: 'light:spotlight', action: () => onSpawnLight('spotlight') },
      { id: 'l_dir', label: 'Directional Light', subtitle: 'Parallel wavefront array', category: 'light', payload: 'light:directional', action: () => onSpawnLight('directional') },
      { id: 'l_area', label: 'Area Light', subtitle: 'Extended surface emitter', category: 'light', payload: 'light:area', action: () => onSpawnLight('area') },
      { id: 'l_flash', label: 'Flashlight', subtitle: 'Wide beam with finite aperture', category: 'light', payload: 'light:flashlight', action: () => onSpawnLight('flashlight') },
      { id: 'l_pulsed', label: 'Pulsed Laser', subtitle: 'Timed nanosecond/Hz bursts', category: 'light', payload: 'light:pulsed', action: () => onSpawnLight('pulsed') },
      { id: 'l_bulb', label: 'Physical Light Bulb', subtitle: 'Polychromatic spectrum', category: 'light', payload: 'light:bulb', action: () => onSpawnLight('bulb') },
      // Optical Equipment
      { id: 'o_lens', label: 'Optical Lens', subtitle: 'Convex / concave / meniscus', category: 'optics', payload: 'obj:lens', action: () => onSpawnObject('lens') },
      { id: 'o_prism', label: 'Optical Prism', subtitle: 'Triangular dispersive prism', category: 'optics', payload: 'obj:prism', action: () => onSpawnObject('prism') },
      { id: 'o_sphere', label: 'Optical Sphere', subtitle: 'Refractive ball / droplet', category: 'optics', payload: 'obj:circle', action: () => onSpawnObject('circle') },
      { id: 'o_mirror', label: 'Specular Mirror', subtitle: 'Flat or curved reflector', category: 'optics', payload: 'obj:mirror', action: () => onSpawnObject('mirror') },
      { id: 'o_slit', label: 'Diffraction Slit', subtitle: 'Single / double / multi-slit', category: 'optics', payload: 'obj:slit', action: () => onSpawnObject('slit') },
      { id: 'o_film', label: 'Thin Film Slab', subtitle: 'Phase interference coating', category: 'optics', payload: 'obj:thinFilm', action: () => onSpawnObject('thinFilm') },
      { id: 'o_det', label: 'Optical Detector', subtitle: 'Measures W, photons, Δλ', category: 'optics', payload: 'obj:detector', action: () => onSpawnObject('detector') },
      // Solids, Thermal & Fluids
      { id: 's_block', label: 'Material Block', subtitle: 'Uses selected library material', category: 'solid', payload: 'obj:box', action: () => onSpawnObject('box') },
      { id: 's_proj', label: 'Impact Projectile', subtitle: 'Steel kinetic sphere', category: 'solid', payload: 'obj:projectile', action: () => onSpawnObject('circle', 'steel') },
      { id: 's_fluid', label: 'Water Tank', subtitle: 'Refractive wave surface', category: 'solid', payload: 'obj:fluid', action: () => onSpawnObject('fluid', 'water') },
      { id: 's_heat', label: 'Thermal Heater', subtitle: 'Conductive/radiative heat source', category: 'solid', payload: 'obj:heater', action: () => onSpawnObject('heater', 'ceramic') },
      // Gravitational Bodies
      { id: 'g_planet', label: 'Planet', subtitle: '1 M⊕ planetary mass', category: 'gravity', payload: 'grav:planet', action: () => onSpawnGravity('planet') },
      { id: 'g_star', label: 'Star', subtitle: '1 M☉ solar mass', category: 'gravity', payload: 'grav:star', action: () => onSpawnGravity('star') },
      { id: 'g_neutron', label: 'Neutron Star', subtitle: '1.8 M☉ compact remnant', category: 'gravity', payload: 'grav:neutron_star', action: () => onSpawnGravity('neutron_star') },
      { id: 'g_bh', label: 'Black Hole', subtitle: 'Event horizon + photon sphere', category: 'gravity', payload: 'grav:black_hole', action: () => onSpawnGravity('black_hole') },
    ],
    [onSpawnGravity, onSpawnLight, onSpawnObject]
  );

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter((c) => c.label.toLowerCase().includes(q) || c.subtitle.toLowerCase().includes(q));
  }, [catalog, search]);

  const filteredMaterials = useMemo(() => {
    const q = search.trim().toLowerCase();
    return materials.filter((m) => {
      if (matFilter !== 'all' && m.category !== matFilter) return false;
      if (!q) return true;
      return m.name.toLowerCase().includes(q) || m.category.toLowerCase().includes(q);
    });
  }, [materials, matFilter, search]);

  const categoryIcon = (cat: CatalogEntry['category']) => {
    switch (cat) {
      case 'light':
        return <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
      case 'optics':
        return <Focus className="w-3.5 h-3.5 text-cyan-400 shrink-0" />;
      case 'solid':
        return <Layers className="w-3.5 h-3.5 text-slate-300 shrink-0" />;
      case 'gravity':
        return <Orbit className="w-3.5 h-3.5 text-indigo-400 shrink-0" />;
    }
  };

  return (
    <aside className="w-[300px] shrink-0 bg-[#0B0F17] border-r border-slate-800/90 flex flex-col h-full overflow-hidden">
      {/* Segmented Panel Tabs */}
      <div className="p-2 border-b border-slate-800/80 grid grid-cols-3 gap-1 bg-[#080B12]">
        <button
          onClick={() => setTab('library')}
          className={`py-1.5 px-2 text-xs font-medium rounded transition-colors whitespace-nowrap ${
            tab === 'library' ? 'bg-slate-800 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Equipment
        </button>
        <button
          onClick={() => setTab('materials')}
          className={`py-1.5 px-2 text-xs font-medium rounded transition-colors whitespace-nowrap ${
            tab === 'materials' ? 'bg-slate-800 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Materials
        </button>
        <button
          onClick={() => setTab('environment')}
          className={`py-1.5 px-2 text-xs font-medium rounded transition-colors whitespace-nowrap ${
            tab === 'environment' ? 'bg-slate-800 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Physics
        </button>
      </div>

      {/* Search Bar for Equipment and Materials */}
      {tab !== 'environment' && (
        <div className="p-2.5 border-b border-slate-800/70">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tab === 'library' ? 'Search emitters, lenses, bodies...' : 'Search 24+ materials...'}
              className="w-full bg-[#07090E] border border-slate-800 rounded pl-8 pr-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </div>
        </div>
      )}

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
        {tab === 'library' && (
          <>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Click an item to spawn at center, or drag it onto the laboratory stage. Active spawn material:{' '}
              <span className="text-cyan-300 font-medium">
                {materials.find((m) => m.id === activeMaterialId)?.name.split(' ')[0]}
              </span>
            </p>
            {(['light', 'optics', 'solid', 'gravity'] as const).map((cat) => {
              const items = filteredCatalog.filter((c) => c.category === cat);
              if (items.length === 0) return null;
              const heading =
                cat === 'light'
                  ? 'Light Probes & Emitters'
                  : cat === 'optics'
                    ? 'Optical Apparatus'
                    : cat === 'solid'
                      ? 'Solids, Fluids & Thermal'
                      : 'Gravitational Bodies';
              return (
                <div key={cat}>
                  <h3 className="text-[11px] font-semibold text-slate-400 mb-1.5 px-1">{heading}</h3>
                  <div className="space-y-1">
                    {items.map((item) => (
                      <button
                        key={item.id}
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData('text/plain', item.payload)}
                        onClick={item.action}
                        className="w-full text-left px-2.5 py-2 rounded bg-[#0E1420] hover:bg-[#141D2E] border border-slate-800/80 hover:border-cyan-500/40 transition-colors flex items-center justify-between gap-2 group"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {categoryIcon(item.category)}
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-200 truncate">{item.label}</div>
                            <div className="text-[10px] text-slate-500 truncate">{item.subtitle}</div>
                          </div>
                        </div>
                        <Plus className="w-3.5 h-3.5 text-slate-500 group-hover:text-cyan-400 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </>
        )}

        {tab === 'materials' && (
          <>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ['all', 'All'],
                  ['transparent', 'Optical'],
                  ['metal', 'Metals'],
                  ['dielectric_opaque', 'Solids'],
                  ['fluid', 'Fluids'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setMatFilter(key)}
                  className={`px-2 py-1 text-[11px] rounded transition-colors ${
                    matFilter === key ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40' : 'bg-slate-900 text-slate-400 border border-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              onClick={onOpenMaterialEditor}
              className="w-full py-1.5 px-3 rounded bg-slate-800 hover:bg-slate-700 text-xs font-medium text-cyan-300 border border-slate-700 transition-colors"
            >
              + Create Custom Material
            </button>

            <div className="space-y-1.5">
              {filteredMaterials.map((mat) => {
                const isActive = mat.id === activeMaterialId;
                const n589 = getRefractiveIndex(mat, 589, 293.15);
                return (
                  <div
                    key={mat.id}
                    onClick={() => onSelectMaterialId(mat.id)}
                    className={`p-2.5 rounded border cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-[#121D2E] border-cyan-500/60'
                        : 'bg-[#0D131E] border-slate-800/80 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-3 h-3 rounded-sm shrink-0 border border-slate-600"
                          style={{ backgroundColor: mat.color }}
                        />
                        <span className="text-xs font-medium text-slate-200 truncate">{mat.name}</span>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onApplyMaterialToSelection(mat.id);
                        }}
                        className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 hover:bg-cyan-600 text-slate-300 hover:text-white shrink-0"
                        title="Apply to selected object"
                      >
                        Apply
                      </button>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2 text-[10px] font-mono text-slate-400">
                      <span>{mat.isTransparent ? `n=${n589.toFixed(3)}` : `R=${(mat.reflectivity * 100).toFixed(0)}%`}</span>
                      <span>·</span>
                      <span>ρ={mat.density} kg/m³</span>
                      <span>·</span>
                      <span>k={mat.thermalConductivity} W/mK</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {tab === 'environment' && (
          <div className="space-y-4">
            {/* Optical Simulation Engine Mode */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1.5">Optical Solver Method</label>
              <select
                value={environment.opticalMode}
                onChange={(e) =>
                  onChangeEnvironment((p) => ({ ...p, opticalMode: e.target.value as OpticalMode }))
                }
                className="w-full bg-[#07090E] border border-slate-800 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500 outline-none"
              >
                <option value="hybrid">Hybrid Automatic (Recommended)</option>
                <option value="geometric">Geometric Optics (Snell + Fresnel)</option>
                <option value="wave">Wave Optics (Interference & Diffraction)</option>
                <option value="photon">Photon-by-Photon (Monte Carlo)</option>
                <option value="relativistic">Relativistic Null-Geodesic Lensing</option>
              </select>
            </div>

            {/* Optical Solver Options */}
            <div className="space-y-2 border-t border-slate-800/80 pt-3">
              <div className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                Optical & Relativistic Models
              </div>
              <ToggleRow
                label="Fresnel Partial Reflection"
                checked={environment.enableFresnelSplitting}
                onChange={(v) => onChangeEnvironment((p) => ({ ...p, enableFresnelSplitting: v }))}
              />
              <ToggleRow
                label="Cauchy Chromatic Dispersion"
                checked={environment.enableDispersion}
                onChange={(v) => onChangeEnvironment((p) => ({ ...p, enableDispersion: v }))}
              />
              <ToggleRow
                label="Gravitational Lensing"
                checked={environment.enableRelativisticLensing}
                onChange={(v) => onChangeEnvironment((p) => ({ ...p, enableRelativisticLensing: v }))}
              />
              <ToggleRow
                label="Strong-Field Schwarzschild"
                checked={environment.strongFieldRelativity}
                onChange={(v) => onChangeEnvironment((p) => ({ ...p, strongFieldRelativity: v }))}
              />
              <ToggleRow
                label="Finite Speed of Light (c)"
                checked={environment.enableFiniteLightSpeed}
                onChange={(v) => onChangeEnvironment((p) => ({ ...p, enableFiniteLightSpeed: v }))}
              />
              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <span>Max Ray Bounces</span>
                  <span className="font-mono text-slate-200">{environment.maxRayBounces}</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={24}
                  step={1}
                  value={environment.maxRayBounces}
                  onChange={(e) => onChangeEnvironment((p) => ({ ...p, maxRayBounces: Number(e.target.value) }))}
                  className="w-full"
                />
              </div>
            </div>

            {/* Fracture & Mechanics */}
            <div className="space-y-2 border-t border-slate-800/80 pt-3">
              <div className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                <CircleDot className="w-3.5 h-3.5 text-amber-400" />
                Mechanics & Fracture
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Fracture Approximation Model</label>
                <select
                  value={environment.fractureModel}
                  onChange={(e) =>
                    onChangeEnvironment((p) => ({ ...p, fractureModel: e.target.value as FractureModel }))
                  }
                  className="w-full bg-[#07090E] border border-slate-800 rounded px-2.5 py-1.5 text-xs text-slate-200"
                >
                  <option value="voronoi_brittle">Voronoi Stress-Cell Shatter</option>
                  <option value="radial_impact">Radial Impact Crack Pattern</option>
                  <option value="plastic_yield">Plastic Yield Only (No Shatter)</option>
                </select>
              </div>
              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <span>Lab Table Gravity (g_y)</span>
                  <span className="font-mono text-slate-200">{environment.labGravityY.toFixed(2)} m/s²</span>
                </div>
                <input
                  type="range"
                  min={-20}
                  max={0}
                  step={0.1}
                  value={environment.labGravityY}
                  onChange={(e) => onChangeEnvironment((p) => ({ ...p, labGravityY: Number(e.target.value) }))}
                  className="w-full"
                />
              </div>
            </div>

            {/* Thermal Environment */}
            <div className="space-y-2 border-t border-slate-800/80 pt-3">
              <div className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                <Flame className="w-3.5 h-3.5 text-orange-400" />
                Thermal Environment
              </div>
              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <span>Ambient Temperature</span>
                  <span className="font-mono text-slate-200">{environment.ambientTempK.toFixed(1)} K</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={1200}
                  step={5}
                  value={environment.ambientTempK}
                  onChange={(e) => onChangeEnvironment((p) => ({ ...p, ambientTempK: Number(e.target.value) }))}
                  className="w-full"
                />
              </div>
            </div>

            {/* Atmospheric Optics */}
            <div className="space-y-2 border-t border-slate-800/80 pt-3">
              <div className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                <Wind className="w-3.5 h-3.5 text-sky-400" />
                Atmospheric Optics
              </div>
              <ToggleRow
                label="Enable Atmosphere Medium"
                checked={environment.atmosphereEnabled}
                onChange={(v) => onChangeEnvironment((p) => ({ ...p, atmosphereEnabled: v }))}
              />
              {environment.atmosphereEnabled && (
                <>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Atmospheric Composition</label>
                    <select
                      value={environment.atmospherePreset}
                      onChange={(e) => {
                        const preset = e.target.value as EnvironmentConfig['atmospherePreset'];
                        onChangeEnvironment((p) => {
                          if (preset === 'vacuum') return { ...p, atmosphereEnabled: false, atmospherePreset: preset };
                          if (preset === 'earth_stp') return { ...p, atmospherePreset: preset, atmospherePressureAtm: 1, rayleighStrength: 0.6, mieStrength: 0.2, thermalGradientKPerM: 0, turbulenceStrength: 0.05 };
                          if (preset === 'mars_co2') return { ...p, atmospherePreset: preset, atmospherePressureAtm: 0.06, rayleighStrength: 0.2, mieStrength: 1.6, thermalGradientKPerM: -200, turbulenceStrength: 0.1 };
                          if (preset === 'dense_haze') return { ...p, atmospherePreset: preset, atmospherePressureAtm: 2.2, rayleighStrength: 2.0, mieStrength: 2.8, thermalGradientKPerM: 0, turbulenceStrength: 0.2 };
                          return { ...p, atmospherePreset: preset, atmospherePressureAtm: 1.0, rayleighStrength: 1.4, mieStrength: 0.7, thermalGradientKPerM: -20000, turbulenceStrength: 0.15 };
                        });
                      }}
                      className="w-full bg-[#07090E] border border-slate-800 rounded px-2 py-1 text-xs text-slate-200"
                    >
                      <option value="earth_stp">Earth (N₂/O₂, 1 atm)</option>
                      <option value="mars_co2">Mars (Thin CO₂ + Dust)</option>
                      <option value="dense_haze">Dense Aerosol / Mie Haze</option>
                      <option value="mirage_desert">Heated Desert Mirage (dT/dy)</option>
                    </select>
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                      <span>Thermal Gradient (dT/dy)</span>
                      <span className="font-mono text-slate-200">{environment.thermalGradientKPerM.toFixed(0)} K/m</span>
                    </div>
                    <input
                      type="range"
                      min={-30000}
                      max={30000}
                      step={500}
                      value={environment.thermalGradientKPerM}
                      onChange={(e) => onChangeEnvironment((p) => ({ ...p, thermalGradientKPerM: Number(e.target.value) }))}
                      className="w-full"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                      <span>Rayleigh Scattering (λ⁻⁴)</span>
                      <span className="font-mono text-slate-200">{environment.rayleighStrength.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={5}
                      step={0.1}
                      value={environment.rayleighStrength}
                      onChange={(e) => onChangeEnvironment((p) => ({ ...p, rayleighStrength: Number(e.target.value) }))}
                      className="w-full"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                      <span>Mie Aerosol Scattering</span>
                      <span className="font-mono text-slate-200">{environment.mieStrength.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={5}
                      step={0.1}
                      value={environment.mieStrength}
                      onChange={(e) => onChangeEnvironment((p) => ({ ...p, mieStrength: Number(e.target.value) }))}
                      className="w-full"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                      <span>Turbulence</span>
                      <span className="font-mono text-slate-200">{environment.turbulenceStrength.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={environment.turbulenceStrength}
                      onChange={(e) => onChangeEnvironment((p) => ({ ...p, turbulenceStrength: Number(e.target.value) }))}
                      className="w-full"
                    />
                  </div>
                </>
              )}
            </div>

            {approximationNotes.length > 0 && (
              <div className="border-t border-slate-800/80 pt-3 space-y-1.5">
                <div className="text-[11px] font-semibold text-amber-400 flex items-center gap-1.5">
                  <Waves className="w-3.5 h-3.5" />
                  Active Physical Models
                </div>
                {approximationNotes.map((note, idx) => (
                  <p key={idx} className="text-[11px] text-slate-400 leading-relaxed">
                    {note}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};

const ToggleRow: React.FC<{ label: string; checked: boolean; onChange: (v: boolean) => void }> = ({
  label,
  checked,
  onChange,
}) => (
  <label className="flex items-center justify-between gap-2 text-xs text-slate-300 cursor-pointer select-none">
    <span>{label}</span>
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-0"
    />
  </label>
);
