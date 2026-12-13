import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatDistanceSI,
  formatScientific,
  temperatureToColor,
  wavelengthToRGB,
} from '../engine/constants';
import { getObjectWorldPolygon, localToWorld, pointInObject } from '../engine/geometry';
import { computeLensMetrics } from '../engine/opticsEngine';
import { getBlackHoleMetrics, getGravitationalFieldAt } from '../engine/physicsEngine';
import {
  EnvironmentConfig,
  GravityBody,
  LightSource,
  Material,
  OverlayConfig,
  PhotonPacket,
  RaySegment,
  SimObject,
  WaveInterferenceField,
} from '../engine/types';

export type SelectionItem =
  | { kind: 'object'; id: string }
  | { kind: 'light'; id: string }
  | { kind: 'gravity'; id: string };

export interface CameraState {
  x: number; // world center x (m)
  y: number; // world center y (m)
  pixelsPerMeter: number;
}

interface LabCanvasProps {
  objects: SimObject[];
  lights: LightSource[];
  gravityBodies: GravityBody[];
  materialsMap: Map<string, Material>;
  rays: RaySegment[];
  photons: PhotonPacket[];
  waveField: WaveInterferenceField | null;
  environment: EnvironmentConfig;
  overlays: OverlayConfig;
  camera: CameraState;
  setCamera: React.Dispatch<React.SetStateAction<CameraState>>;
  selection: SelectionItem[];
  setSelection: React.Dispatch<React.SetStateAction<SelectionItem[]>>;
  activeTool: 'select' | 'pan' | 'measure';
  onUpdateObjects: (updater: (prev: SimObject[]) => SimObject[]) => void;
  onUpdateLights: (updater: (prev: LightSource[]) => LightSource[]) => void;
  onUpdateGravity: (updater: (prev: GravityBody[]) => GravityBody[]) => void;
  onDropPaletteItem?: (payload: string, worldX: number, worldY: number) => void;
  followSelected?: boolean;
}

type DragMode =
  | { type: 'none' }
  | { type: 'pan'; startScreenX: number; startScreenY: number; startCamX: number; startCamY: number }
  | { type: 'move_selection'; lastWorldX: number; lastWorldY: number }
  | { type: 'rotate_item'; item: SelectionItem; centerX: number; centerY: number }
  | { type: 'cone_handle'; lightId: string; centerX: number; centerY: number; baseAngle: number }
  | { type: 'resize_object'; objId: string; centerX: number; centerY: number }
  | { type: 'marquee'; startX: number; startY: number; curX: number; curY: number }
  | { type: 'measure'; startX: number; startY: number; curX: number; curY: number };

