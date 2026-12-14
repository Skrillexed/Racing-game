import React from 'react';
import {
  AudioLines,
  Camera,
  CarFront,
  ChevronLeft,
  ChevronRight,
  DoorOpen,
  Eye,
  EyeOff,
  Fuel,
  Lightbulb,
  Pause,
  Power,
  RotateCcw,
  Thermometer,
  Volume2,
} from 'lucide-react';
import { CameraMode, SurfaceType, VehicleTelemetry } from '../types/simulator';

interface DashboardHUDProps {
  telemetry: VehicleTelemetry;
  cameraMode: CameraMode;
  zenMode?: boolean;
  hasCustomVehicle?: boolean;
  hasCustomSound?: boolean;
  onIgnition: () => void;
  onCycleCamera: () => void;
  onResetCar: () => void;
  onToggleExitEnter: () => void;
  onToggleZenMode: () => void;
  onOpenSettings: () => void;
  onOpenImporter: () => void;
  onOpenSoundImporter: () => void;
  onCycleHeadlights: () => void;
  onToggleLeftSignal: () => void;
  onToggleRightSignal: () => void;
  onHornChange: (active: boolean) => void;
}

const SURFACE_LABELS: Record<SurfaceType, string> = {
  asphalt: 'Asphalt',
  wet_asphalt: 'Wet Asphalt',
  gravel: 'Gravel',
  dirt: 'Dirt Trail',
  grass: 'Grass',
};

const SHIFT_SEGMENTS = 10;

