import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { formatScientific, formatTimeSI } from '../engine/constants';
import { TelemetrySample, WaveInterferenceField } from '../engine/types';

interface TelemetryGraphsProps {
  history: TelemetrySample[];
  waveField: WaveInterferenceField | null;
  compact?: boolean;
}

type ChannelKey =
  | 'selectedTempK'
  | 'selectedRefractiveIndex'
  | 'selectedSpeed'
  | 'detectorPowerW'
  | 'detectorPhotons'
  | 'detectedWavelengthNm'
  | 'selectedGravityG'
  | 'systemKineticEnergyJ';

const CHANNELS: Array<{ key: ChannelKey; label: string; unit: string; color: string }> = [
  { key: 'selectedTempK', label: 'Temperature', unit: 'K', color: '#f97316' },
  { key: 'selectedRefractiveIndex', label: 'Refractive Index n(λ,T)', unit: '', color: '#06b6d4' },
  { key: 'selectedSpeed', label: 'Speed', unit: 'm/s', color: '#22d3ee' },
  { key: 'detectorPowerW', label: 'Detector Power', unit: 'W', color: '#eab308' },
  { key: 'detectorPhotons', label: 'Photon Count', unit: 'photons', color: '#a78bfa' },
  { key: 'detectedWavelengthNm', label: 'Detected λ', unit: 'nm', color: '#34d399' },
  { key: 'selectedGravityG', label: 'Gravitational Field |g|', unit: 'm/s²', color: '#fbbf24' },
  { key: 'systemKineticEnergyJ', label: 'Kinetic Energy', unit: 'J', color: '#f43f5e' },
];

