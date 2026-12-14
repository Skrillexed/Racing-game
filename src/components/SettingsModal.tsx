import React from 'react';
import { AudioLines, CarFront, MapPin, RotateCcw, Sliders, Trash2, X } from 'lucide-react';
import {
  CustomEngineSoundConfig,
  CustomVehicleConfig,
  GraphicsPreset,
  SimSettings,
} from '../types/simulator';

interface SettingsModalProps {
  open: boolean;
  settings: SimSettings;
  odometerKm: number;
  fuelPct: number;
  customVehicle: CustomVehicleConfig | null;
  customEngineSound: CustomEngineSoundConfig | null;
  onClose: () => void;
  onChangeSettings: (next: SimSettings) => void;
  onResetCar: () => void;
  onTeleport: (x: number, z: number, yawRad: number) => void;
  onRefuel: () => void;
  onOpenImporter: () => void;
  onResetVehicleModel: () => void;
  onImportEngineSound: () => void;
  onManageEngineSound: () => void;
  onRemoveEngineSound: () => void;
}

const PRESETS: GraphicsPreset[] = ['low', 'medium', 'high', 'ultra'];

const PAINT_SWATCHES = [
  { name: 'Crimson', hex: '#c81e1e' },
  { name: 'Cobalt', hex: '#1d4ed8' },
  { name: 'Pearl', hex: '#e2e8f0' },
  { name: 'Copper', hex: '#ea580c' },
  { name: 'British Green', hex: '#15803d' },
  { name: 'Stealth', hex: '#334155' },
];

