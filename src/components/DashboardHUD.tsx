import React from 'react';
import {
  AudioLines,
  Camera,
  CarFront,
  ChevronLeft,
  ChevronRight,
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
  hasCustomVehicle?: boolean;
  hasCustomSound?: boolean;
  onIgnition: () => void;
  onCycleCamera: () => void;
  onResetCar: () => void;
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

function formatClock(hours: number): string {
  const h = Math.floor(hours) % 24;
  const m = Math.floor((hours % 1) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export const DashboardHUD: React.FC<DashboardHUDProps> = ({
  telemetry,
  cameraMode,
  hasCustomVehicle = false,
  hasCustomSound = false,
  onIgnition,
  onCycleCamera,
  onResetCar,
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

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-col items-center p-2 sm:p-2.5 gap-1.5">
      {/* Top Bar: Left Actions | Center Digital Instrument Cluster | Right Menu */}
      <div className="w-full flex flex-wrap sm:flex-nowrap items-start justify-between gap-1.5 sm:gap-2">
        {/* Left Action Cluster */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto order-1 flex items-center gap-1.5"
        >
          <button
            type="button"
            onClick={onIgnition}
            className={`min-h-[40px] px-2.5 sm:px-3 rounded-xl border font-display font-bold text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              telemetry.engineRunning
                ? 'bg-emerald-600 text-white border-emerald-400'
                : telemetry.engineCranking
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
                : telemetry.engineStalled
                ? 'STALLED'
                : 'START'}
            </span>
          </button>

          <button
            type="button"
            onClick={onCycleCamera}
            className="min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-slate-950/85 border border-white/15 text-slate-100 text-xs font-medium flex items-center gap-1.5 active:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Camera className="w-4 h-4 text-sky-400" />
            <span className="capitalize">{cameraMode}</span>
          </button>

          <button
            type="button"
            onClick={onResetCar}
            title="Reset Vehicle Position (X)"
            className="min-h-[40px] min-w-[40px] px-2 rounded-xl bg-slate-950/85 border border-white/15 text-slate-200 text-xs font-medium flex items-center justify-center active:bg-slate-800"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        {/* Center Digital Instrument Cluster */}
        <div className="order-3 sm:order-2 w-full sm:w-auto flex justify-center">
          <div className="bg-slate-950/88 border border-white/15 rounded-2xl px-3 py-1.5 flex flex-col gap-1 min-w-[230px] sm:min-w-[280px] md:min-w-[330px]">
            <div className="flex items-center justify-between gap-3">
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
                <span className="font-display font-bold text-xl sm:text-2xl md:text-3xl text-white font-telemetry leading-none">
                  {Math.round(telemetry.speedKmh)}
                </span>
                <span className="text-[10px] font-semibold text-slate-400">km/h</span>
              </div>

              {/* Active Gear */}
              <div className="px-2 py-0.5 rounded-lg bg-slate-900 border border-white/10 font-display font-bold text-base sm:text-lg text-sky-400 leading-tight">
                {telemetry.gear}
              </div>

              {/* RPM Numeric */}
              <div className="hidden sm:flex items-baseline gap-1">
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

            {/* Tachometer Bar */}
            <div className="w-full h-1.5 sm:h-2 rounded-full bg-slate-800 overflow-hidden flex">
              <div
                className={`h-full transition-none ${
                  redline ? 'bg-rose-500' : 'bg-amber-400'
                }`}
                style={{ width: `${rpmPct}%` }}
              />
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
          className="pointer-events-auto order-2 sm:order-3 flex items-center gap-1.5"
        >
          <div className="hidden md:flex items-center text-xs font-telemetry text-slate-200 bg-slate-950/85 border border-white/15 rounded-xl px-2.5 min-h-[40px]">
            {formatClock(telemetry.timeOfDayHours)}
          </div>
          <button
            type="button"
            onClick={onOpenSoundImporter}
            aria-label="Import Engine Sound"
            title={hasCustomSound ? 'Manage Custom Engine Sound' : 'Import Engine Sound'}
            className={`min-h-[40px] px-2.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 active:bg-slate-800 whitespace-nowrap shrink-0 ${
              hasCustomSound
                ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                : 'bg-slate-950/85 border-white/15 text-slate-100'
            }`}
          >
            <AudioLines className="w-4 h-4 text-amber-400" />
            <span className="hidden lg:inline">
              {hasCustomSound ? 'Engine Audio' : 'Import Sound'}
            </span>
          </button>
          <button
            type="button"
            onClick={onOpenImporter}
            aria-label="Import 3D Vehicle Model"
            title="Import 3D Vehicle Model"
            className={`min-h-[40px] px-2.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 active:bg-slate-800 whitespace-nowrap shrink-0 ${
              hasCustomVehicle
                ? 'bg-sky-500/20 border-sky-400/50 text-sky-300'
                : 'bg-slate-950/85 border-white/15 text-slate-100'
            }`}
          >
            <CarFront className="w-4 h-4 text-sky-400" />
            <span className="hidden md:inline">3D Car</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Pause and Settings"
            className="min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-slate-950/85 border border-white/15 text-slate-100 text-xs font-medium flex items-center gap-1.5 active:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Pause className="w-4 h-4" />
            <span className="hidden sm:inline">Menu</span>
          </button>
        </div>
      </div>

      {/* Contextual Driving / Clutch Hint */}
      {telemetry.shiftHint && (
        <div className="bg-amber-500 text-slate-950 font-semibold text-xs px-3 py-1 rounded-lg shadow">
          {telemetry.shiftHint}
        </div>
      )}

      {/* Left Mid-Lower Quick Vehicle Switches (Turn Signals, Headlights, Horn) */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="pointer-events-auto fixed left-2.5 sm:left-4 bottom-48 sm:bottom-52 flex items-center gap-1.5 z-20"
      >
        <button
          type="button"
          onClick={onToggleLeftSignal}
          aria-label="Left Turn Signal"
          className={`min-h-[42px] min-w-[42px] rounded-xl border flex items-center justify-center ${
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
          className={`min-h-[42px] min-w-[42px] rounded-xl border flex items-center justify-center ${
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
          className={`min-h-[42px] px-2.5 rounded-xl border text-xs font-medium flex items-center gap-1 ${
            telemetry.headlights === 'high'
              ? 'bg-sky-500 text-slate-950 border-sky-300'
              : telemetry.headlights === 'low'
              ? 'bg-emerald-600 text-white border-emerald-400'
              : 'bg-slate-950/85 text-slate-200 border-white/15 active:bg-slate-800'
          }`}
        >
          <Lightbulb className="w-4 h-4" />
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
          className="min-h-[42px] min-w-[42px] rounded-xl bg-slate-950/85 border border-white/15 text-slate-200 flex items-center justify-center active:bg-amber-500 active:text-slate-950"
        >
          <Volume2 className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
