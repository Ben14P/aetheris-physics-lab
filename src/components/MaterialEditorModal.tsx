import React, { useState } from 'react';
import { Save, X } from 'lucide-react';
import { getRefractiveIndex } from '../engine/materials';
import { Material, MaterialCategory } from '../engine/types';

interface MaterialEditorModalProps {
  onClose: () => void;
  onSaveMaterial: (mat: Material) => void;
}

export const MaterialEditorModal: React.FC<MaterialEditorModalProps> = ({ onClose, onSaveMaterial }) => {
  const [name, setName] = useState('Custom Optical Crystal');
  const [category, setCategory] = useState<MaterialCategory>('transparent');
  const [isTransparent, setIsTransparent] = useState(true);
  const [cauchyA, setCauchyA] = useState(1.62);
  const [cauchyB, setCauchyB] = useState(0.008);
  const [cauchyC, setCauchyC] = useState(0.0002);
  const [dn_dT, setDnDT] = useState(8e-6);
  const [absorptionCoeff, setAbsorptionCoeff] = useState(0.35);
  const [reflectivity, setReflectivity] = useState(0.06);
  const [roughness, setRoughness] = useState(0.0);
  const [density, setDensity] = useState(3100);
  const [thermalConductivity, setThermalConductivity] = useState(2.4);
  const [specificHeat, setSpecificHeat] = useState(780);
  const [meltingTemp, setMeltingTemp] = useState(1450);
  const [thermalExpansion, setThermalExpansion] = useState(7.5e-6);
  const [youngsModulus, setYoungsModulus] = useState(8.5e10);
  const [tensileStrength, setTensileStrength] = useState(5.5e7);
  const [restitution, setRestitution] = useState(0.68);
  const [brittleness, setBrittleness] = useState(0.88);
  const [color, setColor] = useState('#38bdf8');

  const draftMat: Material = {
    id: `custom_${Date.now().toString(36)}`,
    name,
    category: 'custom',
    isCustom: true,
    isTransparent,
    isFluid: category === 'fluid',
    cauchyA,
    cauchyB,
    cauchyC,
    dn_dT,
    absorptionCoeff,
    reflectivity,
    roughness,
    density,
    thermalConductivity,
    specificHeat,
    meltingTemp,
    thermalExpansion,
    emissivity: isTransparent ? 0.9 : 0.35,
    youngsModulus,
    tensileStrength,
    restitution,
    brittleness,
    color,
  };

  const n405 = getRefractiveIndex(draftMat, 405, 293.15);
  const n532 = getRefractiveIndex(draftMat, 532, 293.15);
  const n650 = getRefractiveIndex(draftMat, 650, 293.15);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSaveMaterial(draftMat);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-2xl bg-[#0B0F17] border border-slate-800 rounded-lg overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">Custom Material Editor</h2>
            <p className="text-[11px] text-slate-400">
              Define wavelength-dependent Cauchy optics, thermal expansion, and fracture mechanics.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-xs">
          <div className="grid grid-cols-3 gap-3">
            <label className="col-span-2 block">
              <span className="block text-[11px] text-slate-400 mb-1">Material Name</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full bg-[#07090E] border border-slate-800 rounded px-2.5 py-1.5 text-slate-100"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] text-slate-400 mb-1">Base Tint</span>
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="w-full h-8 bg-[#07090E] border border-slate-800 rounded px-1"
              />
            </label>
          </div>

          <div className="flex items-center gap-6">
            <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
              <input type="checkbox" checked={isTransparent} onChange={(e) => setIsTransparent(e.target.checked)} />
              <span>Transparent Dielectric</span>
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as MaterialCategory)}
              className="bg-[#07090E] border border-slate-800 rounded px-2.5 py-1 text-slate-200"
            >
              <option value="transparent">Optical Transparent</option>
              <option value="metal">Metallic Conductor</option>
              <option value="dielectric_opaque">Opaque Solid / Ceramic</option>
              <option value="fluid">Fluid Medium</option>
            </select>
          </div>

          {/* Optical */}
          <div className="border-t border-slate-800 pt-3">
            <div className="flex items-center justify-between mb-2">
              <span className="font-semibold text-slate-200">Optical & Dispersion Parameters</span>
              <span className="font-mono text-[11px] text-cyan-400">
                n(405)={n405.toFixed(3)} · n(532)={n532.toFixed(3)} · n(650)={n650.toFixed(3)}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Cauchy A" value={cauchyA} step={0.01} onChange={setCauchyA} />
              <Field label="Cauchy B (µm²)" value={cauchyB} step={0.001} onChange={setCauchyB} />
              <Field label="Cauchy C (µm⁴)" value={cauchyC} step={0.0001} onChange={setCauchyC} />
              <Field label="dn/dT (K⁻¹)" value={dn_dT} step={1e-6} onChange={setDnDT} />
              <Field label="Absorption α (m⁻¹)" value={absorptionCoeff} step={0.1} onChange={setAbsorptionCoeff} />
              <Field label="Reflectivity (0..1)" value={reflectivity} step={0.02} onChange={setReflectivity} />
              <Field label="Roughness (0..1)" value={roughness} step={0.02} onChange={setRoughness} />
            </div>
          </div>

          {/* Thermal */}
          <div className="border-t border-slate-800 pt-3">
            <div className="font-semibold text-slate-200 mb-2">Thermal Properties</div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Density (kg/m³)" value={density} step={50} onChange={setDensity} />
              <Field label="Thermal Cond. k (W/m·K)" value={thermalConductivity} step={0.5} onChange={setThermalConductivity} />
              <Field label="Specific Heat (J/kg·K)" value={specificHeat} step={20} onChange={setSpecificHeat} />
              <Field label="Melting Temp (K)" value={meltingTemp} step={25} onChange={setMeltingTemp} />
              <Field label="Thermal Exp. α_L (K⁻¹)" value={thermalExpansion} step={1e-6} onChange={setThermalExpansion} />
            </div>
          </div>

          {/* Mechanical */}
          <div className="border-t border-slate-800 pt-3">
            <div className="font-semibold text-slate-200 mb-2">Mechanical & Fracture Properties</div>
            <div className="grid grid-cols-4 gap-3">
              <Field label="Young's Mod. (Pa)" value={youngsModulus} step={1e9} onChange={setYoungsModulus} />
              <Field label="Fracture Stress (Pa)" value={tensileStrength} step={1e6} onChange={setTensileStrength} />
              <Field label="Restitution e (0..1)" value={restitution} step={0.05} onChange={setRestitution} />
              <Field label="Brittleness (0..1)" value={brittleness} step={0.05} onChange={setBrittleness} />
            </div>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-800 flex justify-end gap-2 bg-[#080B12]">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded bg-slate-800 text-slate-300 text-xs">
            Cancel
          </button>
          <button
            type="submit"
            className="px-4 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" /> Save Material
          </button>
        </div>
      </form>
    </div>
  );
};

const Field: React.FC<{ label: string; value: number; step: number; onChange: (v: number) => void }> = ({
  label,
  value,
  step,
  onChange,
}) => (
  <label className="block">
    <span className="block text-[10px] text-slate-400 mb-1">{label}</span>
    <input
      type="number"
      step={step}
      value={value}
      onChange={(e) => {
        const v = parseFloat(e.target.value);
        if (!Number.isNaN(v)) onChange(v);
      }}
      className="w-full bg-[#07090E] border border-slate-800 rounded px-2 py-1 text-xs font-mono text-slate-100"
    />
  </label>
);
