import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { GearState } from '../types/simulator';

interface ManualShifterProps {
  currentGear: GearState;
  clutchPressed: number; // 0..1
  onSelectGear: (gear: GearState) => void;
}

const TOP_ROW: GearState[] = ['P', '1', '3', '5'];
const BOTTOM_ROW: GearState[] = ['R', '2', '4', '6'];

function gearTone(gear: GearState, active: boolean): string {
  if (!active) {
    return 'bg-slate-900 text-slate-200 border-white/10 active:bg-slate-700';
  }
  if (gear === 'R') {
    return 'bg-amber-500 text-slate-950 border-amber-300';
  }
  if (gear === 'P') {
    return 'bg-rose-600 text-white border-rose-400';
  }
  if (gear === 'N') {
    return 'bg-slate-200 text-slate-950 border-white';
  }
  return 'bg-sky-500 text-slate-950 border-sky-300';
}

export const ManualShifter: React.FC<ManualShifterProps> = ({
  currentGear,
  clutchPressed,
  onSelectGear,
}) => {
  const [expanded, setExpanded] = useState(true);
  const clutchReady = clutchPressed >= 0.72;

  if (!expanded) {
    return (
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="pointer-events-auto touch-none select-none"
      >
        <button
          type="button"
          onClick={() => setExpanded(true)}
          aria-label={`Open gear selector (current gear ${currentGear})`}
          className={`min-w-[46px] min-h-[46px] px-2.5 rounded-xl border flex items-center justify-center gap-1 shadow-lg transition-colors ${gearTone(
            currentGear,
            true
          )}`}
        >
          <span className="font-display font-bold text-base leading-none">
            {currentGear}
          </span>
          <ChevronDown className="w-3.5 h-3.5 opacity-80" />
        </button>
      </div>
    );
  }

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="pointer-events-auto bg-slate-950/88 border border-white/15 rounded-xl p-2 flex flex-col gap-1 touch-none select-none shadow-lg"
    >
      {/* Compact Header with HOLD CLUTCH status & Collapse Button */}
      <div className="flex items-center justify-between gap-2 pl-0.5">
        <span
          className={`text-[10px] font-telemetry font-bold tracking-tight whitespace-nowrap ${
            clutchReady ? 'text-emerald-400' : 'text-amber-400'
          }`}
        >
          {clutchReady ? 'CLUTCH IN' : 'HOLD CLUTCH'}
        </span>

        <button
          type="button"
          onClick={() => setExpanded(false)}
          aria-label="Collapse gear selector"
          className="min-w-[28px] min-h-[24px] rounded-md bg-slate-900 border border-white/10 text-slate-300 flex items-center justify-center active:bg-slate-700"
        >
          <ChevronUp className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Compact H-Gate Grid: P/1/3/5, N bar, R/2/4/6 */}
      <div className="flex flex-col gap-1">
        <div className="grid grid-cols-4 gap-1">
          {TOP_ROW.map((gear) => (
            <button
              key={gear}
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                onSelectGear(gear);
              }}
              className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg font-display font-bold text-xs transition-colors flex items-center justify-center border ${gearTone(
                gear,
                currentGear === gear
              )}`}
            >
              {gear}
            </button>
          ))}
        </div>

        {/* Neutral Gate Bar */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            onSelectGear('N');
          }}
          aria-label="Neutral (N)"
          className={`w-full h-6 rounded-md font-display font-bold text-[11px] tracking-wider transition-colors flex items-center justify-center border ${gearTone(
            'N',
            currentGear === 'N'
          )}`}
        >
          N
        </button>

        <div className="grid grid-cols-4 gap-1">
          {BOTTOM_ROW.map((gear) => (
            <button
              key={gear}
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                onSelectGear(gear);
              }}
              className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg font-display font-bold text-xs transition-colors flex items-center justify-center border ${gearTone(
                gear,
                currentGear === gear
              )}`}
            >
              {gear}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
