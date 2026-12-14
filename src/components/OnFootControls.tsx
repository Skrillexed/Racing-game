import React, { useRef, useState } from 'react';
import { ArrowUp, CarFront, Footprints } from 'lucide-react';

interface OnFootControlsProps {
  nearCar: boolean;
  distanceToCarM: number;
  onMoveChange: (moveX: number, moveZ: number, autoSprint: boolean) => void;
  onSprintToggle: (sprinting: boolean) => void;
  onJumpChange: (jumping: boolean) => void;
  onEnterCar: () => void;
}

export const OnFootControls: React.FC<OnFootControlsProps> = ({
  nearCar,
  distanceToCarM,
  onMoveChange,
  onSprintToggle,
  onJumpChange,
  onEnterCar,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [sprintLocked, setSprintLocked] = useState(false);

  const updateStick = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = rect.width * 0.36;

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }

    setKnobOffset({ x: dx, y: dy });
    const normX = dx / maxR;
    const normZ = -dy / maxR;
    const autoSprint = dist / maxR > 0.85;
    onMoveChange(normX, normZ, autoSprint || sprintLocked);
  };

  const resetStick = () => {
    pointerIdRef.current = null;
    setKnobOffset({ x: 0, y: 0 });
    onMoveChange(0, 0, sprintLocked);
  };

  return (
    <>
      {/* Subtle Orbit Camera Hint */}
      <div className="pointer-events-none fixed top-28 sm:top-20 [@media(max-height:500px)]:top-[54px] left-1/2 -translate-x-1/2 z-10 text-[11px] [@media(max-height:500px)]:text-[10px] text-slate-200 bg-slate-950/75 px-3 py-1 rounded-lg border border-white/10 whitespace-nowrap">
        Drag to look · {nearCar ? 'Tap Get In (or F)' : `Car ${Math.round(distanceToCarM)}m away`}
      </div>

      {/* Bottom-Left Analog Movement Joystick */}
      <div
        ref={padRef}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (pointerIdRef.current !== null) return;
          pointerIdRef.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateStick(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          e.stopPropagation();
          if (pointerIdRef.current !== e.pointerId) return;
          updateStick(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          e.stopPropagation();
          if (pointerIdRef.current !== e.pointerId) return;
          resetStick();
        }}
        onPointerCancel={(e) => {
          e.stopPropagation();
          if (pointerIdRef.current !== e.pointerId) return;
          resetStick();
        }}
        className="pointer-events-auto fixed left-[max(0.875rem,env(safe-area-inset-left))] sm:left-[max(1.5rem,env(safe-area-inset-left))] bottom-4 sm:bottom-6 [@media(max-height:500px)]:bottom-2.5 z-20 w-[124px] h-[124px] sm:w-[140px] sm:h-[140px] [@media(max-height:500px)]:w-[104px] [@media(max-height:500px)]:h-[104px] rounded-full bg-slate-950/80 border-2 border-white/20 flex items-center justify-center touch-none select-none shadow-xl"
      >
        <div className="absolute inset-3 rounded-full border border-white/10 pointer-events-none" />
        <div
          style={{ transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)` }}
          className="w-12 h-12 sm:w-14 sm:h-14 [@media(max-height:500px)]:w-10 [@media(max-height:500px)]:h-10 rounded-full bg-sky-500 border-2 border-sky-200 shadow-lg flex items-center justify-center pointer-events-none"
        >
          <Footprints className="w-5 h-5 text-slate-950" />
        </div>
      </div>

      {/* Bottom-Right On-Foot Action Cluster */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="pointer-events-auto fixed right-[max(0.875rem,env(safe-area-inset-right))] sm:right-[max(1.5rem,env(safe-area-inset-right))] bottom-4 sm:bottom-6 [@media(max-height:500px)]:bottom-2.5 [@media(max-height:500px)]:scale-90 origin-bottom-right z-20 flex flex-col items-end gap-2.5 touch-none select-none"
      >
        {nearCar ? (
          <button
            type="button"
            onClick={onEnterCar}
            className="min-h-[48px] px-4 rounded-2xl bg-sky-500 text-slate-950 border-2 border-sky-200 font-display font-bold text-sm flex items-center gap-2 shadow-xl active:scale-95"
          >
            <CarFront className="w-5 h-5" />
            <span>Get In Car</span>
          </button>
        ) : (
          <div className="min-h-[40px] px-3 rounded-xl bg-slate-950/85 border border-white/15 text-slate-300 text-xs font-telemetry flex items-center gap-1.5">
            <CarFront className="w-4 h-4 text-amber-400" />
            <span>Car {Math.round(distanceToCarM)}m</span>
          </div>
        )}

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              const next = !sprintLocked;
              setSprintLocked(next);
              onSprintToggle(next);
            }}
            className={`min-h-[54px] min-w-[68px] px-3 rounded-2xl border-2 font-display font-bold text-xs flex flex-col items-center justify-center gap-0.5 ${
              sprintLocked
                ? 'bg-amber-500 text-slate-950 border-amber-200'
                : 'bg-slate-950/85 text-slate-200 border-white/20 active:bg-slate-800'
            }`}
          >
            <Footprints className="w-4 h-4" />
            <span>{sprintLocked ? 'SPRINT' : 'WALK'}</span>
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onJumpChange(true);
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              onJumpChange(false);
            }}
            onPointerCancel={() => onJumpChange(false)}
            onPointerLeave={() => onJumpChange(false)}
            className="min-h-[64px] min-w-[64px] rounded-2xl bg-slate-950/85 border-2 border-white/25 text-white font-display font-bold text-xs flex flex-col items-center justify-center gap-0.5 active:bg-emerald-600 active:border-emerald-300"
          >
            <ArrowUp className="w-5 h-5" />
            <span>JUMP</span>
          </button>
        </div>
      </div>
    </>
  );
};
