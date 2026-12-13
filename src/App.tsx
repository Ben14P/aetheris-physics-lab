import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Crosshair,
  FolderOpen,
  Hand,
  MousePointer2,
  Pause,
  Play,
  RotateCcw,
  Ruler,
  SkipForward,
  SlidersHorizontal,
} from 'lucide-react';
import { InspectorPanel } from './components/InspectorPanel';
import { CameraState, LabCanvas, SelectionItem } from './components/LabCanvas';
import { LeftPalette } from './components/LeftPalette';
import { LensDesignerView } from './components/LensDesignerView';
import { MaterialEditorModal } from './components/MaterialEditorModal';
import { PresetsModal, SavedExperiment } from './components/PresetsModal';
import { TelemetryGraphs } from './components/TelemetryGraphs';
import {
  formatDistanceSI,
  formatTimeSI,
  SPATIAL_SCALE_PRESETS,
  SPEED_OF_LIGHT,
  TIME_SCALE_PRESETS,
} from './engine/constants';
import { DEFAULT_MATERIALS, getRefractiveIndex, loadCustomMaterials, saveCustomMaterials } from './engine/materials';
import { stepPhotons, traceOpticsScene } from './engine/opticsEngine';
import { getGravitationalFieldAt, stepPhysics } from './engine/physicsEngine';
import {
  buildExperimentPresets,
  createGravityBody,
  createLightSource,
  createSimObject,
  DEFAULT_ENVIRONMENT,
  DEFAULT_OVERLAYS,
} from './engine/presets';
import {
  EnvironmentConfig,
  ExperimentPreset,
  GravityBody,
  GravityBodyType,
  LightSource,
  LightSourceType,
  Material,
  OverlayConfig,
  PhotonPacket,
  SimObject,
  SimObjectKind,
  TelemetrySample,
} from './engine/types';

const SAVED_EXPERIMENTS_KEY = 'aetheris_saved_experiments_v1';

function cloneState<T>(val: T): T {
  return JSON.parse(JSON.stringify(val));
}