export const LabCanvas: React.FC<LabCanvasProps> = ({
  objects,
  lights,
  gravityBodies,
  materialsMap,
  rays,
  photons,
  waveField,
  environment,
  overlays,
  camera,
  setCamera,
  selection,
  setSelection,
  activeTool,
  onUpdateObjects,
  onUpdateLights,
  onUpdateGravity,
  onDropPaletteItem,
  followSelected,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 900, height: 600 });
  const [cursorWorld, setCursorWorld] = useState<{ x: number; y: number } | null>(null);
  const [dragMode, setDragMode] = useState<DragMode>({ type: 'none' });
  const [measureLine, setMeasureLine] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);

  // Follow selected object camera tracking
  useEffect(() => {
    if (!followSelected || selection.length === 0) return;
    const primary = selection[0];
    if (primary.kind === 'object') {
      const o = objects.find((item) => item.id === primary.id);
      if (o) setCamera((c) => ({ ...c, x: o.x, y: o.y }));
    } else if (primary.kind === 'light') {
      const l = lights.find((item) => item.id === primary.id);
      if (l) setCamera((c) => ({ ...c, x: l.x, y: l.y }));
    } else if (primary.kind === 'gravity') {
      const g = gravityBodies.find((item) => item.id === primary.id);
      if (g) setCamera((c) => ({ ...c, x: g.x, y: g.y }));
    }
  }, [followSelected, selection, objects, lights, gravityBodies, setCamera]);

  // Observe container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(300, Math.floor(entry.contentRect.width));
        const h = Math.max(240, Math.floor(entry.contentRect.height));
        setSize({ width: w, height: h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const worldToScreen = useCallback(
    (wx: number, wy: number) => ({
      sx: size.width * 0.5 + (wx - camera.x) * camera.pixelsPerMeter,
      sy: size.height * 0.5 - (wy - camera.y) * camera.pixelsPerMeter,
    }),
    [size, camera]
  );

  const screenToWorld = useCallback(
    (sx: number, sy: number) => ({
      wx: camera.x + (sx - size.width * 0.5) / camera.pixelsPerMeter,
      wy: camera.y - (sy - size.height * 0.5) / camera.pixelsPerMeter,
    }),
    [size, camera]
  );

  // Main Canvas Render Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Deep Scientific Obsidian Background
    ctx.fillStyle = environment.atmosphereEnabled ? '#09101d' : '#07090E';
    ctx.fillRect(0, 0, size.width, size.height);

    // Optional Atmospheric Rayleigh/Mie Subtle Ambient Gradient
    if (environment.atmosphereEnabled) {
      const grad = ctx.createLinearGradient(0, 0, 0, size.height);
      const rStrength = Math.min(0.22, environment.rayleighStrength * 0.06);
      grad.addColorStop(0, `rgba(14, 65, 130, ${rStrength})`);
      grad.addColorStop(1, `rgba(30, 41, 59, ${rStrength * 0.4})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size.width, size.height);
    }

    // 2. Adaptive Scale-Invariant Precision Grid
    const metersPerPixel = 1 / camera.pixelsPerMeter;
    const targetGridWorld = 90 * metersPerPixel;
    const pow10 = Math.pow(10, Math.floor(Math.log10(Math.max(1e-18, targetGridWorld))));
    const norm = targetGridWorld / pow10;
    const gridStep = norm < 2 ? pow10 : norm < 5 ? 2 * pow10 : 5 * pow10;

    if (overlays.showGrid) {
      const leftW = camera.x - (size.width * 0.5) * metersPerPixel;
      const rightW = camera.x + (size.width * 0.5) * metersPerPixel;
      const bottomW = camera.y - (size.height * 0.5) * metersPerPixel;
      const topW = camera.y + (size.height * 0.5) * metersPerPixel;

      const startX = Math.floor(leftW / gridStep) * gridStep;
      const startY = Math.floor(bottomW / gridStep) * gridStep;

      ctx.lineWidth = 1;
      for (let x = startX; x <= rightW; x += gridStep) {
        const { sx } = worldToScreen(x, 0);
        const isAxis = Math.abs(x) < gridStep * 0.01;
        ctx.strokeStyle = isAxis ? 'rgba(56, 189, 248, 0.22)' : 'rgba(30, 41, 59, 0.55)';
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, size.height);
        ctx.stroke();
      }
      for (let y = startY; y <= topW; y += gridStep) {
        const { sy } = worldToScreen(0, y);
        const isAxis = Math.abs(y) < gridStep * 0.01;
        ctx.strokeStyle = isAxis ? 'rgba(56, 189, 248, 0.22)' : 'rgba(30, 41, 59, 0.55)';
        ctx.beginPath();
        ctx.moveTo(0, sy);
        ctx.lineTo(size.width, sy);
        ctx.stroke();
      }
    }

    // 3. Spacetime Curvature Grid Overlay (for Gravitational Lensing / Black Holes)
    if (overlays.showSpacetimeGrid && gravityBodies.length > 0) {
      const cols = 28;
      const rows = 18;
      const worldW = size.width * metersPerPixel;
      const worldH = size.height * metersPerPixel;
      const x0 = camera.x - worldW * 0.5;
      const y0 = camera.y - worldH * 0.5;

      const warpPoint = (wx: number, wy: number) => {
        let dxTot = 0;
        let dyTot = 0;
        for (const gb of gravityBodies) {
          const rx = gb.x - wx;
          const ry = gb.y - wy;
          const r = Math.hypot(rx, ry);
          const { rs } = getBlackHoleMetrics(gb);
          const scaleR = Math.max(rs * 1.5, gb.radius, worldW * 0.04);
          const pull = (scaleR * 0.45) / (1 + (r * r) / (scaleR * scaleR * 4));
          if (r > 1e-9) {
            dxTot += (rx / r) * pull;
            dyTot += (ry / r) * pull;
          }
        }
        return worldToScreen(wx + dxTot, wy + dyTot);
      };

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.lineWidth = 1;
      for (let r = 0; r <= rows; r++) {
        ctx.beginPath();
        for (let c = 0; c <= cols; c++) {
          const pt = warpPoint(x0 + (c / cols) * worldW, y0 + (r / rows) * worldH);
          if (c === 0) ctx.moveTo(pt.sx, pt.sy);
          else ctx.lineTo(pt.sx, pt.sy);
        }
        ctx.stroke();
      }
      for (let c = 0; c <= cols; c++) {
        ctx.beginPath();
        for (let r = 0; r <= rows; r++) {
          const pt = warpPoint(x0 + (c / cols) * worldW, y0 + (r / rows) * worldH);
          if (r === 0) ctx.moveTo(pt.sx, pt.sy);
          else ctx.lineTo(pt.sx, pt.sy);
        }
        ctx.stroke();
      }
    }

    // 4. Wave Interference Heatmap Overlay
    if (waveField && (environment.opticalMode === 'wave' || overlays.showWavefronts)) {
      const rgb = wavelengthToRGB(waveField.wavelengthNm);
      const cellW = (waveField.width / waveField.cols) * camera.pixelsPerMeter;
      const cellH = (waveField.height / waveField.rows) * camera.pixelsPerMeter;

      for (let r = 0; r < waveField.rows; r++) {
        const wy = waveField.originY + ((r + 1) / waveField.rows) * waveField.height;
        for (let c = 0; c < waveField.cols; c++) {
          const intensity = waveField.intensities[r * waveField.cols + c];
          if (intensity < 0.04) continue;
          const wx = waveField.originX + (c / waveField.cols) * waveField.width;
          const { sx, sy } = worldToScreen(wx, wy);
          ctx.fillStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${(intensity * 0.55).toFixed(3)})`;
          ctx.fillRect(sx, sy, Math.ceil(cellW) + 0.5, Math.ceil(cellH) + 0.5);
        }
      }

      // Draw interference screen fringe profile on the right edge of the wave field
      const edgeX = waveField.originX + waveField.width;
      ctx.beginPath();
      ctx.strokeStyle = rgb.css;
      ctx.lineWidth = 2;
      for (let r = 0; r < waveField.screenProfile.length; r++) {
        const wy = waveField.originY + ((r + 0.5) / waveField.rows) * waveField.height;
        const amp = waveField.screenProfile[r] * (waveField.width * 0.14);
        const { sx, sy } = worldToScreen(edgeX + amp, wy);
        if (r === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }

    // 5. Render Gravitational Bodies (Planets, Stars, Neutron Stars, Black Holes)
    for (const gb of gravityBodies) {
      const { sx, sy } = worldToScreen(gb.x, gb.y);
      const rPx = Math.max(8, gb.radius * camera.pixelsPerMeter);
      const { rs, rPhotonStatic } = getBlackHoleMetrics(gb);
      const rsPx = rs * camera.pixelsPerMeter;
      const rPhPx = rPhotonStatic * camera.pixelsPerMeter;
      const isSelected = selection.some((s) => s.kind === 'gravity' && s.id === gb.id);

      if (gb.type === 'black_hole') {
        const ehPx = Math.max(7, rsPx);
        // Accretion / lensing halo
        const halo = ctx.createRadialGradient(sx, sy, ehPx * 0.9, sx, sy, ehPx * 3.4);
        halo.addColorStop(0, 'rgba(0,0,0,1)');
        halo.addColorStop(0.32, 'rgba(245, 158, 11, 0.32)');
        halo.addColorStop(0.65, 'rgba(56, 189, 248, 0.12)');
        halo.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(sx, sy, ehPx * 3.4, 0, Math.PI * 2);
        ctx.fill();

        // Photon sphere ring (1.5 r_s)
        if (rPhPx > 6) {
          ctx.save();
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.75)';
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.arc(sx, sy, rPhPx, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Event horizon shadow
        ctx.fillStyle = '#020307';
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(sx, sy, ehPx, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        const color =
          gb.type === 'star'
            ? '#fbbf24'
            : gb.type === 'neutron_star'
              ? '#38bdf8'
              : '#60a5fa';
        const grad = ctx.createRadialGradient(sx, sy, rPx * 0.2, sx, sy, rPx * 1.9);
        grad.addColorStop(0, color);
        grad.addColorStop(0.55, `${color}aa`);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(sx, sy, rPx * 1.9, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(sx, sy, rPx, 0, Math.PI * 2);
        ctx.fill();
      }

      if (isSelected) {
        ctx.strokeStyle = '#06b6d4';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(rPx, rsPx, 10) + 6, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (overlays.showLabels) {
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '11px "JetBrains Mono", monospace';
        ctx.fillText(gb.name, sx + Math.max(rPx, rsPx, 10) + 8, sy - 4);
      }

      if (overlays.showVelocityVectors && (Math.abs(gb.vx) > 1e-3 || Math.abs(gb.vy) > 1e-3)) {
        drawArrow(ctx, sx, sy, sx + (gb.vx / Math.max(1, Math.hypot(gb.vx, gb.vy))) * 40, sy - (gb.vy / Math.max(1, Math.hypot(gb.vx, gb.vy))) * 40, '#22d3ee');
      }
    }

    // 6. Render Physical Objects (Glasses, Prisms, Shards, Lenses, Mirrors, Slits, Fluids, Detectors)
    for (const obj of objects) {
      const mat = materialsMap.get(obj.materialId);
      const isSelected = selection.some((s) => s.kind === 'object' && s.id === obj.id);

      // Compute fill color from material, thermal overlay, or stress overlay
      let fillStyle = mat ? mat.color : '#64748b';
      let alpha = mat?.isTransparent ? 0.24 : 0.72;
      if (overlays.showThermalMap) {
        fillStyle = temperatureToColor(obj.temperature, 250, 1800, 0.78);
        alpha = 1;
      } else if (overlays.showStressMap && mat) {
        const stressRatio = Math.min(1, obj.stressPa / Math.max(1, mat.tensileStrength));
        if (stressRatio > 0.04) {
          fillStyle = `rgba(${Math.round(60 + 195 * stressRatio)}, ${Math.round(210 - 150 * stressRatio)}, 80, 0.75)`;
          alpha = 1;
        }
      }

      ctx.save();
      if (obj.kind === 'circle') {
        const { sx, sy } = worldToScreen(obj.x, obj.y);
        const rPx = Math.max(2, obj.radius * camera.pixelsPerMeter);
        ctx.beginPath();
        ctx.arc(sx, sy, rPx, 0, Math.PI * 2);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = fillStyle;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = isSelected ? '#06b6d4' : obj.isMolten ? '#f97316' : 'rgba(148, 163, 184, 0.75)';
        ctx.lineWidth = isSelected ? 2 : 1.2;
        ctx.stroke();

        // Subtle optical specular highlight for transparent spheres
        if (mat?.isTransparent && !overlays.showThermalMap) {
          ctx.beginPath();
          ctx.arc(sx - rPx * 0.28, sy - rPx * 0.28, rPx * 0.35, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
          ctx.fill();
        }
      } else if (obj.kind === 'fluid') {
        const hw = obj.width * 0.5;
        const hh = obj.height * 0.5;
        const heights = obj.waveHeights ?? [0, 0];
        const N = heights.length;
        ctx.beginPath();
        const bl = worldToScreen(
          localToWorld(obj, -hw, -hh).x,
          localToWorld(obj, -hw, -hh).y
        );
        const br = worldToScreen(
          localToWorld(obj, hw, -hh).x,
          localToWorld(obj, hw, -hh).y
        );
        ctx.moveTo(bl.sx, bl.sy);
        ctx.lineTo(br.sx, br.sy);
        for (let i = N - 1; i >= 0; i--) {
          const lx = -hw + (obj.width * i) / Math.max(1, N - 1);
          const ly = hh + heights[i];
          const wp = localToWorld(obj, lx, ly);
          const sp = worldToScreen(wp.x, wp.y);
          ctx.lineTo(sp.sx, sp.sy);
        }
        ctx.closePath();
        ctx.fillStyle = overlays.showThermalMap ? fillStyle : 'rgba(14, 165, 233, 0.28)';
        ctx.fill();
        ctx.strokeStyle = isSelected ? '#06b6d4' : '#38bdf8';
        ctx.lineWidth = isSelected ? 2 : 1.4;
        ctx.stroke();
      } else if (obj.kind === 'slit') {
        // Draw slit barrier segments with transparent openings
        const count = Math.max(1, obj.slitCount ?? 2);
        const slitW = obj.slitWidth ?? 0.1;
        const slitSep = obj.slitSeparation ?? 0.4;
        const halfH = obj.height * 0.5;
        const startY = -((count - 1) * slitSep) * 0.5;

        const intervals: Array<[number, number]> = [];
        let cursor = -halfH;
        for (let s = 0; s < count; s++) {
          const cy = startY + s * slitSep;
          const gapStart = Math.max(-halfH, cy - slitW * 0.5);
          const gapEnd = Math.min(halfH, cy + slitW * 0.5);
          if (gapStart > cursor) intervals.push([cursor, gapStart]);
          cursor = Math.max(cursor, gapEnd);
        }
        if (cursor < halfH) intervals.push([cursor, halfH]);

        const hw = obj.width * 0.5;
        for (const [y1, y2] of intervals) {
          const pts = [
            localToWorld(obj, -hw, y1),
            localToWorld(obj, hw, y1),
            localToWorld(obj, hw, y2),
            localToWorld(obj, -hw, y2),
          ].map((p) => worldToScreen(p.x, p.y));
          ctx.beginPath();
          pts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.sx, pt.sy) : ctx.lineTo(pt.sx, pt.sy)));
          ctx.closePath();
          ctx.fillStyle = '#334155';
          ctx.fill();
          ctx.strokeStyle = isSelected ? '#06b6d4' : '#94a3b8';
          ctx.lineWidth = isSelected ? 2 : 1;
          ctx.stroke();
        }
      } else {
        const poly = getObjectWorldPolygon(obj);
        if (poly.length >= 3) {
          ctx.beginPath();
          poly.forEach((p, idx) => {
            const { sx, sy } = worldToScreen(p.x, p.y);
            if (idx === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          });
          ctx.closePath();

          if (obj.kind === 'detector') {
            ctx.fillStyle = '#0f172a';
            ctx.fill();
            ctx.strokeStyle = isSelected ? '#06b6d4' : '#f59e0b';
            ctx.lineWidth = 2;
            ctx.stroke();
          } else if (obj.kind === 'heater') {
            ctx.fillStyle = 'rgba(249, 115, 22, 0.42)';
            ctx.fill();
            ctx.strokeStyle = isSelected ? '#06b6d4' : '#fb923c';
            ctx.lineWidth = 1.6;
            ctx.stroke();
          } else if (obj.kind === 'mirror') {
            ctx.fillStyle = '#e2e8f0';
            ctx.fill();
            ctx.strokeStyle = isSelected ? '#06b6d4' : '#38bdf8';
            ctx.lineWidth = 2;
            ctx.stroke();
          } else {
            ctx.globalAlpha = alpha;
            ctx.fillStyle = fillStyle;
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.strokeStyle = isSelected
              ? '#06b6d4'
              : obj.isMolten
                ? '#f97316'
                : mat?.isTransparent
                  ? 'rgba(186, 230, 253, 0.72)'
                  : 'rgba(148, 163, 184, 0.8)';
            ctx.lineWidth = isSelected ? 2 : 1.2;
            ctx.stroke();
          }
        }
      }

      // Draw focal point markers for lenses
      if (obj.kind === 'lens' && overlays.showFocalPoints) {
        const wl = lights[0]?.wavelengthNm ?? 532;
        const { focalLengthM } = computeLensMetrics(obj, mat, wl);
        if (Number.isFinite(focalLengthM) && Math.abs(focalLengthM) < 50) {
          const f1 = localToWorld(obj, -focalLengthM, 0);
          const f2 = localToWorld(obj, focalLengthM, 0);
          const s1 = worldToScreen(f1.x, f1.y);
          const s2 = worldToScreen(f2.x, f2.y);
          // Optical axis dashed line
          const ax1 = localToWorld(obj, -Math.abs(focalLengthM) * 1.4, 0);
          const ax2 = localToWorld(obj, Math.abs(focalLengthM) * 1.4, 0);
          const sa1 = worldToScreen(ax1.x, ax1.y);
          const sa2 = worldToScreen(ax2.x, ax2.y);
          ctx.save();
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.3)';
          ctx.beginPath();
          ctx.moveTo(sa1.sx, sa1.sy);
          ctx.lineTo(sa2.sx, sa2.sy);
          ctx.stroke();
          ctx.restore();

          for (const [pt, label] of [
            [s1, 'F₁'],
            [s2, 'F₂'],
          ] as const) {
            ctx.fillStyle = '#f59e0b';
            ctx.beginPath();
            ctx.arc(pt.sx, pt.sy, 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.font = '10px "JetBrains Mono", monospace';
            ctx.fillText(label, pt.sx + 6, pt.sy - 6);
          }
        }
      }

      // Object Label
      if (overlays.showLabels && !obj.fracturedFromId) {
        const sp = worldToScreen(obj.x, obj.y + (obj.kind === 'circle' ? obj.radius : obj.height * 0.5));
        ctx.fillStyle = 'rgba(203, 213, 225, 0.85)';
        ctx.font = '11px "IBM Plex Sans", sans-serif';
        ctx.fillText(obj.name, sp.sx - 28, sp.sy - 8);
      }

      // Velocity & Gravity vectors
      if (overlays.showVelocityVectors && (Math.abs(obj.vx) > 1e-4 || Math.abs(obj.vy) > 1e-4)) {
        const sp = worldToScreen(obj.x, obj.y);
        drawArrow(ctx, sp.sx, sp.sy, sp.sx + obj.vx * 8, sp.sy - obj.vy * 8, '#22d3ee');
      }
      if (overlays.showGravityVectors) {
        const gVec = getGravitationalFieldAt(obj.x, obj.y, gravityBodies, environment.labGravityY);
        const gMag = Math.hypot(gVec.x, gVec.y);
        if (gMag > 1e-6) {
          const sp = worldToScreen(obj.x, obj.y);
          drawArrow(ctx, sp.sx, sp.sy, sp.sx + (gVec.x / gMag) * 32, sp.sy - (gVec.y / gMag) * 32, '#f59e0b');
        }
      }

      // Selection Handles (Rotation + Resize)
      if (isSelected && selection.length === 1) {
        const sp = worldToScreen(obj.x, obj.y);
        const rotHandleWorld = localToWorld(
          obj,
          0,
          (obj.kind === 'circle' ? obj.radius : obj.height * 0.5) + 28 * metersPerPixel
        );
        const rh = worldToScreen(rotHandleWorld.x, rotHandleWorld.y);
        ctx.strokeStyle = '#06b6d4';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sp.sx, sp.sy);
        ctx.lineTo(rh.sx, rh.sy);
        ctx.stroke();
        ctx.fillStyle = '#06b6d4';
        ctx.beginPath();
        ctx.arc(rh.sx, rh.sy, 5, 0, Math.PI * 2);
        ctx.fill();

        const resHandleWorld = localToWorld(
          obj,
          obj.kind === 'circle' ? obj.radius : obj.width * 0.5,
          0
        );
        const resh = worldToScreen(resHandleWorld.x, resHandleWorld.y);
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(resh.sx - 4, resh.sy - 4, 8, 8);
      }

      ctx.restore();
    }

    // 7. Render Traced Optical & Relativistic Rays
    if (overlays.showRays && environment.opticalMode !== 'photon') {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const seg of rays) {
        const rgb = wavelengthToRGB(seg.wavelengthNm);
        const alpha = Math.max(0.14, Math.min(0.95, 0.28 + Math.log10(1 + seg.powerW) * 0.35));
        ctx.strokeStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = seg.isRelativistic ? 1.8 : seg.bounce === 0 ? 2.2 : 1.5;

        if (seg.polyline && seg.polyline.length > 1) {
          ctx.beginPath();
          seg.polyline.forEach((pt, idx) => {
            const { sx, sy } = worldToScreen(pt.x, pt.y);
            if (idx === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          });
          ctx.stroke();
        } else {
          const p1 = worldToScreen(seg.x1, seg.y1);
          const p2 = worldToScreen(seg.x2, seg.y2);
          ctx.beginPath();
          ctx.moveTo(p1.sx, p1.sy);
          ctx.lineTo(p2.sx, p2.sy);
          ctx.stroke();
        }

        // Surface normals & angle markers
        if (overlays.showRayNormals && seg.hitNormal && seg.hitPoint) {
          const hp = worldToScreen(seg.hitPoint.x, seg.hitPoint.y);
          ctx.save();
          ctx.globalCompositeOperation = 'source-over';
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = 'rgba(248, 250, 252, 0.55)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(hp.sx - seg.hitNormal.x * 22, hp.sy + seg.hitNormal.y * 22);
          ctx.lineTo(hp.sx + seg.hitNormal.x * 22, hp.sy - seg.hitNormal.y * 22);
          ctx.stroke();
          if (seg.isTIR) {
            ctx.fillStyle = '#f59e0b';
            ctx.font = '10px "JetBrains Mono", monospace';
            ctx.fillText('TIR', hp.sx + 6, hp.sy - 6);
          }
          ctx.restore();
        }
      }
      ctx.restore();
    }

    // 8. Render Discrete Photons (Photon-by-Photon Mode)
    if (environment.opticalMode === 'photon') {
      for (const ph of photons) {
        const rgb = wavelengthToRGB(ph.wavelengthNm);
        if (ph.trail.length > 1) {
          ctx.strokeStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.45)`;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ph.trail.forEach((pt, idx) => {
            const { sx, sy } = worldToScreen(pt.x, pt.y);
            if (idx === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          });
          ctx.stroke();
        }
        const sp = worldToScreen(ph.x, ph.y);
        ctx.fillStyle = rgb.css;
        ctx.beginPath();
        ctx.arc(sp.sx, sp.sy, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 9. Render Light Sources & Interactive Handles (Direction + Cone Spread)
    for (const src of lights) {
      const { sx, sy } = worldToScreen(src.x, src.y);
      const isSelected = selection.some((s) => s.kind === 'light' && s.id === src.id);
      const rgb = src.polychromatic ? { r: 248, g: 250, b: 252, css: '#f8fafc' } : wavelengthToRGB(src.wavelengthNm);

      // Spotlight / Flashlight cone preview handle
      if (src.type === 'spotlight' || src.type === 'flashlight') {
        const halfRad = ((src.spreadAngleDeg || 30) * Math.PI) / 360;
        const handleDist = 52;
        for (const sign of [-1, 1]) {
          const ang = src.angle + sign * halfRad;
          const hx = sx + Math.cos(ang) * handleDist;
          const hy = sy - Math.sin(ang) * handleDist;
          ctx.strokeStyle = isSelected ? 'rgba(6, 182, 212, 0.75)' : 'rgba(148, 163, 184, 0.3)';
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(hx, hy);
          ctx.stroke();
          ctx.setLineDash([]);
          if (isSelected) {
            ctx.fillStyle = '#f59e0b';
            ctx.beginPath();
            ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // Emitter housing
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(-src.angle);
      if (src.type === 'point' || src.type === 'bulb') {
        ctx.fillStyle = src.enabled ? rgb.css : '#475569';
        ctx.beginPath();
        ctx.arc(0, 0, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = isSelected ? '#06b6d4' : '#e2e8f0';
        ctx.lineWidth = isSelected ? 2 : 1;
        ctx.stroke();
      } else {
        ctx.fillStyle = '#1e293b';
        ctx.strokeStyle = isSelected ? '#06b6d4' : src.enabled ? rgb.css : '#64748b';
        ctx.lineWidth = isSelected ? 2.2 : 1.5;
        ctx.fillRect(-14, -8, 28, 16);
        ctx.strokeRect(-14, -8, 28, 16);
        // Aperture face
        ctx.fillStyle = src.enabled ? rgb.css : '#475569';
        ctx.fillRect(11, -5, 4, 10);
      }
      ctx.restore();

      // Rotation handle for selected directional light
      if (isSelected && selection.length === 1) {
        const rx = sx + Math.cos(src.angle) * 40;
        const ry = sy - Math.sin(src.angle) * 40;
        ctx.strokeStyle = '#06b6d4';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(rx, ry);
        ctx.stroke();
        ctx.fillStyle = '#06b6d4';
        ctx.beginPath();
        ctx.arc(rx, ry, 5, 0, Math.PI * 2);
        ctx.fill();
      }

      if (overlays.showLabels) {
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '11px "JetBrains Mono", monospace';
        ctx.fillText(`${src.name}`, sx + 14, sy - 10);
      }
    }

    // 10. Marquee Selection Box
    if (dragMode.type === 'marquee') {
      const rx = Math.min(dragMode.startX, dragMode.curX);
      const ry = Math.min(dragMode.startY, dragMode.curY);
      const rw = Math.abs(dragMode.curX - dragMode.startX);
      const rh = Math.abs(dragMode.curY - dragMode.startY);
      ctx.fillStyle = 'rgba(6, 182, 212, 0.1)';
      ctx.strokeStyle = '#06b6d4';
      ctx.lineWidth = 1;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
    }

    // 11. Measurement Ruler Line
    if (measureLine) {
      const p1 = worldToScreen(measureLine.x1, measureLine.y1);
      const p2 = worldToScreen(measureLine.x2, measureLine.y2);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(p1.sx, p1.sy);
      ctx.lineTo(p2.sx, p2.sy);
      ctx.stroke();
      ctx.setLineDash([]);
      const dist = Math.hypot(measureLine.x2 - measureLine.x1, measureLine.y2 - measureLine.y1);
      const midX = 0.5 * (p1.sx + p2.sx);
      const midY = 0.5 * (p1.sy + p2.sy);
      ctx.fillStyle = '#0b0f17';
      ctx.fillRect(midX - 42, midY - 18, 84, 18);
      ctx.fillStyle = '#f59e0b';
      ctx.font = '11px "JetBrains Mono", monospace';
      ctx.fillText(formatDistanceSI(dist, 3), midX - 36, midY - 5);
    }

    // 12. Calibrated Scale Bar (Bottom Right)
    const barPx = gridStep * camera.pixelsPerMeter;
    const bx = size.width - 24 - barPx;
    const by = size.height - 22;
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(bx, by - 4);
    ctx.lineTo(bx, by);
    ctx.lineTo(bx + barPx, by);
    ctx.lineTo(bx + barPx, by - 4);
    ctx.stroke();
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.fillText(formatDistanceSI(gridStep, 1), bx, by - 7);
  }, [
    size,
    camera,
    objects,
    lights,
    gravityBodies,
    materialsMap,
    rays,
    photons,
    waveField,
    environment,
    overlays,
    selection,
    dragMode,
    measureLine,
    worldToScreen,
  ]);

  // Mouse Interactions
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const { wx, wy } = screenToWorld(sx, sy);

    if (e.button === 1 || activeTool === 'pan' || e.altKey) {
      setDragMode({ type: 'pan', startScreenX: sx, startScreenY: sy, startCamX: camera.x, startCamY: camera.y });
      return;
    }

    if (activeTool === 'measure') {
      setMeasureLine({ x1: wx, y1: wy, x2: wx, y2: wy });
      setDragMode({ type: 'measure', startX: wx, startY: wy, curX: wx, curY: wy });
      return;
    }

    // 1. Check handles on single selected item
    if (selection.length === 1) {
      const sel = selection[0];
      if (sel.kind === 'light') {
        const src = lights.find((l) => l.id === sel.id);
        if (src) {
          const sp = worldToScreen(src.x, src.y);
          const rx = sp.sx + Math.cos(src.angle) * 40;
          const ry = sp.sy - Math.sin(src.angle) * 40;
          if (Math.hypot(sx - rx, sy - ry) < 12) {
            setDragMode({ type: 'rotate_item', item: sel, centerX: src.x, centerY: src.y });
            return;
          }
          if (src.type === 'spotlight' || src.type === 'flashlight') {
            const halfRad = ((src.spreadAngleDeg || 30) * Math.PI) / 360;
            for (const sign of [-1, 1]) {
              const ang = src.angle + sign * halfRad;
              const hx = sp.sx + Math.cos(ang) * 52;
              const hy = sp.sy - Math.sin(ang) * 52;
              if (Math.hypot(sx - hx, sy - hy) < 12) {
                setDragMode({ type: 'cone_handle', lightId: src.id, centerX: src.x, centerY: src.y, baseAngle: src.angle });
                return;
              }
            }
          }
        }
      } else if (sel.kind === 'object') {
        const obj = objects.find((o) => o.id === sel.id);
        if (obj) {
          const metersPerPixel = 1 / camera.pixelsPerMeter;
          const rotHandleWorld = localToWorld(
            obj,
            0,
            (obj.kind === 'circle' ? obj.radius : obj.height * 0.5) + 28 * metersPerPixel
          );
          const rh = worldToScreen(rotHandleWorld.x, rotHandleWorld.y);
          if (Math.hypot(sx - rh.sx, sy - rh.sy) < 12) {
            setDragMode({ type: 'rotate_item', item: sel, centerX: obj.x, centerY: obj.y });
            return;
          }
          const resHandleWorld = localToWorld(
            obj,
            obj.kind === 'circle' ? obj.radius : obj.width * 0.5,
            0
          );
          const resh = worldToScreen(resHandleWorld.x, resHandleWorld.y);
          if (Math.hypot(sx - resh.sx, sy - resh.sy) < 12) {
            setDragMode({ type: 'resize_object', objId: obj.id, centerX: obj.x, centerY: obj.y });
            return;
          }
        }
      }
    }

    // 2. Hit-test Light Sources
    for (let i = lights.length - 1; i >= 0; i--) {
      const l = lights[i];
      const sp = worldToScreen(l.x, l.y);
      if (Math.hypot(sx - sp.sx, sy - sp.sy) < 16) {
        const nextSel: SelectionItem = { kind: 'light', id: l.id };
        if (e.shiftKey) {
          setSelection((prev) => (prev.some((s) => s.id === l.id) ? prev : [...prev, nextSel]));
        } else if (!selection.some((s) => s.id === l.id)) {
          setSelection([nextSel]);
        }
        setDragMode({ type: 'move_selection', lastWorldX: wx, lastWorldY: wy });
        return;
      }
    }

    // 3. Hit-test Gravitational Bodies
    for (let i = gravityBodies.length - 1; i >= 0; i--) {
      const gb = gravityBodies[i];
      const sp = worldToScreen(gb.x, gb.y);
      const { rs } = getBlackHoleMetrics(gb);
      const rPx = Math.max(14, Math.max(gb.radius, rs) * camera.pixelsPerMeter);
      if (Math.hypot(sx - sp.sx, sy - sp.sy) <= rPx) {
        const nextSel: SelectionItem = { kind: 'gravity', id: gb.id };
        if (e.shiftKey) {
          setSelection((prev) => (prev.some((s) => s.id === gb.id) ? prev : [...prev, nextSel]));
        } else if (!selection.some((s) => s.id === gb.id)) {
          setSelection([nextSel]);
        }
        setDragMode({ type: 'move_selection', lastWorldX: wx, lastWorldY: wy });
        return;
      }
    }

    // 4. Hit-test Objects
    for (let i = objects.length - 1; i >= 0; i--) {
      const obj = objects[i];
      if (pointInObject(wx, wy, obj)) {
        // If clicking a fluid tank without dragging, inject a surface ripple wave!
        if (obj.kind === 'fluid' && obj.waveVelocities && obj.waveHeights) {
          const rel = (wx - (obj.x - obj.width * 0.5)) / Math.max(1e-6, obj.width);
          const idx = Math.max(1, Math.min(obj.waveHeights.length - 2, Math.floor(rel * obj.waveHeights.length)));
          onUpdateObjects((prev) =>
            prev.map((o) => {
              if (o.id !== obj.id || !o.waveVelocities) return o;
              const nv = o.waveVelocities.slice();
              nv[idx] -= 1.2;
              if (idx > 1) nv[idx - 1] -= 0.7;
              if (idx < nv.length - 2) nv[idx + 1] -= 0.7;
              return { ...o, waveVelocities: nv };
            })
          );
        }

        const nextSel: SelectionItem = { kind: 'object', id: obj.id };
        if (e.shiftKey) {
          setSelection((prev) => (prev.some((s) => s.id === obj.id) ? prev : [...prev, nextSel]));
        } else if (!selection.some((s) => s.id === obj.id)) {
          setSelection([nextSel]);
        }
        setDragMode({ type: 'move_selection', lastWorldX: wx, lastWorldY: wy });
        return;
      }
    }

    // Empty space -> marquee select
    if (!e.shiftKey) setSelection([]);
    setDragMode({ type: 'marquee', startX: sx, startY: sy, curX: sx, curY: sy });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const { wx, wy } = screenToWorld(sx, sy);
    setCursorWorld({ x: wx, y: wy });

    if (dragMode.type === 'pan') {
      const dx = (sx - dragMode.startScreenX) / camera.pixelsPerMeter;
      const dy = (sy - dragMode.startScreenY) / camera.pixelsPerMeter;
      setCamera((c) => ({ ...c, x: dragMode.startCamX - dx, y: dragMode.startCamY + dy }));
      return;
    }

    if (dragMode.type === 'move_selection') {
      const dx = wx - dragMode.lastWorldX;
      const dy = wy - dragMode.lastWorldY;
      setDragMode({ type: 'move_selection', lastWorldX: wx, lastWorldY: wy });

      const objIds = new Set(selection.filter((s) => s.kind === 'object').map((s) => s.id));
      const lightIds = new Set(selection.filter((s) => s.kind === 'light').map((s) => s.id));
      const gravIds = new Set(selection.filter((s) => s.kind === 'gravity').map((s) => s.id));

      if (objIds.size > 0) {
        onUpdateObjects((prev) => prev.map((o) => (objIds.has(o.id) ? { ...o, x: o.x + dx, y: o.y + dy } : o)));
      }
      if (lightIds.size > 0) {
        onUpdateLights((prev) => prev.map((l) => (lightIds.has(l.id) ? { ...l, x: l.x + dx, y: l.y + dy } : l)));
      }
      if (gravIds.size > 0) {
        onUpdateGravity((prev) => prev.map((g) => (gravIds.has(g.id) ? { ...g, x: g.x + dx, y: g.y + dy } : g)));
      }
      return;
    }

    if (dragMode.type === 'rotate_item') {
      const ang = Math.atan2(wy - dragMode.centerY, wx - dragMode.centerX);
      if (dragMode.item.kind === 'light') {
        onUpdateLights((prev) => prev.map((l) => (l.id === dragMode.item.id ? { ...l, angle: ang } : l)));
      } else if (dragMode.item.kind === 'object') {
        onUpdateObjects((prev) => prev.map((o) => (o.id === dragMode.item.id ? { ...o, angle: ang - Math.PI * 0.5 } : o)));
      }
      return;
    }

    if (dragMode.type === 'cone_handle') {
      const ang = Math.atan2(wy - dragMode.centerY, wx - dragMode.centerX);
      let diff = Math.abs(ang - dragMode.baseAngle);
      if (diff > Math.PI) diff = 2 * Math.PI - diff;
      const spreadDeg = Math.max(2, Math.min(160, (diff * 360) / Math.PI));
      onUpdateLights((prev) => prev.map((l) => (l.id === dragMode.lightId ? { ...l, spreadAngleDeg: spreadDeg } : l)));
      return;
    }

    if (dragMode.type === 'resize_object') {
      const dist = Math.max(0.05, Math.hypot(wx - dragMode.centerX, wy - dragMode.centerY));
      onUpdateObjects((prev) =>
        prev.map((o) => {
          if (o.id !== dragMode.objId) return o;
          if (o.kind === 'circle') {
            return { ...o, radius: dist, baseRadius: dist };
          }
          const newW = Math.max(0.05, dist * 2);
          return { ...o, width: newW, baseWidth: newW };
        })
      );
      return;
    }

    if (dragMode.type === 'marquee') {
      setDragMode({ ...dragMode, curX: sx, curY: sy });
      return;
    }

    if (dragMode.type === 'measure') {
      setMeasureLine({ x1: dragMode.startX, y1: dragMode.startY, x2: wx, y2: wy });
    }
  };

  const handleMouseUp = () => {
    if (dragMode.type === 'marquee') {
      const w1 = screenToWorld(Math.min(dragMode.startX, dragMode.curX), Math.max(dragMode.startY, dragMode.curY));
      const w2 = screenToWorld(Math.max(dragMode.startX, dragMode.curX), Math.min(dragMode.startY, dragMode.curY));
      if (Math.abs(dragMode.curX - dragMode.startX) > 6 && Math.abs(dragMode.curY - dragMode.startY) > 6) {
        const picked: SelectionItem[] = [];
        for (const o of objects) {
          if (o.x >= w1.wx && o.x <= w2.wx && o.y >= w1.wy && o.y <= w2.wy) {
            picked.push({ kind: 'object', id: o.id });
          }
        }
        for (const l of lights) {
          if (l.x >= w1.wx && l.x <= w2.wx && l.y >= w1.wy && l.y <= w2.wy) {
            picked.push({ kind: 'light', id: l.id });
          }
        }
        for (const g of gravityBodies) {
          if (g.x >= w1.wx && g.x <= w2.wx && g.y >= w1.wy && g.y <= w2.wy) {
            picked.push({ kind: 'gravity', id: g.id });
          }
        }
        setSelection(picked);
      }
    }
    setDragMode({ type: 'none' });
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = canvasRef.current!.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const before = screenToWorld(sx, sy);

    const zoomFactor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const nextPPM = Math.max(1e-12, Math.min(1e12, camera.pixelsPerMeter * zoomFactor));

    const nextCamX = before.wx - (sx - size.width * 0.5) / nextPPM;
    const nextCamY = before.wy + (sy - size.height * 0.5) / nextPPM;
    setCamera({ x: nextCamX, y: nextCamY, pixelsPerMeter: nextPPM });
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const payload = e.dataTransfer.getData('text/plain');
    if (!payload || !onDropPaletteItem) return;
    const rect = canvasRef.current!.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const { wx, wy } = screenToWorld(sx, sy);
    onDropPaletteItem(payload, wx, wy);
  };

  // Compute cursor field diagnostics
  const cursorGrav = cursorWorld ? getGravitationalFieldAt(cursorWorld.x, cursorWorld.y, gravityBodies, environment.labGravityY) : null;
  const cursorGravMag = cursorGrav ? Math.hypot(cursorGrav.x, cursorGrav.y) : 0;
  const viewSpanM = size.width / camera.pixelsPerMeter;

  // Scale regime validity indicator
  let scaleRegime = 'Laboratory Macro Scale';
  if (viewSpanM < 1e-6) scaleRegime = 'Nanometer / Wave Interference Regime';
  else if (viewSpanM < 1e-2) scaleRegime = 'Micro-Optical Regime';
  else if (viewSpanM > 1e5) scaleRegime = 'Astrophysical / Relativistic Regime (Rigid mechanics simplified)';

  return (
    <div
      ref={containerRef}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
      className="relative w-full h-full overflow-hidden bg-[#07090E] select-none"
    >
      <canvas
        ref={canvasRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onWheel={handleWheel}
        className={`w-full h-full block ${activeTool === 'pan' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'}`}
      />

      {/* Thermal Map Legend when Thermal Heatmap overlay is enabled */}
      {overlays.showThermalMap && (
        <div className="absolute top-3 right-3 bg-[#0B0E17]/90 border border-slate-800 rounded px-3 py-2 text-xs font-mono">
          <div className="text-slate-400 mb-1">Temperature Map (K)</div>
          <div className="w-36 h-2 rounded-sm bg-gradient-to-r from-[#12236e] via-[#cb3c50] to-[#fafaa4]" />
          <div className="flex justify-between text-[11px] text-slate-300 mt-1">
            <span>250 K</span>
            <span>900 K</span>
            <span>1800+ K</span>
          </div>
        </div>
      )}

      {/* Live Cursor Coordinates & Scale Regime Readout */}
      <div className="absolute bottom-2.5 left-3 pointer-events-none flex flex-wrap items-center gap-3 bg-[#0B0E17]/85 border border-slate-800/90 rounded px-2.5 py-1.5 text-[11px] font-mono text-slate-300">
        {cursorWorld ? (
          <>
            <span>X: {formatDistanceSI(cursorWorld.x, 3)}</span>
            <span className="text-slate-600">·</span>
            <span>Y: {formatDistanceSI(cursorWorld.y, 3)}</span>
            <span className="text-slate-600">·</span>
            <span>|g|: {formatScientific(cursorGravMag, 'm/s²', 3)}</span>
          </>
        ) : (
          <span>Move cursor over stage</span>
        )}
        <span className="text-slate-600">·</span>
        <span className="text-cyan-400">{scaleRegime}</span>
      </div>
    </div>
  );
};

function drawArrow(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color: string) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 3) return;
  const maxLen = Math.min(len, 65);
  const ux = dx / len;
  const uy = dy / len;
  const ex = x1 + ux * maxLen;
  const ey = y1 + uy * maxLen;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  const angle = Math.atan2(uy, ux);
  ctx.beginPath();
  ctx.moveTo(ex, ey);
  ctx.lineTo(ex - 6 * Math.cos(angle - 0.45), ey - 6 * Math.sin(angle - 0.45));
  ctx.lineTo(ex - 6 * Math.cos(angle + 0.45), ey - 6 * Math.sin(angle + 0.45));
  ctx.closePath();
  ctx.fill();
}
