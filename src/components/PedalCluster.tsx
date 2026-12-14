import React, { useRef, useState } from 'react';

interface PedalProps {
  label: string;
  value: number; // 0..1
  accent: 'amber' | 'rose' | 'emerald';
  heightClass: string;
  widthClass: string;
  showBiteZone?: boolean;
  /**
   * 'slider': immediate local drag display for Clutch & Gas (unchanged).
   * 'brake': smooth upward drag slider displaying actual applied brake pressure from physics.
   */
  inputMode: 'slider' | 'brake';
  onChange: (val: number) => void;
}

const TouchPedal: React.FC<PedalProps> = ({
  label,
  value,
  accent,
  heightClass,
  widthClass,
  showBiteZone,
  inputMode,
  onChange,
}) => {
  const ptrId = useRef<number | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [localVal, setLocalVal] = useState(0);

  const computeVal = (clientY: number): number => {
    const el = boxRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();

    // Upward vertical slider mapping relative to this pedal's own bounds:
    // Bottom area -> 0.0, Top area -> 1.0
    const height = Math.max(1, rect.height);
    const edgePad = Math.min(10, height * 0.07);
    const activeSpan = Math.max(1, height - edgePad * 2);
    const normalized = (rect.bottom - edgePad - clientY) / activeSpan;
    return Math.max(0, Math.min(1, normalized));
  };

  const releasePointer = (target?: HTMLDivElement, pointerId?: number) => {
    ptrId.current = null;
    setDragging(false);
    setLocalVal(0);
    if (target && pointerId !== undefined) {
      try {
        if (target.hasPointerCapture(pointerId)) {
          target.releasePointerCapture(pointerId);
        }
      } catch {
        // ignore if already released
      }
    }
    onChange(0);
  };

  // For brake, always display the actual applied brake pressure (`value` from physics)
  // so partial braking & smooth release decay match actual braking force 1:1.
  const displayVal = inputMode === 'brake' ? value : dragging ? localVal : value;
  const displayPct = Math.round(displayVal * 100);

  const accentBg =
    accent === 'amber'
      ? 'bg-amber-500'
      : accent === 'rose'
      ? 'bg-rose-500'
      : 'bg-emerald-500';

  const borderActive =
    accent === 'amber'
      ? 'border-amber-400'
      : accent === 'rose'
      ? 'border-rose-400'
      : 'border-emerald-400';

  return (
    <div
      ref={boxRef}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (ptrId.current !== null) return;
        ptrId.current = e.pointerId;
        setDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore if capture unsupported
        }
        const next = computeVal(e.clientY);
        setLocalVal(next);
        onChange(next);
      }}
      onPointerMove={(e) => {
        if (ptrId.current !== e.pointerId) return;
        e.stopPropagation();
        if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
          releasePointer(e.currentTarget, e.pointerId);
          return;
        }
        const next = computeVal(e.clientY);
        setLocalVal(next);
        onChange(next);
      }}
      onPointerUp={(e) => {
        if (ptrId.current !== e.pointerId) return;
        e.stopPropagation();
        releasePointer(e.currentTarget, e.pointerId);
      }}
      onPointerCancel={(e) => {
        if (ptrId.current !== e.pointerId) return;
        e.stopPropagation();
        releasePointer(e.currentTarget, e.pointerId);
      }}
      onLostPointerCapture={(e) => {
        if (ptrId.current !== e.pointerId) return;
        releasePointer();
      }}
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={displayPct}
      className={`relative ${widthClass} ${heightClass} rounded-xl bg-slate-950/85 border ${
        displayVal > 0.02 || dragging ? borderActive : 'border-white/15'
      } overflow-hidden flex flex-col justify-between p-2 touch-none cursor-pointer`}
    >
      {/* Dynamic fill bar from bottom */}
      <div
        className={`absolute bottom-0 left-0 right-0 ${accentBg} opacity-35 pointer-events-none`}
        style={{ height: `${displayPct}%` }}
      />

      {/* Crisp level line on brake slider for precise partial braking */}
      {inputMode === 'brake' && (displayPct > 0 || dragging) && (
        <div
          className="absolute left-1 right-1 h-0.5 bg-rose-300 pointer-events-none"
          style={{ bottom: `${Math.min(97, Math.max(2, dragging ? Math.round(localVal * 100) : displayPct))}%` }}
        />
      )}

      {/* Bite zone marker for Clutch (20% - 75% press) */}
      {showBiteZone && (
        <div
          className="absolute left-0 right-0 border-y border-emerald-400/50 bg-emerald-400/10 pointer-events-none"
          style={{ bottom: '20%', height: '55%' }}
        />
      )}

      {/* Metallic ribbed pedal grooves */}
      <div className="relative z-10 flex flex-col gap-1 pointer-events-none">
        <div className="h-1 w-full rounded bg-white/15" />
        <div className="h-1 w-full rounded bg-white/15" />
        <div className="h-1 w-full rounded bg-white/15" />
      </div>

      <div className="relative z-10 flex flex-col items-center pointer-events-none">
        <span className="font-display font-bold text-xs text-white tracking-wide">
          {label}
        </span>
        <span className="font-telemetry text-[10px] text-slate-300">
          {displayPct}%
        </span>
      </div>
    </div>
  );
};