export const TelemetryGraphs: React.FC<TelemetryGraphsProps> = ({ history, waveField, compact = false }) => {
  const [channelA, setChannelA] = useState<ChannelKey>('selectedTempK');
  const [channelB, setChannelB] = useState<ChannelKey>('detectorPowerW');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const exportCsv = () => {
    if (history.length === 0) return;
    const headers = Object.keys(history[0]).join(',');
    const rows = history.map((row) => Object.values(row).join(','));
    const blob = new Blob([[headers, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aetheris_telemetry_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className={`w-full h-full bg-[#0B0F17] flex flex-col overflow-hidden ${compact ? 'p-2.5' : 'p-5'}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2.5">
        <div className="flex items-center gap-3 text-xs">
          <span className="font-semibold text-slate-200">Scientific Telemetry & Live Plots</span>
          <span className="text-slate-500 font-mono">{history.length} samples</span>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={channelA}
            onChange={(e) => setChannelA(e.target.value as ChannelKey)}
            className="bg-[#07090E] border border-slate-800 rounded px-2 py-1 text-xs text-slate-200"
          >
            {CHANNELS.map((c) => (
              <option key={c.key} value={c.key}>
                Ch A: {c.label}
              </option>
            ))}
          </select>
          <select
            value={channelB}
            onChange={(e) => setChannelB(e.target.value as ChannelKey)}
            className="bg-[#07090E] border border-slate-800 rounded px-2 py-1 text-xs text-slate-200"
          >
            {CHANNELS.map((c) => (
              <option key={c.key} value={c.key}>
                Ch B: {c.label}
              </option>
            ))}
          </select>
          <button
            onClick={exportCsv}
            disabled={history.length === 0}
            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-200 flex items-center gap-1"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
        </div>
      </div>

      <div className={`flex-1 grid ${waveField ? 'grid-cols-3' : 'grid-cols-2'} gap-3 min-h-0`}>
        <PlotCard
          channel={CHANNELS.find((c) => c.key === channelA)!}
          history={history}
          hoverIdx={hoverIdx}
          onHover={setHoverIdx}
        />
        <PlotCard
          channel={CHANNELS.find((c) => c.key === channelB)!}
          history={history}
          hoverIdx={hoverIdx}
          onHover={setHoverIdx}
        />
        {waveField && (
          <div className="bg-[#07090E] border border-slate-800 rounded p-2.5 flex flex-col min-h-0">
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span className="text-slate-300 font-medium">Wave Screen Intensity I(y)</span>
              <span className="font-mono text-cyan-400">λ={waveField.wavelengthNm.toFixed(0)} nm</span>
            </div>
            <div className="flex-1 min-h-0">
              <svg viewBox="0 0 260 120" className="w-full h-full">
                <line x1={10} y1={108} x2={250} y2={108} stroke="#1e293b" strokeWidth={1} />
                <polyline
                  fill="none"
                  stroke="#22d3ee"
                  strokeWidth={1.6}
                  points={waveField.screenProfile
                    .map((val, idx) => {
                      const x = 10 + (idx / Math.max(1, waveField.screenProfile.length - 1)) * 240;
                      const y = 106 - val * 92;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ')}
                />
              </svg>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const PlotCard: React.FC<{
  channel: { key: ChannelKey; label: string; unit: string; color: string };
  history: TelemetrySample[];
  hoverIdx: number | null;
  onHover: (idx: number | null) => void;
}> = ({ channel, history, hoverIdx, onHover }) => {
  const values = history.map((h) => h[channel.key]);
  const minVal = values.length > 0 ? Math.min(...values) : 0;
  const maxVal = values.length > 0 ? Math.max(...values) : 1;
  const span = Math.max(1e-9, maxVal - minVal);

  const w = 360;
  const h = 120;
  const padL = 8;
  const padR = 8;
  const padT = 10;
  const padB = 14;

  const latest = values.length > 0 ? values[values.length - 1] : 0;
  const inspectedIdx = hoverIdx !== null && hoverIdx < history.length ? hoverIdx : null;
  const inspectedSample = inspectedIdx !== null ? history[inspectedIdx] : null;

  return (
    <div className="bg-[#07090E] border border-slate-800 rounded p-2.5 flex flex-col min-h-0">
      <div className="flex items-center justify-between text-[11px] mb-1">
        <span className="text-slate-300 font-medium">{channel.label}</span>
        <span className="font-mono font-semibold" style={{ color: channel.color }}>
          {inspectedSample
            ? `${formatScientific(inspectedSample[channel.key], channel.unit, 4)} @ ${formatTimeSI(inspectedSample.tSim)}`
            : formatScientific(latest, channel.unit, 4)}
        </span>
      </div>
      <div className="flex-1 min-h-0">
        {history.length < 2 ? (
          <div className="w-full h-full flex items-center justify-center text-[11px] text-slate-500 font-mono">
            Run simulation to record time-series data
          </div>
        ) : (
          <svg
            viewBox={`0 0 ${w} ${h}`}
            className="w-full h-full cursor-crosshair"
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              onHover(Math.round(ratio * (history.length - 1)));
            }}
            onMouseLeave={() => onHover(null)}
          >
            <line x1={padL} y1={h - padB} x2={w - padR} y2={h - padB} stroke="#1e293b" strokeWidth={1} />
            <line x1={padL} y1={padT} x2={w - padR} y2={padT} stroke="#1e293b" strokeDasharray="3 3" strokeWidth={1} />
            <polyline
              fill="none"
              stroke={channel.color}
              strokeWidth={1.75}
              points={values
                .map((v, i) => {
                  const px = padL + (i / Math.max(1, values.length - 1)) * (w - padL - padR);
                  const py = h - padB - ((v - minVal) / span) * (h - padT - padB);
                  return `${px.toFixed(1)},${py.toFixed(1)}`;
                })
                .join(' ')}
            />
            {inspectedIdx !== null && (
              <line
                x1={padL + (inspectedIdx / Math.max(1, values.length - 1)) * (w - padL - padR)}
                y1={padT}
                x2={padL + (inspectedIdx / Math.max(1, values.length - 1)) * (w - padL - padR)}
                y2={h - padB}
                stroke="#94a3b8"
                strokeDasharray="2 2"
                strokeWidth={1}
              />
            )}
          </svg>
        )}
      </div>
    </div>
  );
};
