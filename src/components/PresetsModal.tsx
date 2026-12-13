import React, { useRef, useState } from 'react';
import { Download, FolderOpen, Save, Trash2, Upload, X } from 'lucide-react';
import { EnvironmentConfig, ExperimentPreset, GravityBody, LightSource, OverlayConfig, SimObject } from '../engine/types';
import { CameraState } from './LabCanvas';

export interface SavedExperiment {
  id: string;
  name: string;
  savedAt: string;
  camera: CameraState;
  environment: EnvironmentConfig;
  overlays: OverlayConfig;
  objects: SimObject[];
  lights: LightSource[];
  gravityBodies: GravityBody[];
}

interface PresetsModalProps {
  presets: ExperimentPreset[];
  savedExperiments: SavedExperiment[];
  onLoadPreset: (preset: ExperimentPreset) => void;
  onSaveCurrent: (name: string) => void;
  onLoadSaved: (exp: SavedExperiment) => void;
  onDeleteSaved: (id: string) => void;
  onExportJson: () => void;
  onImportJson: (jsonText: string) => void;
  onClose: () => void;
}

export const PresetsModal: React.FC<PresetsModalProps> = ({
  presets,
  savedExperiments,
  onLoadPreset,
  onSaveCurrent,
  onLoadSaved,
  onDeleteSaved,
  onExportJson,
  onImportJson,
  onClose,
}) => {
  const [tab, setTab] = useState<'presets' | 'saved'>('presets');
  const [category, setCategory] = useState<string>('All');
  const [saveName, setSaveName] = useState('My Custom Experiment');
  const fileRef = useRef<HTMLInputElement>(null);

  const categories = ['All', 'Optics', 'Wave & Quantum', 'Relativity & Gravity', 'Thermal & Mechanics', 'Fluids & Atmosphere'];
  const visiblePresets = category === 'All' ? presets : presets.filter((p) => p.category === category);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl bg-[#0B0F17] border border-slate-800 rounded-lg overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <h2 className="text-sm font-semibold text-slate-100">Experiment Presets & Saved States</h2>
            <div className="flex gap-1 bg-[#07090E] p-1 rounded border border-slate-800">
              <button
                onClick={() => setTab('presets')}
                className={`px-3 py-1 text-xs rounded ${tab === 'presets' ? 'bg-slate-800 text-cyan-300' : 'text-slate-400'}`}
              >
                16 Scientific Presets
              </button>
              <button
                onClick={() => setTab('saved')}
                className={`px-3 py-1 text-xs rounded ${tab === 'saved' ? 'bg-slate-800 text-cyan-300' : 'text-slate-400'}`}
              >
                Save / Load ({savedExperiments.length})
              </button>
            </div>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        {tab === 'presets' ? (
          <div className="p-5 overflow-y-auto space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setCategory(cat)}
                  className={`px-2.5 py-1 text-xs rounded border transition-colors ${
                    category === cat
                      ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {visiblePresets.map((preset) => (
                <button
                  key={preset.id}
                  onClick={() => {
                    onLoadPreset(preset);
                    onClose();
                  }}
                  className="text-left p-3.5 rounded bg-[#0E1420] hover:bg-[#131C2D] border border-slate-800 hover:border-cyan-500/50 transition-colors flex flex-col justify-between gap-2"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-100">{preset.name}</span>
                      <span className="text-[11px] font-mono text-cyan-400 shrink-0">{preset.category}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">{preset.summary}</p>
                  </div>
                  {preset.approximationNote && (
                    <div className="text-[10px] text-amber-400/90 border-t border-slate-800/80 pt-1.5">
                      Model note: {preset.approximationNote}
                    </div>
                  )}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="p-5 overflow-y-auto space-y-5">
            <div className="flex flex-wrap items-center gap-2 bg-[#07090E] p-3 rounded border border-slate-800">
              <input
                type="text"
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                placeholder="Experiment name..."
                className="flex-1 min-w-[200px] bg-[#0B0F17] border border-slate-800 rounded px-3 py-1.5 text-xs text-slate-100"
              />
              <button
                onClick={() => {
                  if (saveName.trim()) onSaveCurrent(saveName.trim());
                }}
                className="px-3.5 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" /> Save to Browser
              </button>
              <button
                onClick={onExportJson}
                className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Export JSON
              </button>
              <button
                onClick={() => fileRef.current?.click()}
                className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs flex items-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" /> Import JSON
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === 'string') {
                      onImportJson(reader.result);
                      onClose();
                    }
                  };
                  reader.readAsText(file);
                }}
              />
            </div>

            {savedExperiments.length === 0 ? (
              <div className="text-center py-10 text-xs text-slate-500">
                No saved experiments yet. Save your current workspace above or export it as JSON.
              </div>
            ) : (
              <div className="space-y-2">
                {savedExperiments.map((exp) => (
                  <div
                    key={exp.id}
                    className="p-3 rounded bg-[#0E1420] border border-slate-800 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-xs font-semibold text-slate-100">{exp.name}</div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {new Date(exp.savedAt).toLocaleString()} · {exp.objects.length} objects · {exp.lights.length} lights
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => {
                          onLoadSaved(exp);
                          onClose();
                        }}
                        className="px-3 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-xs flex items-center gap-1"
                      >
                        <FolderOpen className="w-3.5 h-3.5" /> Load
                      </button>
                      <button
                        onClick={() => onDeleteSaved(exp.id)}
                        className="p-1.5 rounded bg-rose-950/70 hover:bg-rose-900 text-rose-300"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
