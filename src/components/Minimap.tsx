import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Minimize2 } from 'lucide-react';
import { RadarState } from '../sim/SimulatorCore';
import { getSurfaceTypeAt } from '../sim/terrain';

interface MinimapProps {
  getRadarState: () => RadarState;
  visible: boolean;
}

const OFF_SIZE = 320;
const WORLD_SPAN = 900;

export const Minimap: React.FC<MinimapProps> = ({ getRadarState, visible }) => {
  const [collapsed, setCollapsed] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Pre-render open-world roads, skidpad, fuel station & trails once onto an offscreen canvas
  const worldMapCanvas = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = OFF_SIZE;
    c.height = OFF_SIZE;
    const ctx = c.getContext('2d');
    if (!ctx) return c;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, OFF_SIZE, OFF_SIZE);

    const step = 2;
    for (let py = 0; py < OFF_SIZE; py += step) {
      const wz = ((OFF_SIZE * 0.5 - py) / OFF_SIZE) * WORLD_SPAN;
      for (let px = 0; px < OFF_SIZE; px += step) {
        const wx = ((OFF_SIZE * 0.5 - px) / OFF_SIZE) * WORLD_SPAN;
        const surf = getSurfaceTypeAt(wx, wz);
        if (surf === 'asphalt') {
          ctx.fillStyle = '#475569';
          ctx.fillRect(px, py, step, step);
        } else if (surf === 'wet_asphalt') {
          ctx.fillStyle = '#0284c7';
          ctx.fillRect(px, py, step, step);
        } else if (surf === 'gravel') {
          ctx.fillStyle = '#78716c';
          ctx.fillRect(px, py, step, step);
        } else if (surf === 'dirt') {
          ctx.fillStyle = '#854d0e';
          ctx.fillRect(px, py, step, step);
        } else if (Math.abs(wx) < 150 && Math.abs(wz) < 150) {
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(px, py, step, step);
        }
      }
    }

    // Subtle fuel station waypoint marker at (-82, 36)
    const fx = OFF_SIZE * 0.5 - (-82 / WORLD_SPAN) * OFF_SIZE;
    const fy = OFF_SIZE * 0.5 - (36 / WORLD_SPAN) * OFF_SIZE;
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(fx, fy, 3.2, 0, Math.PI * 2);
    ctx.fill();

    return c;
  }, []);

  useEffect(() => {
    if (!visible || collapsed) return;
    let raf = 0;

    const renderRadar = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          const half = w * 0.5;
          const state = getRadarState();

          ctx.clearRect(0, 0, w, h);
          ctx.save();
          ctx.beginPath();
          ctx.arc(half, half, half - 2, 0, Math.PI * 2);
          ctx.clip();

          ctx.fillStyle = '#090d16';
          ctx.fillRect(0, 0, w, h);

          // Rotate and pan pre-rendered map for heading-up GPS view
          const zoom = 1.65;
          const offScale = (OFF_SIZE / WORLD_SPAN) * zoom;
          const carOffX = OFF_SIZE * 0.5 - (state.carX / WORLD_SPAN) * OFF_SIZE;
          const carOffY = OFF_SIZE * 0.5 - (state.carZ / WORLD_SPAN) * OFF_SIZE;

          ctx.save();
          ctx.translate(half, half);
          ctx.rotate(state.carYawRad);
          ctx.scale(zoom, zoom);
          ctx.drawImage(worldMapCanvas, -carOffX, -carOffY);

          // Draw nearby traffic blips in rotated world space
          ctx.fillStyle = '#38bdf8';
          for (const tr of state.traffic) {
            const tx = OFF_SIZE * 0.5 - (tr.x / WORLD_SPAN) * OFF_SIZE - carOffX;
            const ty = OFF_SIZE * 0.5 - (tr.z / WORLD_SPAN) * OFF_SIZE - carOffY;
            ctx.beginPath();
            ctx.arc(tx, ty, 2.2 / zoom, 0, Math.PI * 2);
            ctx.fill();
          }

          // Draw parked player car when exploring on foot
          if (state.parkedCar) {
            const px = OFF_SIZE * 0.5 - (state.parkedCar.x / WORLD_SPAN) * OFF_SIZE - carOffX;
            const py = OFF_SIZE * 0.5 - (state.parkedCar.z / WORLD_SPAN) * OFF_SIZE - carOffY;
            ctx.fillStyle = '#f59e0b';
            ctx.strokeStyle = '#fef3c7';
            ctx.lineWidth = 1.2 / zoom;
            ctx.beginPath();
            ctx.arc(px, py, 3.2 / zoom, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
          void offScale;

          // Subtle radar range ring
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(half, half, half * 0.55, 0, Math.PI * 2);
          ctx.stroke();

          // Player directional chevron at center
          ctx.fillStyle = '#f8fafc';
          ctx.strokeStyle = '#0ea5e9';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(half, half - 7);
          ctx.lineTo(half + 5, half + 5);
          ctx.lineTo(half, half + 2);
          ctx.lineTo(half - 5, half + 5);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.restore();
        }
      }
      raf = requestAnimationFrame(renderRadar);
    };

    raf = requestAnimationFrame(renderRadar);
    return () => cancelAnimationFrame(raf);
  }, [visible, collapsed, getRadarState, worldMapCanvas]);

  if (!visible) return null;

  if (collapsed) {
    return (
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="pointer-events-auto fixed left-[max(0.625rem,env(safe-area-inset-left))] sm:left-[max(1rem,env(safe-area-inset-left))] top-[130px] sm:top-[62px] [@media(max-height:500px)]:top-[54px] z-20"
      >
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-label="Show GPS Radar"
          className="min-h-[38px] [@media(max-height:500px)]:min-h-[32px] px-2.5 rounded-xl bg-slate-950/88 border border-white/15 text-slate-100 text-xs font-medium flex items-center gap-1.5 active:bg-slate-800"
        >
          <Compass className="w-4 h-4 text-sky-400" />
          <span>Map</span>
        </button>
      </div>
    );
  }

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="pointer-events-auto fixed left-[max(0.625rem,env(safe-area-inset-left))] sm:left-[max(1rem,env(safe-area-inset-left))] top-[130px] sm:top-[62px] [@media(max-height:500px)]:top-[54px] [@media(max-height:500px)]:scale-[0.76] origin-top-left z-20 flex flex-col items-start gap-1"
    >
      <div className="relative rounded-full p-1 bg-slate-950/90 border border-white/15 shadow-lg">
        <canvas
          ref={canvasRef}
          width={104}
          height={104}
          className="w-[88px] h-[88px] sm:w-[104px] sm:h-[104px] rounded-full block"
        />
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          aria-label="Hide GPS Radar"
          title="Collapse Map"
          className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-slate-900 border border-white/20 text-slate-300 flex items-center justify-center active:bg-slate-800"
        >
          <Minimize2 className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};