export default function App() {
  // Workspace navigation
  const [workspaceView, setWorkspaceView] = useState<'lab' | 'lens' | 'data'>('lab');
  const [showPresetsModal, setShowPresetsModal] = useState(false);
  const [showMaterialEditor, setShowMaterialEditor] = useState(false);
  const [showBottomGraphs, setShowBottomGraphs] = useState(false);
  const [showOverlaysMenu, setShowOverlaysMenu] = useState(false);

  // Materials Library
  const [materials, setMaterials] = useState<Material[]>(() => [...DEFAULT_MATERIALS, ...loadCustomMaterials()]);
  const materialsMap = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const [activeMaterialId, setActiveMaterialId] = useState<string>('glass_crown');

  // Presets & Saved Experiments
  const presets = useMemo(() => buildExperimentPresets(materialsMap), [materialsMap]);
  const [savedExperiments, setSavedExperiments] = useState<SavedExperiment[]>(() => {
    try {
      const raw = localStorage.getItem(SAVED_EXPERIMENTS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Simulation State
  const initialPreset = presets[0];
  const [activePresetName, setActivePresetName] = useState<string>(initialPreset.name);
  const [objects, setObjects] = useState<SimObject[]>(() => cloneState(initialPreset.objects));
  const [lights, setLights] = useState<LightSource[]>(() => cloneState(initialPreset.lights));
  const [gravityBodies, setGravityBodies] = useState<GravityBody[]>(() => cloneState(initialPreset.gravityBodies));
  const [environment, setEnvironment] = useState<EnvironmentConfig>(() => ({
    ...DEFAULT_ENVIRONMENT,
    ...initialPreset.environment,
  }));
  const [overlays, setOverlays] = useState<OverlayConfig>(() => ({
    ...DEFAULT_OVERLAYS,
    ...initialPreset.overlays,
  }));
  const [camera, setCamera] = useState<CameraState>(() => ({ ...initialPreset.camera }));

  // Initial snapshot for Reset to t0
  const initialSnapshotRef = useRef<{
    objects: SimObject[];
    lights: LightSource[];
    gravityBodies: GravityBody[];
    environment: EnvironmentConfig;
    overlays: OverlayConfig;
    camera: CameraState;
  }>({
    objects: cloneState(initialPreset.objects),
    lights: cloneState(initialPreset.lights),
    gravityBodies: cloneState(initialPreset.gravityBodies),
    environment: { ...DEFAULT_ENVIRONMENT, ...initialPreset.environment },
    overlays: { ...DEFAULT_OVERLAYS, ...initialPreset.overlays },
    camera: { ...initialPreset.camera },
  });

  // Clock & Playback Controls
  const [isRunning, setIsRunning] = useState(false);
  const [timeScale, setTimeScale] = useState<number>(initialPreset.recommendedTimeScale);
  const [timeStep, setTimeStep] = useState<number>(initialPreset.recommendedTimeStep);
  const [simTimeS, setSimTimeS] = useState<number>(0);
  const [realTimeS, setRealTimeS] = useState<number>(0);

  // Interaction & Tool State
  const [activeTool, setActiveTool] = useState<'select' | 'pan' | 'measure'>('select');
  const [followSelected, setFollowSelected] = useState(false);
  const [selection, setSelection] = useState<SelectionItem[]>([]);
  const [photons, setPhotons] = useState<PhotonPacket[]>([]);
  const [telemetryHistory, setTelemetryHistory] = useState<TelemetrySample[]>([]);

  // Live optical ray trace (recomputed reactively on any edit or simulation step)
  const sceneExtentM = useMemo(() => Math.max(4, 1200 / camera.pixelsPerMeter), [camera.pixelsPerMeter]);

  const opticsOutput = useMemo(
    () => traceOpticsScene(objects, lights, gravityBodies, materialsMap, environment, simTimeS, sceneExtentM),
    [objects, lights, gravityBodies, materialsMap, environment, simTimeS, sceneExtentM]
  );

  // Record a telemetry sample helper
  const recordTelemetry = useCallback(
    (tS: number, tR: number, objs: SimObject[], lts: LightSource[], gbs: GravityBody[]) => {
      let selObj: SimObject | undefined;
      if (selection.length > 0 && selection[0].kind === 'object') {
        selObj = objs.find((o) => o.id === selection[0].id);
      }
      if (!selObj) selObj = objs[0];

      const mat = selObj ? materialsMap.get(selObj.materialId) : undefined;
      const wl = lts[0]?.wavelengthNm ?? 532;
      const nVal = selObj && mat ? getRefractiveIndex(mat, wl, selObj.temperature) : 1.0;
      const speed = selObj ? Math.hypot(selObj.vx, selObj.vy) : 0;
      const gVec = selObj ? getGravitationalFieldAt(selObj.x, selObj.y, gbs, environment.labGravityY) : { x: 0, y: 0 };

      let detectorPowerW = 0;
      let detectorPhotons = 0;
      let detectedWavelengthNm = wl;
      for (const o of objs) {
        if (o.kind === 'detector') {
          detectorPowerW += o.detectedPowerW ?? 0;
          detectorPhotons += o.detectedPhotons ?? 0;
          if (o.lastDetectedWavelengthNm) detectedWavelengthNm = o.lastDetectedWavelengthNm;
        }
      }

      let ke = 0;
      for (const o of objs) {
        if (!o.isStatic) ke += 0.5 * o.mass * (o.vx * o.vx + o.vy * o.vy);
      }

      const sample: TelemetrySample = {
        tSim: tS,
        tReal: tR,
        selectedSpeed: speed,
        selectedTempK: selObj ? selObj.temperature : environment.ambientTempK,
        selectedRefractiveIndex: nVal,
        selectedMass: selObj ? selObj.mass : 0,
        selectedGravityG: Math.hypot(gVec.x, gVec.y),
        totalOpticalPowerW: opticsOutput.totalEmittedPowerW,
        detectorPowerW,
        detectorPhotons,
        detectedWavelengthNm,
        systemKineticEnergyJ: ke,
      };

      setTelemetryHistory((prev) => (prev.length >= 240 ? [...prev.slice(1), sample] : [...prev, sample]));
    },
    [selection, materialsMap, environment.labGravityY, environment.ambientTempK, opticsOutput.totalEmittedPowerW]
  );

  // Advance a single physics + photon step
  const advanceStep = useCallback(
    (dtSim: number, dtReal: number) => {
      setObjects((prevObjs) => {
        const res = stepPhysics(prevObjs, gravityBodies, materialsMap, environment, dtSim);
        setGravityBodies(res.gravityBodies);

        if (environment.opticalMode === 'photon') {
          setPhotons((prevPh) =>
            stepPhotons(prevPh, res.objects, lights, res.gravityBodies, materialsMap, environment, dtSim, sceneExtentM)
          );
        }

        // Move moving light sources (e.g. relativistic Doppler sources!)
        setLights((prevLights) =>
          prevLights.map((l) => {
            if (Math.abs(l.vx) < 1e-6 && Math.abs(l.vy) < 1e-6) return l;
            return { ...l, x: l.x + l.vx * dtSim, y: l.y + l.vy * dtSim };
          })
        );

        setSimTimeS((t) => {
          const nextSim = t + dtSim;
          setRealTimeS((r) => {
            const nextReal = r + dtReal;
            recordTelemetry(nextSim, nextReal, res.objects, lights, res.gravityBodies);
            return nextReal;
          });
          return nextSim;
        });

        return res.objects;
      });
    },
    [gravityBodies, materialsMap, environment, lights, sceneExtentM, recordTelemetry]
  );

  // Main Animation Loop
  useEffect(() => {
    if (!isRunning) return;
    let rafId = 0;
    let lastTs = performance.now();

    const loop = (now: number) => {
      const realDt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      // Advance simulated time by realDt * timeScale (never alter c!)
      const targetSimDt = realDt * timeScale;
      const stepDt = Math.min(targetSimDt, Math.max(timeStep, targetSimDt));
      advanceStep(stepDt, realDt);
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [isRunning, timeScale, timeStep, advanceStep]);

  // Preset Loader
  const handleLoadPreset = useCallback((preset: ExperimentPreset) => {
    setIsRunning(false);
    setActivePresetName(preset.name);
    const nextObjs = cloneState(preset.objects);
    const nextLights = cloneState(preset.lights);
    const nextGrav = cloneState(preset.gravityBodies);
    const nextEnv: EnvironmentConfig = { ...DEFAULT_ENVIRONMENT, ...preset.environment };
    const nextOverlays: OverlayConfig = { ...DEFAULT_OVERLAYS, ...preset.overlays };
    const nextCam: CameraState = { ...preset.camera };

    initialSnapshotRef.current = {
      objects: cloneState(nextObjs),
      lights: cloneState(nextLights),
      gravityBodies: cloneState(nextGrav),
      environment: cloneState(nextEnv),
      overlays: cloneState(nextOverlays),
      camera: cloneState(nextCam),
    };

    setObjects(nextObjs);
    setLights(nextLights);
    setGravityBodies(nextGrav);
    setEnvironment(nextEnv);
    setOverlays(nextOverlays);
    setCamera(nextCam);
    setTimeScale(preset.recommendedTimeScale);
    setTimeStep(preset.recommendedTimeStep);
    setSimTimeS(0);
    setRealTimeS(0);
    setPhotons([]);
    setTelemetryHistory([]);
    setSelection([]);
  }, []);

  const handleReset = useCallback(() => {
    setIsRunning(false);
    const snap = initialSnapshotRef.current;
    setObjects(cloneState(snap.objects));
    setLights(cloneState(snap.lights));
    setGravityBodies(cloneState(snap.gravityBodies));
    setEnvironment(cloneState(snap.environment));
    setOverlays(cloneState(snap.overlays));
    setCamera(cloneState(snap.camera));
    setSimTimeS(0);
    setRealTimeS(0);
    setPhotons([]);
    setTelemetryHistory([]);
    setSelection([]);
  }, []);

  // Spawn helpers
  const spawnObjectAt = useCallback(
    (kind: SimObjectKind, x: number, y: number, overrideMatId?: string) => {
      const mat = materialsMap.get(overrideMatId ?? activeMaterialId) ?? materials[0];
      const scaleFactor = Math.max(1e-6, 120 / camera.pixelsPerMeter);
      const created = createSimObject(kind, x, y, mat, {
        radius: 0.45 * scaleFactor,
        baseRadius: 0.45 * scaleFactor,
        width: (kind === 'mirror' || kind === 'slit' || kind === 'thinFilm' ? 0.08 : kind === 'lens' ? 0.28 : 1.0) * scaleFactor,
        baseWidth: (kind === 'mirror' || kind === 'slit' || kind === 'thinFilm' ? 0.08 : kind === 'lens' ? 0.28 : 1.0) * scaleFactor,
        height: (kind === 'lens' || kind === 'mirror' || kind === 'slit' ? 1.8 : 0.8) * scaleFactor,
        baseHeight: (kind === 'lens' || kind === 'mirror' || kind === 'slit' ? 1.8 : 0.8) * scaleFactor,
      });
      setObjects((prev) => [...prev, created]);
      setSelection([{ kind: 'object', id: created.id }]);
    },
    [materialsMap, activeMaterialId, materials, camera.pixelsPerMeter]
  );

  const spawnLightAt = useCallback(
    (type: LightSourceType, x: number, y: number) => {
      const scaleFactor = Math.max(1e-6, 120 / camera.pixelsPerMeter);
      const created = createLightSource(type, x, y, {
        beamDiameter: (type === 'laser' || type === 'pulsed' ? 0.08 : 1.0) * scaleFactor,
      });
      setLights((prev) => [...prev, created]);
      setSelection([{ kind: 'light', id: created.id }]);
    },
    [camera.pixelsPerMeter]
  );

  const spawnGravityAt = useCallback((type: GravityBodyType, x: number, y: number) => {
    const created = createGravityBody(type, x, y);
    setGravityBodies((prev) => [...prev, created]);
    setSelection([{ kind: 'gravity', id: created.id }]);
  }, []);

  const handleDropPaletteItem = useCallback(
    (payload: string, wx: number, wy: number) => {
      const [group, kind] = payload.split(':');
      if (group === 'light') {
        spawnLightAt(kind as LightSourceType, wx, wy);
      } else if (group === 'grav') {
        spawnGravityAt(kind as GravityBodyType, wx, wy);
      } else if (group === 'obj') {
        if (kind === 'projectile') {
          const mat = materialsMap.get('steel') ?? materials[0];
          const proj = createSimObject('circle', wx, wy, mat, {
            name: 'Steel Impactor',
            radius: 0.2,
            baseRadius: 0.2,
            vx: 10,
            mass: 2.0,
            isStatic: false,
          });
          setObjects((prev) => [...prev, proj]);
          setSelection([{ kind: 'object', id: proj.id }]);
        } else {
          spawnObjectAt(kind as SimObjectKind, wx, wy);
        }
      }
    },
    [spawnLightAt, spawnGravityAt, spawnObjectAt, materialsMap, materials]
  );

  // Duplicate & Delete
  const handleDuplicateSelected = useCallback(() => {
    const offset = 0.25 * (120 / camera.pixelsPerMeter);
    const newSel: SelectionItem[] = [];
    for (const item of selection) {
      if (item.kind === 'object') {
        const orig = objects.find((o) => o.id === item.id);
        if (orig) {
          const copy: SimObject = {
            ...cloneState(orig),
            id: `obj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            x: orig.x + offset,
            y: orig.y + offset,
          };
          setObjects((prev) => [...prev, copy]);
          newSel.push({ kind: 'object', id: copy.id });
        }
      } else if (item.kind === 'light') {
        const orig = lights.find((l) => l.id === item.id);
        if (orig) {
          const copy: LightSource = {
            ...cloneState(orig),
            id: `light_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            x: orig.x + offset,
            y: orig.y + offset,
          };
          setLights((prev) => [...prev, copy]);
          newSel.push({ kind: 'light', id: copy.id });
        }
      } else if (item.kind === 'gravity') {
        const orig = gravityBodies.find((g) => g.id === item.id);
        if (orig) {
          const copy: GravityBody = {
            ...cloneState(orig),
            id: `grav_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            x: orig.x + offset,
            y: orig.y + offset,
          };
          setGravityBodies((prev) => [...prev, copy]);
          newSel.push({ kind: 'gravity', id: copy.id });
        }
      }
    }
    if (newSel.length > 0) setSelection(newSel);
  }, [selection, objects, lights, gravityBodies, camera.pixelsPerMeter]);

  const handleDeleteSelected = useCallback(() => {
    if (selection.length === 0) return;
    const objIds = new Set(selection.filter((s) => s.kind === 'object').map((s) => s.id));
    const lightIds = new Set(selection.filter((s) => s.kind === 'light').map((s) => s.id));
    const gravIds = new Set(selection.filter((s) => s.kind === 'gravity').map((s) => s.id));
    if (objIds.size > 0) setObjects((prev) => prev.filter((o) => !objIds.has(o.id)));
    if (lightIds.size > 0) setLights((prev) => prev.filter((l) => !lightIds.has(l.id)));
    if (gravIds.size > 0) setGravityBodies((prev) => prev.filter((g) => !gravIds.has(g.id)));
    setSelection([]);
  }, [selection]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setIsRunning((r) => !r);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        handleDeleteSelected();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleDuplicateSelected();
      } else if (e.key.toLowerCase() === 's') {
        advanceStep(timeStep, timeStep / Math.max(1e-12, timeScale));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDeleteSelected, handleDuplicateSelected, advanceStep, timeStep, timeScale]);

  // Save / Load Experiments
  const handleSaveCurrent = (name: string) => {
    const exp: SavedExperiment = {
      id: `exp_${Date.now().toString(36)}`,
      name,
      savedAt: new Date().toISOString(),
      camera,
      environment,
      overlays,
      objects,
      lights,
      gravityBodies,
    };
    const next = [exp, ...savedExperiments];
    setSavedExperiments(next);
    try {
      localStorage.setItem(SAVED_EXPERIMENTS_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota error
    }
  };

  const handleLoadSaved = (exp: SavedExperiment) => {
    setIsRunning(false);
    setActivePresetName(exp.name);
    setObjects(cloneState(exp.objects));
    setLights(cloneState(exp.lights));
    setGravityBodies(cloneState(exp.gravityBodies));
    setEnvironment(cloneState(exp.environment));
    setOverlays(cloneState(exp.overlays));
    setCamera(cloneState(exp.camera));
    setSimTimeS(0);
    setRealTimeS(0);
    setTelemetryHistory([]);
    setSelection([]);
  };

  const handleDeleteSaved = (id: string) => {
    const next = savedExperiments.filter((e) => e.id !== id);
    setSavedExperiments(next);
    try {
      localStorage.setItem(SAVED_EXPERIMENTS_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  };

  const handleExportJson = () => {
    const payload = { name: activePresetName, camera, environment, overlays, objects, lights, gravityBodies };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activePresetName.toLowerCase().replace(/\s+/g, '_')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (raw: string) => {
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed.objects) || !Array.isArray(parsed.lights)) return;
      setIsRunning(false);
      setActivePresetName(parsed.name || 'Imported Experiment');
      setObjects(parsed.objects);
      setLights(parsed.lights);
      setGravityBodies(parsed.gravityBodies || []);
      if (parsed.environment) setEnvironment({ ...DEFAULT_ENVIRONMENT, ...parsed.environment });
      if (parsed.overlays) setOverlays({ ...DEFAULT_OVERLAYS, ...parsed.overlays });
      if (parsed.camera) setCamera(parsed.camera);
      setSimTimeS(0);
      setRealTimeS(0);
      setTelemetryHistory([]);
    } catch {
      // Invalid JSON ignored safely
    }
  };

  const handleSaveCustomMaterial = (mat: Material) => {
    const next = [...materials, mat];
    setMaterials(next);
    saveCustomMaterials(next.filter((m) => m.isCustom));
    setActiveMaterialId(mat.id);
  };

  const handleApplyMaterialToSelection = (materialId: string) => {
    setActiveMaterialId(materialId);
    const objIds = new Set(selection.filter((s) => s.kind === 'object').map((s) => s.id));
    if (objIds.size > 0) {
      setObjects((prev) => prev.map((o) => (objIds.has(o.id) ? { ...o, materialId } : o)));
    }
  };

  const lightTravelPerRealSecM = SPEED_OF_LIGHT * timeScale;

  return (
    <div className="h-screen w-screen flex flex-col bg-[#07090E] text-slate-100 overflow-hidden">
      {/* Top Bar (3-zone contract: Wordmark | 3 Workspace Tabs | 1 Primary Action) */}
      <header className="h-12 shrink-0 px-5 border-b border-slate-800/90 bg-[#090D16] flex items-center justify-between gap-8">
        <span className="text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
          Aetheris Physics Lab
        </span>

        <nav className="flex items-center gap-6 text-xs font-medium">
          {(
            [
              ['lab', 'Laboratory'],
              ['lens', 'Lens Designer'],
              ['data', 'Graphs & Data'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setWorkspaceView(id)}
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                workspaceView === id
                  ? 'border-cyan-400 text-cyan-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        <button
          onClick={() => setShowPresetsModal(true)}
          className="px-3.5 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <FolderOpen className="w-3.5 h-3.5" /> Presets & Save
        </button>
      </header>

      {/* Main Content Area */}
      {workspaceView === 'lens' ? (
        <LensDesignerView
          materials={materials}
          onInsertLensToLab={(lens) => {
            setObjects((prev) => [...prev, { ...lens, x: camera.x, y: camera.y }]);
            setWorkspaceView('lab');
          }}
          onInsertOpticalSystemToLab={(lensList) => {
            setObjects((prev) => [
              ...prev,
              ...lensList.map((l) => ({ ...l, x: camera.x + l.x, y: camera.y + l.y })),
            ]);
            setWorkspaceView('lab');
          }}
        />
      ) : workspaceView === 'data' ? (
        <div className="flex-1 overflow-hidden">
          <TelemetryGraphs history={telemetryHistory} waveField={opticsOutput.waveField} />
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {/* Workspace Instrument Toolbar */}
          <div className="h-10 shrink-0 px-3 bg-[#0B0F17] border-b border-slate-800/80 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-1.5">
              {/* Pointer Tools */}
              <div className="flex items-center bg-[#07090E] border border-slate-800 rounded p-0.5">
                <ToolBtn active={activeTool === 'select'} onClick={() => setActiveTool('select')} title="Select & Drag Objects">
                  <MousePointer2 className="w-3.5 h-3.5" />
                </ToolBtn>
                <ToolBtn active={activeTool === 'pan'} onClick={() => setActiveTool('pan')} title="Pan Stage">
                  <Hand className="w-3.5 h-3.5" />
                </ToolBtn>
                <ToolBtn active={activeTool === 'measure'} onClick={() => setActiveTool('measure')} title="Distance Ruler">
                  <Ruler className="w-3.5 h-3.5" />
                </ToolBtn>
              </div>

              <button
                onClick={() => setFollowSelected((f) => !f)}
                className={`px-2 py-1 rounded border text-[11px] flex items-center gap-1 whitespace-nowrap ${
                  followSelected
                    ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300'
                    : 'bg-[#07090E] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
                title="High-Speed Camera Follow Selected Object"
              >
                <Crosshair className="w-3 h-3" /> Follow
              </button>

              {/* Quick Preset Selector */}
              <select
                value={presets.find((p) => p.name === activePresetName)?.id ?? ''}
                onChange={(e) => {
                  const found = presets.find((p) => p.id === e.target.value);
                  if (found) handleLoadPreset(found);
                }}
                className="bg-[#07090E] border border-slate-800 rounded px-2 py-1 text-xs text-slate-200 max-w-[230px]"
              >
                <option value="" disabled>
                  {activePresetName}
                </option>
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              {/* Spatial Scale Selector (nm to AU) */}
              <select
                value=""
                onChange={(e) => {
                  const found = SPATIAL_SCALE_PRESETS.find((s) => s.label === e.target.value);
                  if (found) setCamera((c) => ({ ...c, pixelsPerMeter: found.pixelsPerMeter }));
                }}
                className="bg-[#07090E] border border-slate-800 rounded px-2 py-1 text-[11px] text-slate-300"
              >
                <option value="">Scale: {formatDistanceSI(120 / camera.pixelsPerMeter, 2)}/120px</option>
                {SPATIAL_SCALE_PRESETS.map((s) => (
                  <option key={s.label} value={s.label}>
                    Zoom to {s.label}
                  </option>
                ))}
              </select>

              {/* Visualization Overlays Dropdown */}
              <div className="relative">
                <button
                  onClick={() => setShowOverlaysMenu((v) => !v)}
                  className="px-2.5 py-1 rounded bg-[#07090E] border border-slate-800 hover:border-slate-700 text-slate-200 text-[11px] flex items-center gap-1.5 whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3 h-3 text-cyan-400" /> Overlays
                </button>
                {showOverlaysMenu && (
                  <div className="absolute right-0 mt-1 w-56 bg-[#0B0F17] border border-slate-700 rounded shadow-xl p-2.5 z-40 space-y-1.5 text-xs">
                    {(
                      [
                        ['showGrid', 'Coordinate Grid'],
                        ['showRays', 'Light Rays'],
                        ['showRayNormals', 'Surface Normals & TIR'],
                        ['showWavefronts', 'Wave Interference Field'],
                        ['showThermalMap', 'Thermal Heatmap'],
                        ['showStressMap', 'Mechanical Stress Map'],
                        ['showSpacetimeGrid', 'Spacetime Curvature Grid'],
                        ['showFocalPoints', 'Lens Focal Points'],
                        ['showVelocityVectors', 'Velocity Vectors'],
                        ['showGravityVectors', 'Gravity Vectors'],
                        ['showLabels', 'Object Labels'],
                      ] as Array<[keyof OverlayConfig, string]>
                    ).map(([key, label]) => (
                      <label key={key} className="flex items-center justify-between text-slate-300 cursor-pointer py-0.5">
                        <span>{label}</span>
                        <input
                          type="checkbox"
                          checked={overlays[key]}
                          onChange={(e) => setOverlays((o) => ({ ...o, [key]: e.target.checked }))}
                        />
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <button
                onClick={() => setShowBottomGraphs((g) => !g)}
                className={`px-2.5 py-1 rounded border text-[11px] flex items-center gap-1 whitespace-nowrap ${
                  showBottomGraphs
                    ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300'
                    : 'bg-[#07090E] border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <Activity className="w-3 h-3" /> Graphs
                {showBottomGraphs ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
              </button>
            </div>
          </div>

          {/* 3-Column Lab Workbench */}
          <div className="flex-1 flex min-h-0 overflow-hidden">
            <LeftPalette
              materials={materials}
              activeMaterialId={activeMaterialId}
              onSelectMaterialId={setActiveMaterialId}
              onApplyMaterialToSelection={handleApplyMaterialToSelection}
              onSpawnObject={(kind, matId) => spawnObjectAt(kind, camera.x, camera.y, matId)}
              onSpawnLight={(type) => spawnLightAt(type, camera.x - 1.5 * (120 / camera.pixelsPerMeter), camera.y)}
              onSpawnGravity={(type) => spawnGravityAt(type, camera.x, camera.y)}
              onOpenMaterialEditor={() => setShowMaterialEditor(true)}
              environment={environment}
              onChangeEnvironment={setEnvironment}
              approximationNotes={opticsOutput.approximationNotes}
            />

            <div className="flex-1 flex flex-col min-w-0 min-h-0">
              <div className="flex-1 min-h-0">
                <LabCanvas
                  objects={objects}
                  lights={lights}
                  gravityBodies={gravityBodies}
                  materialsMap={materialsMap}
                  rays={opticsOutput.segments}
                  photons={photons}
                  waveField={opticsOutput.waveField}
                  environment={environment}
                  overlays={overlays}
                  camera={camera}
                  setCamera={setCamera}
                  selection={selection}
                  setSelection={setSelection}
                  activeTool={activeTool}
                  onUpdateObjects={setObjects}
                  onUpdateLights={setLights}
                  onUpdateGravity={setGravityBodies}
                  onDropPaletteItem={handleDropPaletteItem}
                  followSelected={followSelected}
                />
              </div>

              {showBottomGraphs && (
                <div className="h-[220px] shrink-0 border-t border-slate-800">
                  <TelemetryGraphs history={telemetryHistory} waveField={opticsOutput.waveField} compact />
                </div>
              )}
            </div>

            <InspectorPanel
              selection={selection}
              objects={objects}
              lights={lights}
              gravityBodies={gravityBodies}
              materials={materials}
              onUpdateObject={(id, patch) =>
                setObjects((prev) => prev.map((o) => (o.id === id ? { ...o, ...patch } : o)))
              }
              onUpdateLight={(id, patch) =>
                setLights((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)))
              }
              onUpdateGravity={(id, patch) =>
                setGravityBodies((prev) => prev.map((g) => (g.id === id ? { ...g, ...patch } : g)))
              }
              onDuplicateSelected={handleDuplicateSelected}
              onDeleteSelected={handleDeleteSelected}
            />
          </div>

          {/* Bottom Simulation Clock & High-Speed Slow-Motion Dock */}
          <footer className="h-12 shrink-0 px-4 bg-[#090D16] border-t border-slate-800/90 flex items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setIsRunning((r) => !r)}
                className={`px-3 py-1.5 rounded font-medium flex items-center gap-1.5 transition-colors ${
                  isRunning ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50' : 'bg-cyan-600 hover:bg-cyan-500 text-white'
                }`}
              >
                {isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {isRunning ? 'Pause' : 'Play'}
              </button>
              <button
                onClick={() => {
                  setIsRunning(false);
                  advanceStep(timeStep, timeStep / Math.max(1e-12, timeScale));
                }}
                className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1"
                title="Advance one step (S)"
              >
                <SkipForward className="w-3.5 h-3.5" /> Step
              </button>
              <button
                onClick={handleReset}
                className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1"
                title="Reset to initial conditions"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset
              </button>
            </div>

            {/* Time Scale & Sub-Nanosecond Speed Controller */}
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5">
                <span className="text-slate-400">Time Scale:</span>
                <select
                  value={TIME_SCALE_PRESETS.some((t) => Math.abs(t.value - timeScale) < t.value * 0.01) ? timeScale : 'custom'}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    if (!Number.isNaN(val)) {
                      setTimeScale(val);
                      setTimeStep(Math.min(1 / 60, val / 60));
                    }
                  }}
                  className="bg-[#07090E] border border-slate-800 rounded px-2 py-1 font-mono text-xs text-cyan-300"
                >
                  {TIME_SCALE_PRESETS.map((t) => (
                    <option key={t.label} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                  <option value="custom">Custom ({timeScale.toExponential(1)} s/s)</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-slate-400">Δt (s):</span>
                <input
                  type="number"
                  step="any"
                  value={Number(timeStep.toPrecision(4))}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (!Number.isNaN(v) && v > 0) setTimeStep(v);
                  }}
                  className="w-24 bg-[#07090E] border border-slate-800 rounded px-2 py-1 font-mono text-xs text-slate-200"
                />
              </div>
            </div>

            {/* Simulated Time, Real Elapsed Time & Exact c Distance Calibration */}
            <div className="flex items-center gap-4 font-mono text-[11px] text-slate-300">
              <div>
                <span className="text-slate-500">t_sim: </span>
                <span className="text-cyan-300">{formatTimeSI(simTimeS)}</span>
              </div>
              <div>
                <span className="text-slate-500">t_real: </span>
                <span>{realTimeS.toFixed(2)} s</span>
              </div>
              <div className="hidden xl:block text-slate-400" title="Distance light travels in 1 real second at current time scale (c is constant)">
                c·scale: {formatDistanceSI(lightTravelPerRealSecM, 2)}/real s
              </div>
            </div>
          </footer>
        </div>
      )}

      {/* Modals */}
      {showPresetsModal && (
        <PresetsModal
          presets={presets}
          savedExperiments={savedExperiments}
          onLoadPreset={handleLoadPreset}
          onSaveCurrent={handleSaveCurrent}
          onLoadSaved={handleLoadSaved}
          onDeleteSaved={handleDeleteSaved}
          onExportJson={handleExportJson}
          onImportJson={handleImportJson}
          onClose={() => setShowPresetsModal(false)}
        />
      )}

      {showMaterialEditor && (
        <MaterialEditorModal
          onClose={() => setShowMaterialEditor(false)}
          onSaveMaterial={handleSaveCustomMaterial}
        />
      )}
    </div>
  );
}

const ToolBtn: React.FC<{ active: boolean; onClick: () => void; title: string; children: React.ReactNode }> = ({
  active,
  onClick,
  title,
  children,
}) => (
  <button
    onClick={onClick}
    title={title}
    className={`p-1.5 rounded transition-colors ${
      active ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
    }`}
  >
    {children}
  </button>
);