const TELEPORT_ZONES = [
  { label: 'Downtown', x: 0, z: -20, yaw: 0 },
  { label: 'Wet Skidpad', x: -104, z: 72, yaw: 0 },
  { label: 'Highway', x: 0, z: 220, yaw: Math.PI * 0.5 },
  { label: 'Gravel Trail', x: -230, z: -58, yaw: -2.77 },
  { label: 'Mountain Dirt', x: 235, z: 74, yaw: 0.6 },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  odometerKm,
  fuelPct,
  customVehicle,
  customEngineSound,
  onClose,
  onChangeSettings,
  onResetCar,
  onTeleport,
  onRefuel,
  onOpenImporter,
  onResetVehicleModel,
  onImportEngineSound,
  onManageEngineSound,
  onRemoveEngineSound,
}) => {
  if (!open) return null;

  const formatTime = (h: number) => {
    const hr = Math.floor(h) % 24;
    const min = Math.floor((h % 1) * 60);
    return `${String(hr).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  };

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4 [@media(max-height:500px)]:p-2.5 overflow-y-auto"
    >
      <div className="w-full max-w-lg bg-slate-900 border border-white/15 rounded-2xl p-5 [@media(max-height:500px)]:p-3.5 flex flex-col gap-5 [@media(max-height:500px)]:gap-3.5 text-slate-100 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div>
            <h2 className="font-display font-bold text-xl text-white">
              Simulator Settings
            </h2>
            <p className="text-xs text-slate-400 font-telemetry">
              Odometer {odometerKm.toFixed(2)} km · Fuel {Math.round(fuelPct)}%
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-3.5 rounded-xl bg-sky-500 text-slate-950 font-semibold text-xs flex items-center gap-1.5"
          >
            <X className="w-4 h-4" />
            <span>Resume</span>
          </button>
        </div>

        {/* Custom 3D Vehicle Model Management */}
        <div className="bg-slate-950/65 border border-white/10 rounded-xl p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-200">
                3D Vehicle Model
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {customVehicle?.enabled
                  ? `Custom: ${customVehicle.modelName} (${customVehicle.format.toUpperCase()})`
                  : 'Default: Crimson Sports Coupe'}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {customVehicle?.enabled && (
                <button
                  type="button"
                  onClick={onResetVehicleModel}
                  className="min-h-[38px] px-2.5 rounded-lg bg-slate-800 border border-white/15 text-xs font-semibold text-slate-200 flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Default</span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenImporter}
                className="min-h-[38px] px-3 rounded-lg bg-sky-500 text-slate-950 font-semibold text-xs flex items-center gap-1.5"
              >
                <CarFront className="w-4 h-4" />
                <span>{customVehicle?.enabled ? 'Configure / Change' : 'Import 3D Model'}</span>
              </button>
            </div>
          </div>

          {!customVehicle?.enabled && (
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
              <span className="text-[11px] text-slate-400">Factory Paint Finish</span>
              <div className="flex items-center gap-2">
                {PAINT_SWATCHES.map((swatch) => {
                  const selected = (settings.carColor ?? '#c81e1e') === swatch.hex;
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      title={swatch.name}
                      aria-label={`Paint ${swatch.name}`}
                      onClick={() => onChangeSettings({ ...settings, carColor: swatch.hex })}
                      className={`w-7 h-7 rounded-lg border-2 transition-transform ${
                        selected ? 'border-white scale-110' : 'border-white/20'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    />
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Custom Engine Sound Management */}
        <div className="bg-slate-950/65 border border-white/10 rounded-xl p-3 flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-200">
                Engine Sound Audio
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {customEngineSound?.enabled
                  ? `Custom: ${customEngineSound.fileName} (${customEngineSound.format.toUpperCase()})`
                  : 'Default: Synthesized 4-Cylinder Engine'}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {customEngineSound?.enabled && (
                <>
                  <button
                    type="button"
                    onClick={onRemoveEngineSound}
                    title="Remove custom engine sound"
                    className="min-h-[38px] px-2.5 rounded-lg bg-rose-950/80 border border-rose-500/40 text-xs font-semibold text-rose-200 flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </button>
                  <button
                    type="button"
                    onClick={onManageEngineSound}
                    className="min-h-[38px] px-2.5 rounded-lg bg-slate-800 border border-white/15 text-xs font-semibold text-slate-200 flex items-center gap-1"
                  >
                    <Sliders className="w-3.5 h-3.5 text-sky-400" />
                    <span>Preview</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={onImportEngineSound}
                className="min-h-[38px] px-3 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs flex items-center gap-1.5"
              >
                <AudioLines className="w-4 h-4" />
                <span>{customEngineSound?.enabled ? 'Replace' : 'Import Engine Sound'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Graphics Preset */}
        <div className="flex flex-col gap-2">
          <label className="text-xs font-semibold text-slate-300">
            Graphics Quality Preset
          </label>
          <div className="grid grid-cols-4 gap-2">
            {PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onChangeSettings({ ...settings, graphicsPreset: preset })}
                className={`min-h-[40px] rounded-xl text-xs font-semibold capitalize border ${
                  settings.graphicsPreset === preset
                    ? 'bg-sky-500 text-slate-950 border-sky-300'
                    : 'bg-slate-800 text-slate-200 border-white/10'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        {/* Time of Day & Day/Night Cycle */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-slate-300">
              Time of Day ({formatTime(settings.timeOfDayHours)})
            </label>
            <button
              type="button"
              onClick={() =>
                onChangeSettings({ ...settings, autoTimeCycle: !settings.autoTimeCycle })
              }
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border ${
                settings.autoTimeCycle
                  ? 'bg-emerald-600 text-white border-emerald-400'
                  : 'bg-slate-800 text-slate-300 border-white/10'
              }`}
            >
              Auto Cycle: {settings.autoTimeCycle ? 'On' : 'Off'}
            </button>
          </div>
          <input
            type="range"
            min={0}
            max={23.9}
            step={0.1}
            value={settings.timeOfDayHours}
            onChange={(e) =>
              onChangeSettings({
                ...settings,
                timeOfDayHours: parseFloat(e.target.value),
              })
            }
            className="w-full accent-sky-500"
          />
          <div className="grid grid-cols-4 gap-2">
            {[
              { label: 'Dawn', h: 6.2 },
              { label: 'Noon', h: 12.5 },
              { label: 'Sunset', h: 18.2 },
              { label: 'Night', h: 22.5 },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => onChangeSettings({ ...settings, timeOfDayHours: p.h })}
                className="min-h-[36px] rounded-lg bg-slate-800 border border-white/10 text-xs text-slate-200"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Audio, Traffic, GPS Radar & Mouse Steering */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <button
            type="button"
            onClick={() =>
              onChangeSettings({ ...settings, audioEnabled: !settings.audioEnabled })
            }
            className={`min-h-[42px] rounded-xl text-xs font-semibold border ${
              settings.audioEnabled
                ? 'bg-emerald-600 text-white border-emerald-400'
                : 'bg-slate-800 text-slate-300 border-white/10'
            }`}
          >
            Audio: {settings.audioEnabled ? 'On' : 'Muted'}
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeSettings({ ...settings, trafficEnabled: !settings.trafficEnabled })
            }
            className={`min-h-[42px] rounded-xl text-xs font-semibold border ${
              settings.trafficEnabled
                ? 'bg-sky-500 text-slate-950 border-sky-300'
                : 'bg-slate-800 text-slate-300 border-white/10'
            }`}
          >
            Traffic: {settings.trafficEnabled ? 'On' : 'Off'}
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeSettings({
                ...settings,
                showMinimap: settings.showMinimap === false ? true : false,
              })
            }
            className={`min-h-[42px] rounded-xl text-xs font-semibold border ${
              settings.showMinimap !== false
                ? 'bg-sky-500 text-slate-950 border-sky-300'
                : 'bg-slate-800 text-slate-300 border-white/10'
            }`}
          >
            GPS: {settings.showMinimap !== false ? 'On' : 'Off'}
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeSettings({
                ...settings,
                mouseSteering: !settings.mouseSteering,
              })
            }
            className={`min-h-[42px] rounded-xl text-xs font-semibold border ${
              settings.mouseSteering
                ? 'bg-amber-500 text-slate-950 border-amber-300'
                : 'bg-slate-800 text-slate-300 border-white/10'
            }`}
          >
            Mouse Steer: {settings.mouseSteering ? 'On' : 'Off'}
          </button>
        </div>

        {/* Volume & Steering Sensitivity */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-xs text-slate-300">
              Volume ({Math.round(settings.audioVolume * 100)}%)
            </label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.audioVolume}
              onChange={(e) =>
                onChangeSettings({ ...settings, audioVolume: parseFloat(e.target.value) })
              }
              className="w-full accent-sky-500"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-xs text-slate-300">
              Steering Sensitivity ({settings.steeringSensitivity.toFixed(1)}x)
            </label>
            <input
              type="range"
              min={0.5}
              max={1.5}
              step={0.1}
              value={settings.steeringSensitivity}
              onChange={(e) =>
                onChangeSettings({
                  ...settings,
                  steeringSensitivity: parseFloat(e.target.value),
                })
              }
              className="w-full accent-sky-500"
            />
          </div>
        </div>

        {/* Quick Travel Zones */}
        <div className="flex flex-col gap-2">
          <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-sky-400" />
            <span>Quick Travel</span>
          </label>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
            {TELEPORT_ZONES.map((zone) => (
              <button
                key={zone.label}
                type="button"
                onClick={() => {
                  onTeleport(zone.x, zone.z, zone.yaw);
                  onClose();
                }}
                className="min-h-[36px] px-2 rounded-lg bg-slate-800 border border-white/10 text-[11px] font-medium text-slate-100 active:bg-sky-500 active:text-slate-950"
              >
                {zone.label}
              </button>
            ))}
          </div>
        </div>

        {/* Vehicle Actions */}
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              onResetCar();
              onClose();
            }}
            className="min-h-[42px] rounded-xl bg-slate-800 border border-white/15 text-xs font-semibold text-white"
          >
            Reset Vehicle to Parking
          </button>
          <button
            type="button"
            onClick={onRefuel}
            className="min-h-[42px] rounded-xl bg-slate-800 border border-white/15 text-xs font-semibold text-white"
          >
            Refuel Tank (100%)
          </button>
        </div>

        {/* Controls Reference */}
        <div className="bg-slate-950/70 border border-white/10 rounded-xl p-3 text-[11px] text-slate-300 leading-relaxed space-y-1">
          <div className="font-semibold text-slate-100">
            Keyboard & Mouse Controls
          </div>
          <p>
            1. Press <span className="text-emerald-400 font-semibold">START</span> (or <kbd className="px-1 bg-slate-800 rounded">I</kbd>) to ignite engine.
            2. Hold <span className="text-emerald-400 font-semibold">CLUTCH</span> (<kbd className="px-1 bg-slate-800 rounded">Shift</kbd>) and pick <kbd className="px-1 bg-slate-800 rounded">1-6</kbd> / <kbd className="px-1 bg-slate-800 rounded">Numpad</kbd> / <kbd className="px-1 bg-slate-800 rounded">E/Q</kbd>.
            3. Release Clutch smoothly with <span className="text-amber-400 font-semibold">GAS</span> (<kbd className="px-1 bg-slate-800 rounded">W/↑</kbd>).
          </p>
          <p className="text-slate-400">
            Drive: <kbd className="px-1 bg-slate-800 rounded">A/D</kbd> Steer · <kbd className="px-1 bg-slate-800 rounded">S/↓</kbd> Brake · <kbd className="px-1 bg-slate-800 rounded">Space</kbd> Handbrake/Drift · <kbd className="px-1 bg-slate-800 rounded">P/R/N</kbd> Gears · <kbd className="px-1 bg-slate-800 rounded">[ / ]</kbd> Signals · <kbd className="px-1 bg-slate-800 rounded">L</kbd> Lights · <kbd className="px-1 bg-slate-800 rounded">H</kbd> Horn
          </p>
          <p className="text-slate-400">
            Mouse & View: Drag viewport to orbit/peek · Scroll wheel to zoom · <kbd className="px-1 bg-slate-800 rounded">M</kbd> Toggle Mouse Steer (Cursor steer, Left-Click Gas, Right-Click Brake, Middle Handbrake) · <kbd className="px-1 bg-slate-800 rounded">C</kbd> Camera · <kbd className="px-1 bg-slate-800 rounded">Z</kbd> Minimal HUD · <kbd className="px-1 bg-slate-800 rounded">F</kbd> Exit/Enter Car (<kbd className="px-1 bg-slate-800 rounded">WASD</kbd> + <kbd className="px-1 bg-slate-800 rounded">Q/E</kbd> look) · <kbd className="px-1 bg-slate-800 rounded">X</kbd> Reset
          </p>
        </div>
      </div>
    </div>
  );
};
