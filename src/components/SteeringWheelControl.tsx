import React, { useRef } from 'react';

interface SteeringWheelControlProps {
  steeringWheelDeg: number; // -450 .. +450
  onSteerChange: (targetNorm: number, active: boolean) => void;
}

export const SteeringWheelControl: React.FC<SteeringWheelControlProps> = ({
  steeringWheelDeg,
  onSteerChange,
}) => {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const activePointerId = useRef<number | null>(null);
  const lastAngleRad = useRef<number>(0);
  const accumDeg = useRef<number>(0);

  const getPointerAngle = (clientX: number, clientY: number): number => {
    const el = wheelRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    return Math.atan2(clientY - cy, clientX - cx);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (activePointerId.current !== null) return;
    activePointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    lastAngleRad.current = getPointerAngle(e.clientX, e.clientY);
    accumDeg.current = steeringWheelDeg;
    onSteerChange(accumDeg.current / 450, true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    e.stopPropagation();

    const angle = getPointerAngle(e.clientX, e.clientY);
    let delta = angle - lastAngleRad.current;
    // Shortest angular path across -PI..+PI wrap
    if (delta > Math.PI) delta -= Math.PI * 2;
    if (delta < -Math.PI) delta += Math.PI * 2;
    lastAngleRad.current = angle;

    // 1.35x ratio makes 450-deg lock comfortable on a thumb swipe
    const deltaDeg = (delta * 180) / Math.PI * 1.35;
    accumDeg.current = Math.max(-450, Math.min(450, accumDeg.current + deltaDeg));
    onSteerChange(accumDeg.current / 450, true);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    e.stopPropagation();
    activePointerId.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
    onSteerChange(0, false);
  };

  return (
    <div className="flex flex-col items-center gap-1.5 [@media(max-height:500px)]:gap-1 select-none touch-none">
      <div
        ref={wheelRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        role="slider"
        aria-label="Steering Wheel"
        aria-valuemin={-450}
        aria-valuemax={450}
        aria-valuenow={Math.round(steeringWheelDeg)}
        className="relative w-36 h-36 sm:w-40 sm:h-40 [@media(max-height:500px)]:w-[112px] [@media(max-height:500px)]:h-[112px] rounded-full flex items-center justify-center cursor-grab active:cursor-grabbing touch-none"
      >
        {/* Outer subtle touch halo */}
        <div className="absolute inset-0 rounded-full bg-slate-950/55 border border-white/15" />

        {/* Rotating SVG Steering Wheel */}
        <svg
          viewBox="0 0 160 160"
          className="w-full h-full pointer-events-none"
          style={{ transform: `rotate(${steeringWheelDeg}deg)` }}
        >
          {/* Outer rubber grip */}
          <circle
            cx="80"
            cy="80"
            r="64"
            fill="none"
            stroke="#0f172a"
            strokeWidth="16"
          />
          <circle
            cx="80"
            cy="80"
            r="64"
            fill="none"
            stroke="#334155"
            strokeWidth="11"
          />
          {/* Top red center stripe */}
          <rect x="76" y="8" width="8" height="14" rx="2" fill="#ef4444" />
          {/* Left & Right Spokes */}
          <path
            d="M22 76 L62 76 L62 88 L22 86 Z"
            fill="#475569"
          />
          <path
            d="M138 76 L98 76 L98 88 L138 86 Z"
            fill="#475569"
          />
          {/* Bottom Spoke */}
          <path
            d="M73 96 L87 96 L85 138 L75 138 Z"
            fill="#475569"
          />
          {/* Center Airbag Hub */}
          <circle cx="80" cy="80" r="22" fill="#1e293b" stroke="#64748b" strokeWidth="2.5" />
          <circle cx="80" cy="80" r="7" fill="#dc2626" />
        </svg>
      </div>
      <div className="font-telemetry text-[11px] text-slate-300 bg-slate-950/75 px-2 py-0.5 rounded border border-white/10">
        {Math.round(steeringWheelDeg)}°
      </div>
    </div>
  );
};