function formatClock(hours: number): string {
  const h = Math.floor(hours) % 24;
  const m = Math.floor((hours % 1) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export const DashboardHUD: React.FC<DashboardHUDProps> = ({
  telemetry,
  cameraMode,
  zenMode = false,
  hasCustomVehicle = false,
  hasCustomSound = false,
  onIgnition,
  onCycleCamera,
  onResetCar,
  onToggleExitEnter,
  onToggleZenMode,
  onOpenSettings,
  onOpenImporter,
  onOpenSoundImporter,
  onCycleHeadlights,
  onToggleLeftSignal,
  onToggleRightSignal,
  onHornChange,
}) => {
  const rpmPct = Math.min(100, (telemetry.rpm / 7200) * 100);
  const redline = telemetry.rpm >= 6200;
  const activeSegments = Math.round((rpmPct / 100) * SHIFT_SEGMENTS);
  const gForceAbs = Math.abs(telemetry.lateralG);

  const canStartWithClutch =
    telemetry.gear === 'P' || telemetry.gear === 'N' || telemetry.clutch >= 0.62;
  const readyToRestartFromStall = telemetry.engineStalled && canStartWithClutch;

  if (zenMode) {
    return (
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="pointer-events-auto absolute top-2.5 right-2.5 z-20 flex items-center gap-1.5"
      >
        {!telemetry.playerOnFoot && !telemetry.engineRunning && (
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onIgnition();
            }}
            onClick={(e) => {
              if (e.detail === 0) onIgnition();
            }}
            className={`min-h-[38px] px-2.5 rounded-xl border font-display font-bold text-xs flex items-center gap-1 touch-none ${
              telemetry.engineCranking || readyToRestartFromStall
                ? 'bg-amber-500 text-slate-950 border-amber-300'
                : telemetry.engineStalled
                ? 'bg-rose-700 text-white border-rose-400'
                : 'bg-slate-950/85 text-slate-200 border-white/15'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            <span>
              {telemetry.engineCranking
                ? 'CRANK'
                : readyToRestartFromStall
                ? 'START'
                : telemetry.engineStalled
                ? 'STALLED'
                : 'START'}
            </span>
          </button>
        )}
        <div className="bg-slate-950/85 border border-white/15 rounded-xl px-2.5 min-h-[38px] flex items-center gap-2 text-xs font-telemetry text-white">
          <span className="font-display font-bold text-sm">{Math.round(telemetry.speedKmh)}</span>
          <span className="text-slate-400 text-[10px]">km/h</span>
          <span className="text-sky-400 font-display font-bold">{telemetry.gear}</span>
        </div>
        <button
          type="button"
          onClick={onCycleCamera}
          aria-label="Switch Camera"
          className="min-h-[38px] min-w-[38px] rounded-xl bg-slate-950/85 border border-white/15 text-sky-400 flex items-center justify-center active:bg-slate-800"
        >
          <Camera className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onToggleZenMode}
          aria-label="Show Full HUD"
          title="Show Full HUD"
          className="min-h-[38px] px-2.5 rounded-xl bg-slate-950/85 border border-white/15 text-slate-100 text-xs font-medium flex items-center gap-1 active:bg-slate-800"
        >
          <Eye className="w-4 h-4 text-emerald-400" />
          <span>HUD</span>
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Pause and Settings"
          className="min-h-[38px] min-w-[38px] rounded-xl bg-slate-950/85 border border-white/15 text-slate-100 flex items-center justify-center active:bg-slate-800"
        >
          <Pause className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-col items-center p-2 sm:p-2.5 [@media(max-height:500px)]:px-2.5 [@media(max-height:500px)]:py-1.5 pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pt-[max(0.45rem,env(safe-area-inset-top))] gap-1.5 [@media(max-height:500px)]:gap-1">
      {/* Top Bar: Left Actions | Center Digital Instrument Cluster | Right Menu */}
      <div className="w-full flex flex-wrap sm:flex-nowrap items-start justify-between gap-1.5 sm:gap-2 [@media(max-height:500px)]:flex-nowrap [@media(max-height:500px)]:gap-1">
        {/* Left Action Cluster */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto order-1 flex items-center gap-1.5 [@media(max-height:500px)]:gap-1"
        >
          {!telemetry.playerOnFoot ? (
            <>
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onIgnition();
                }}
                onClick={(e) => {
                  if (e.detail === 0) onIgnition();
                }}
                className={`min-h-[40px] [@media(max-height:500px)]:min-h-[34px] px-2.5 sm:px-3 [@media(max-height:500px)]:px-2 rounded-xl border font-display font-bold text-xs [@media(max-height:500px)]:text-[11px] flex items-center gap-1.5 [@media(max-height:500px)]:gap-1 transition-colors whitespace-nowrap shrink-0 touch-none ${
                  telemetry.engineRunning
                    ? 'bg-emerald-600 text-white border-emerald-400'
                    : telemetry.engineCranking || readyToRestartFromStall
                    ? 'bg-amber-500 text-slate-950 border-amber-300'
                    : telemetry.engineStalled
                    ? 'bg-rose-700 text-white border-rose-400'
                    : 'bg-slate-950/85 text-slate-200 border-white/15 active:bg-slate-800'
                }`}
              >
                <Power className="w-4 h-4" />
                <span>
                  {telemetry.engineRunning
                    ? 'ENGINE ON'
                    : telemetry.engineCranking
                    ? 'CRANK'
                    : readyToRestartFromStall
                    ? 'START'
                    : telemetry.engineStalled
                    ? 'STALLED'
                    : 'START'}
                </span>
              </button>

              <button
                type="button"
                onClick={onCycleCamera}
                className="min-h-[40px] [@media(max-height:500px)]:min-h-[34px] px-2.5 sm:px-3 [@media(max-height:500px)]:px-2 rounded-xl bg-slate-950/85 border border-white/15 text-slate-100 text-xs [@media(max-height:500px)]:text-[11px] font-medium flex items-center gap-1.5 [@media(max-height:500px)]:gap-1 active:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Camera className="w-4 h-4 [@media(max-height:500px)]:w-3.5 [@media(max-height:500px)]:h-3.5 text-sky-400" />
                <span className="capitalize [@media(max-height:500px)]:hidden md:inline">{cameraMode}</span>
              </button>
            </>
          ) : null}

          <button
            type="button"
            onClick={onToggleExitEnter}
            title={
              telemetry.playerOnFoot
                ? telemetry.nearCar
                  ? 'Get Back in Car (F)'
                  : 'Walk closer to car to get in'
                : 'Get Out of Car (F)'
            }
            className={`min-h-[40px] [@media(max-height:500px)]:min-h-[34px] px-2.5 sm:px-3 [@media(max-height:500px)]:px-2 rounded-xl border font-display font-bold text-xs [@media(max-height:500px)]:text-[11px] flex items-center gap-1.5 [@media(max-height:500px)]:gap-1 whitespace-nowrap shrink-0 ${
              telemetry.playerOnFoot
                ? telemetry.nearCar
                  ? 'bg-sky-500 text-slate-950 border-sky-300'
                  : 'bg-slate-950/85 text-slate-400 border-white/10'
                : telemetry.speedKmh <= 11.5
                ? 'bg-slate-950/85 text-amber-300 border-amber-400/40 active:bg-slate-800'
                : 'bg-slate-950/75 text-slate-500 border-white/10'
            }`}
          >
            <DoorOpen className="w-4 h-4 [@media(max-height:500px)]:w-3.5 [@media(max-height:500px)]:h-3.5" />
            <span>
              {telemetry.playerOnFoot
                ? telemetry.nearCar
                  ? 'GET IN'
                  : `${Math.round(telemetry.distanceToCarM)}m`
                : 'EXIT'}
            </span>
          </button>

          <button
            type="button"
            onClick={onResetCar}
            title="Reset Vehicle Position (X)"
            className="min-h-[40px] min-w-[40px] [@media(max-height:500px)]:min-h-[34px] [@media(max-height:500px)]:min-w-[34px] px-2 [@media(max-height:500px)]:px-1.5 rounded-xl bg-slate-950/85 border border-white/15 text-slate-200 text-xs font-medium flex items-center justify-center active:bg-slate-800"
          >
            <RotateCcw className="w-4 h-4 [@media(max-height:500px)]:w-3.5 [@media(max-height:500px)]:h-3.5" />
          </button>
        </div>

        {/* Center Digital Instrument Cluster */}
        <div className="order-3 sm:order-2 w-full sm:w-auto flex justify-center">
          <div className="bg-slate-950/90 border border-white/15 rounded-2xl px-3 py-1.5 [@media(max-height:500px)]:px-2.5 [@media(max-height:500px)]:py-1 [@media(max-height:500px)]:rounded-xl flex flex-col gap-1 [@media(max-height:500px)]:gap-0.5 min-w-[230px] sm:min-w-[270px] [@media(max-height:500px)]:min-w-[196px] md:min-w-[320px]">
            <div className="flex items-center justify-between gap-3 [@media(max-height:500px)]:gap-2">
              {/* Left Signal Indicator */}
              <span
                className={`text-xs font-bold ${
                  telemetry.leftSignal && telemetry.signalBlinkOn
                    ? 'text-amber-400'
                    : 'text-slate-700'
                }`}
              >
                ◀
              </span>

              {/* Speedometer */}
              <div className="flex items-baseline gap-1">
                <span className="font-display font-bold text-xl sm:text-2xl [@media(max-height:500px)]:text-lg md:text-3xl text-white font-telemetry leading-none">
                  {Math.round(telemetry.speedKmh)}
                </span>
                <span className="text-[10px] font-semibold text-slate-400">km/h</span>
              </div>

              {/* Active Gear */}
              <div className="px-2 py-0.5 [@media(max-height:500px)]:px-1.5 rounded-lg bg-slate-900 border border-white/10 font-display font-bold text-base sm:text-lg [@media(max-height:500px)]:text-sm text-sky-400 leading-tight">
                {telemetry.gear}
              </div>

              {/* RPM Numeric */}
              <div className="hidden sm:flex [@media(max-height:500px)]:hidden md:flex items-baseline gap-1">
                <span
                  className={`font-telemetry text-sm font-bold ${
                    redline ? 'text-rose-400' : 'text-slate-200'
                  }`}
                >
                  {Math.round(telemetry.rpm)}
                </span>
                <span className="text-[10px] text-slate-400">RPM</span>
              </div>

              {/* Right Signal Indicator */}
              <span
                className={`text-xs font-bold ${
                  telemetry.rightSignal && telemetry.signalBlinkOn
                    ? 'text-amber-400'
                    : 'text-slate-700'
                }`}
              >
                ▶
              </span>
            </div>

            {/* Segmented Shift-Light Strip + Tachometer Bar */}
            <div className="grid grid-cols-10 gap-1 pt-0.5">
              {Array.from({ length: SHIFT_SEGMENTS }).map((_, idx) => {
                const lit = idx < activeSegments;
                const colorClass =
                  idx >= 8
                    ? lit
                      ? 'bg-rose-500'
                      : 'bg-rose-950/60'
                    : idx >= 5
                    ? lit
                      ? 'bg-amber-400'
                      : 'bg-slate-800'
                    : lit
                    ? 'bg-sky-400'
                    : 'bg-slate-800';
                return <div key={idx} className={`h-1.5 rounded-xs ${colorClass}`} />;
              })}
            </div>

            {/* Secondary Telemetry & Warnings Row */}
            <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px] font-telemetry text-slate-300">
              <div className="flex items-center gap-2">
                <span className="flex items-center gap-0.5">
                  <Fuel className={`w-3 h-3 ${telemetry.fuelPct < 15 ? 'text-rose-400' : 'text-slate-400'}`} />
                  {Math.round(telemetry.fuelPct)}%
                </span>
                <span className="flex items-center gap-0.5">
                  <Thermometer className="w-3 h-3 text-slate-400" />
                  {Math.round(telemetry.engineTempC)}°C
                </span>
                {gForceAbs >= 0.12 && (
                  <span className="text-sky-300">
                    {gForceAbs.toFixed(1)}G
                  </span>
                )}
                <span className="hidden md:inline text-slate-400">
                  {telemetry.odometerKm.toFixed(1)} km
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-slate-400">{SURFACE_LABELS[telemetry.surfaceType]}</span>
                {telemetry.handbrake && (
                  <span className="text-rose-400 font-bold">(!)</span>
                )}
                {telemetry.absActive && (
                  <span className="text-amber-400 font-bold">ABS</span>
                )}
                {telemetry.wheelSlip > 0.35 && telemetry.speedKmh > 6 && (
                  <span className="text-amber-300 font-bold">SLIP</span>
                )}
                {telemetry.headlights !== 'off' && (
                  <span className={telemetry.headlights === 'high' ? 'text-sky-400 font-bold' : 'text-emerald-400'}>
                    {telemetry.headlights === 'high' ? 'HI' : 'LO'}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right Utility & Menu Cluster */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto order-2 sm:order-3 flex items-center gap-1.5 [@media(max-height:500px)]:gap-1"
        >
          <div className="hidden md:flex [@media(max-height:500px)]:hidden lg:flex items-center text-xs font-telemetry text-slate-200 bg-slate-950/85 border border-white/15 rounded-xl px-2.5 min-h-[40px]">
            {formatClock(telemetry.timeOfDayHours)}
          </div>
          <button
            type="button"
            onClick={onOpenSoundImporter}
            aria-label="Import Engine Sound"
            title={hasCustomSound ? 'Manage Custom Engine Sound' : 'Import Engine Sound'}
            className={`min-h-[40px] [@media(max-height:500px)]:min-h-[34px] px-2.5 [@media(max-height:500px)]:px-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 active:bg-slate-800 whitespace-nowrap shrink-0 ${
              hasCustomSound
                ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                : 'bg-slate-950/85 border-white/15 text-slate-100'
            }`}
          >
            <AudioLines className="w-4 h-4 [@media(max-height:500px)]:w-3.5 [@media(max-height:500px)]:h-3.5 text-amber-400" />
            <span className="hidden lg:inline">
              {hasCustomSound ? 'Engine Audio' : 'Import Sound'}
            </span>
          </button>
          <button
            type="button"
            onClick={onOpenImporter}
            aria-label="Import 3D Vehicle Model"
            title="Import 3D Vehicle Model"
            className={`min-h-[40px] [@media(max-height:500px)]:min-h-[34px] px-2.5 [@media(max-height:500px)]:px-2 rounded-xl border text-xs font-medium flex items-center gap-1.5 active:bg-slate-800 whitespace-nowrap shrink-0 ${
              hasCustomVehicle
                ? 'bg-sky-500/20 border-sky-400/50 text-sky-300'
                : 'bg-slate-950/85 border-white/15 text-slate-100'
            }`}
          >
            <CarFront className="w-4 h-4 [@media(max-height:500px)]:w-3.5 [@media(max-height:500px)]:h-3.5 text-sky-400" />
            <span className="hidden lg:inline">3D Car</span>
          </button>
          <button
            type="button"
            onClick={onToggleZenMode}
            aria-label="Minimal View"
            title="Minimal View (Z)"
            className="min-h-[40px] min-w-[40px] [@media(max-height:500px)]:min-h-[34px] [@media(max-height:500px)]:min-w-[34px] rounded-xl bg-slate-950/85 border border-white/15 text-slate-200 flex items-center justify-center active:bg-slate-800 shrink-0"
          >
            <EyeOff className="w-4 h-4 [@media(max-height:500px)]:w-3.5 [@media(max-height:500px)]:h-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Pause and Settings"
            className="min-h-[40px] [@media(max-height:500px)]:min-h-[34px] px-2.5 sm:px-3 [@media(max-height:500px)]:px-2 rounded-xl bg-slate-950/85 border border-white/15 text-slate-100 text-xs font-medium flex items-center gap-1.5 active:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Pause className="w-4 h-4 [@media(max-height:500px)]:w-3.5 [@media(max-height:500px)]:h-3.5" />
            <span className="hidden sm:inline [@media(max-height:500px)]:hidden md:inline">Menu</span>
          </button>
        </div>
      </div>

      {/* Contextual Driving / Clutch Hint */}
      {telemetry.shiftHint && (
        <div className="bg-amber-500 text-slate-950 font-semibold text-xs px-3 py-1 rounded-lg shadow">
          {telemetry.shiftHint}
        </div>
      )}

      {/* Left Quick Vehicle Switches: above wheel in portrait, beside wheel in phone landscape */}
      {!telemetry.playerOnFoot && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto fixed left-2.5 sm:left-4 bottom-48 sm:bottom-52 [@media(max-height:500px)]:left-[max(8.5rem,calc(env(safe-area-inset-left)+8rem))] [@media(max-height:500px)]:bottom-2.5 flex items-center gap-1.5 [@media(max-height:500px)]:gap-1 z-20"
        >
          <button
            type="button"
            onClick={onToggleLeftSignal}
            aria-label="Left Turn Signal"
            className={`min-h-[42px] min-w-[42px] [@media(max-height:500px)]:min-h-[36px] [@media(max-height:500px)]:min-w-[36px] rounded-xl border flex items-center justify-center ${
              telemetry.leftSignal
                ? 'bg-amber-500 text-slate-950 border-amber-300'
                : 'bg-slate-950/85 text-slate-200 border-white/15 active:bg-slate-800'
            }`}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleRightSignal}
            aria-label="Right Turn Signal"
            className={`min-h-[42px] min-w-[42px] [@media(max-height:500px)]:min-h-[36px] [@media(max-height:500px)]:min-w-[36px] rounded-xl border flex items-center justify-center ${
              telemetry.rightSignal
                ? 'bg-amber-500 text-slate-950 border-amber-300'
                : 'bg-slate-950/85 text-slate-200 border-white/15 active:bg-slate-800'
            }`}
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onCycleHeadlights}
            aria-label="Headlights"
            className={`min-h-[42px] [@media(max-height:500px)]:min-h-[36px] px-2.5 [@media(max-height:500px)]:px-2 rounded-xl border text-xs [@media(max-height:500px)]:text-[11px] font-medium flex items-center gap-1 ${
              telemetry.headlights === 'high'
                ? 'bg-sky-500 text-slate-950 border-sky-300'
                : telemetry.headlights === 'low'
                ? 'bg-emerald-600 text-white border-emerald-400'
                : 'bg-slate-950/85 text-slate-200 border-white/15 active:bg-slate-800'
            }`}
          >
            <Lightbulb className="w-4 h-4 [@media(max-height:500px)]:w-3.5 [@media(max-height:500px)]:h-3.5" />
            <span className="uppercase">{telemetry.headlights}</span>
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onHornChange(true);
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              onHornChange(false);
            }}
            onPointerCancel={() => onHornChange(false)}
            onPointerLeave={() => onHornChange(false)}
            aria-label="Horn"
            className="min-h-[42px] min-w-[42px] [@media(max-height:500px)]:min-h-[36px] [@media(max-height:500px)]:min-w-[36px] rounded-xl bg-slate-950/85 border border-white/15 text-slate-200 flex items-center justify-center active:bg-amber-500 active:text-slate-950"
          >
            <Volume2 className="w-4 h-4 [@media(max-height:500px)]:w-3.5 [@media(max-height:500px)]:h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