interface PedalClusterProps {
  throttle: number;
  brake: number;
  clutch: number;
  handbrake: boolean;
  speedKmh: number;
  clutchBitePct: number;
  onThrottle: (v: number) => void;
  onBrake: (v: number) => void;
  onClutch: (v: number) => void;
  onHandbrake: (active: boolean) => void;
}

export const PedalCluster: React.FC<PedalClusterProps> = ({
  throttle,
  brake,
  clutch,
  handbrake,
  speedKmh,
  onThrottle,
  onBrake,
  onClutch,
  onHandbrake,
}) => {
  const hbPtrId = useRef<number | null>(null);
  const hbHoldMode = useRef(false);
  const isMoving = speedKmh > 6;

  const releaseHandbrakeHold = (target?: HTMLButtonElement, pointerId?: number) => {
    hbPtrId.current = null;
    if (target && pointerId !== undefined) {
      try {
        if (target.hasPointerCapture(pointerId)) {
          target.releasePointerCapture(pointerId);
        }
      } catch {
        // ignore if already released
      }
    }
    if (hbHoldMode.current) {
      hbHoldMode.current = false;
      onHandbrake(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-2 [@media(max-height:500px)]:gap-1.5 touch-none select-none">
      {/* Handbrake: Hold-to-Drift when moving, Tap-to-Park when stopped */}
      <button
        type="button"
        onPointerDown={(e) => {
          e.stopPropagation();
          if (hbPtrId.current !== null) return;
          hbPtrId.current = e.pointerId;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore if capture unsupported
          }
          if (isMoving) {
            hbHoldMode.current = true;
            onHandbrake(true);
          } else {
            hbHoldMode.current = false;
            onHandbrake(!handbrake);
          }
        }}
        onPointerUp={(e) => {
          if (hbPtrId.current !== e.pointerId) return;
          e.stopPropagation();
          releaseHandbrakeHold(e.currentTarget, e.pointerId);
        }}
        onPointerCancel={(e) => {
          if (hbPtrId.current !== e.pointerId) return;
          e.stopPropagation();
          releaseHandbrakeHold(e.currentTarget, e.pointerId);
        }}
        onLostPointerCapture={(e) => {
          if (hbPtrId.current !== e.pointerId) return;
          releaseHandbrakeHold();
        }}
        className={`min-h-[42px] [@media(max-height:500px)]:min-h-[32px] px-4 [@media(max-height:500px)]:px-2.5 rounded-xl font-display font-bold text-xs [@media(max-height:500px)]:text-[11px] tracking-wide border transition-colors touch-none ${
          handbrake
            ? 'bg-rose-600 text-white border-rose-300'
            : 'bg-slate-950/85 text-slate-200 border-white/15 active:bg-slate-800'
        }`}
      >
        {isMoving
          ? handbrake
            ? 'HANDBRAKE · SLIDE'
            : 'HANDBRAKE · HOLD'
          : `HANDBRAKE ${handbrake ? 'ON' : 'OFF'}`}
      </button>

      {/* 3-Pedal Layout: Clutch | Brake | Gas */}
      <div className="flex items-end gap-3 [@media(max-height:500px)]:gap-1.5">
        <TouchPedal
          label="CLUTCH"
          value={clutch}
          accent="emerald"
          widthClass="w-16 sm:w-18 [@media(max-height:500px)]:w-[52px]"
          heightClass="h-28 sm:h-32 [@media(max-height:500px)]:h-[84px]"
          showBiteZone
          inputMode="slider"
          onChange={onClutch}
        />
        <TouchPedal
          label="BRAKE"
          value={brake}
          accent="rose"
          widthClass="w-[72px] sm:w-20 [@media(max-height:500px)]:w-[58px]"
          heightClass="h-32 sm:h-36 [@media(max-height:500px)]:h-[96px]"
          inputMode="brake"
          onChange={onBrake}
        />
        <TouchPedal
          label="GAS"
          value={throttle}
          accent="amber"
          widthClass="w-16 sm:w-20 [@media(max-height:500px)]:w-[56px]"
          heightClass="h-36 sm:h-40 [@media(max-height:500px)]:h-[108px]"
          inputMode="slider"
          onChange={onThrottle}
        />
      </div>
    </div>
  );
};
