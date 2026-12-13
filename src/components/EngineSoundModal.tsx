import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  FileAudio,
  FolderOpen,
  Play,
  Sliders,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { DecodedEngineAudioInfo, decodeEngineAudioFile } from '../sim/audioEngine';
import { loadEngineSoundFromDb, saveEngineSoundToDb } from '../sim/soundStorage';
import { CustomEngineSoundConfig } from '../types/simulator';

interface EngineSoundModalProps {
  open: boolean;
  activeConfig: CustomEngineSoundConfig | null;
  pendingFile: File | null;
  pendingSelectionId: number;
  sharedAudioCtx?: AudioContext | null;
  onClose: () => void;
  onTriggerFilePicker: () => void;
  onApply: (
    audioBuffer: AudioBuffer,
    config: CustomEngineSoundConfig,
    rawBuffer: ArrayBuffer
  ) => void;
  onUpdateActiveBaseRpm: (baseRpm: number) => void;
  onRemove: () => void;
}

interface StagedAudioState {
  fileName: string;
  format: 'wav' | 'mp3' | 'ogg';
  mimeType: string;
  durationSec: number;
  arrayBuffer: ArrayBuffer;
  audioBuffer: AudioBuffer;
  isUnsavedImport: boolean;
}

function clampPreviewRate(rpm: number, baseRpm: number): number {
  const raw = rpm / Math.max(600, baseRpm);
  return Math.min(3.2, Math.max(0.38, raw));
}

export const EngineSoundModal: React.FC<EngineSoundModalProps> = ({
  open,
  activeConfig,
  pendingFile,
  pendingSelectionId,
  sharedAudioCtx,
  onClose,
  onTriggerFilePicker,
  onApply,
  onUpdateActiveBaseRpm,
  onRemove,
}) => {
  const [staged, setStaged] = useState<StagedAudioState | null>(null);
  const [baseRpm, setBaseRpm] = useState<number>(activeConfig?.baseRpm ?? 1800);
  const [previewRpm, setPreviewRpm] = useState<number>(1800);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const previewCtxRef = useRef<AudioContext | null>(null);
  const previewSrcRef = useRef<AudioBufferSourceNode | null>(null);
  const previewFilterRef = useRef<BiquadFilterNode | null>(null);
  const previewGainRef = useRef<GainNode | null>(null);

  const stopPreview = useCallback(() => {
    if (previewSrcRef.current) {
      try {
        previewSrcRef.current.stop();
        previewSrcRef.current.disconnect();
      } catch {
        // Ignore already stopped
      }
      previewSrcRef.current = null;
    }
    setIsPlaying(false);
  }, []);

  const disposePreviewContext = useCallback(() => {
    stopPreview();
    if (previewCtxRef.current) {
      previewCtxRef.current.close().catch(() => {});
      previewCtxRef.current = null;
    }
    previewFilterRef.current = null;
    previewGainRef.current = null;
  }, [stopPreview]);

  // Decode newly picked file from native file picker
  useEffect(() => {
    if (!open || !pendingFile) return;
    let cancelled = false;
    stopPreview();
    setLoading(true);
    setErrorMsg(null);

    decodeEngineAudioFile(pendingFile, sharedAudioCtx ?? previewCtxRef.current)
      .then((info: DecodedEngineAudioInfo) => {
        if (cancelled) return;
        setStaged({
          fileName: pendingFile.name,
          format: info.format,
          mimeType: info.mimeType,
          durationSec: info.durationSec,
          arrayBuffer: info.arrayBuffer,
          audioBuffer: info.audioBuffer,
          isUnsavedImport: true,
        });
        setBaseRpm(1800);
        setPreviewRpm(1800);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Failed to import audio file. Please choose a valid WAV, MP3, or OGG file.'
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, pendingFile, pendingSelectionId, sharedAudioCtx, stopPreview]);

  // When opening without a newly selected file, load the saved IndexedDB audio for preview/management
  useEffect(() => {
    if (!open) {
      disposePreviewContext();
      setErrorMsg(null);
      setLoading(false);
      setSaving(false);
      setStaged(null);
      return;
    }

    if (pendingFile) return;
    if (!activeConfig?.enabled) {
      setStaged(null);
      setBaseRpm(1800);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);

    loadEngineSoundFromDb()
      .then(async (stored) => {
        if (cancelled || !stored) return;
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) {
          throw new Error('Web Audio API is not supported in this browser.');
        }
        const ctx = sharedAudioCtx ?? previewCtxRef.current ?? new AudioCtx();
        const shouldCloseTemp = !sharedAudioCtx && ctx !== previewCtxRef.current;
        try {
          const audioBuffer = await ctx.decodeAudioData(stored.buffer.slice(0));
          if (cancelled) return;
          setStaged({
            fileName: stored.fileName,
            format: stored.format,
            mimeType: stored.mimeType,
            durationSec: audioBuffer.duration,
            arrayBuffer: stored.buffer,
            audioBuffer,
            isUnsavedImport: false,
          });
          const savedRpm = stored.baseRpm || activeConfig.baseRpm || 1800;
          setBaseRpm(savedRpm);
          setPreviewRpm(savedRpm);
        } finally {
          if (shouldCloseTemp) {
            ctx.close().catch(() => {});
          }
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Could not load the saved engine sound from local storage.'
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, pendingFile, activeConfig, sharedAudioCtx, disposePreviewContext]);

  // Dynamically update preview playback rate & tone when Preview RPM or Base RPM moves
  useEffect(() => {
    const ctx = previewCtxRef.current;
    const src = previewSrcRef.current;
    const filter = previewFilterRef.current;
    const gain = previewGainRef.current;
    if (!ctx || !src || !filter || !gain || !isPlaying) return;

    const now = ctx.currentTime;
    const rate = clampPreviewRate(previewRpm, baseRpm);
    const rpmNorm = Math.min(1, previewRpm / 7000);
    src.playbackRate.setTargetAtTime(rate, now, 0.03);
    filter.frequency.setTargetAtTime(520 + rpmNorm * 4200 + 1500, now, 0.04);
    gain.gain.setTargetAtTime(0.45 + rpmNorm * 0.35, now, 0.04);
  }, [previewRpm, baseRpm, isPlaying]);

  if (!open) return null;

  const handleTogglePreview = () => {
    if (!staged) return;
    if (isPlaying) {
      stopPreview();
      return;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        setErrorMsg('Web Audio playback is not supported on this device.');
        return;
      }

      if (!previewCtxRef.current || previewCtxRef.current.state === 'closed') {
        previewCtxRef.current = new AudioCtx();
      }
      const ctx = previewCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }

      if (!previewFilterRef.current || !previewGainRef.current) {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 1800;
        filter.Q.value = 0.8;

        const gain = ctx.createGain();
        gain.gain.value = 0.6;

        filter.connect(gain).connect(ctx.destination);
        previewFilterRef.current = filter;
        previewGainRef.current = gain;
      }

      stopPreview();
      const src = ctx.createBufferSource();
      src.buffer = staged.audioBuffer;
      src.loop = true;
      src.playbackRate.value = clampPreviewRate(previewRpm, baseRpm);
      src.connect(previewFilterRef.current);
      src.start(0);
      previewSrcRef.current = src;
      setIsPlaying(true);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to preview audio on this browser.'
      );
      stopPreview();
    }
  };

  const handleAssign = async () => {
    if (!staged) return;
    stopPreview();
    setSaving(true);
    setErrorMsg(null);

    try {
      await saveEngineSoundToDb({
        fileName: staged.fileName,
        mimeType: staged.mimeType,
        format: staged.format,
        buffer: staged.arrayBuffer,
        baseRpm,
        durationSec: staged.durationSec,
        savedAt: Date.now(),
      });

      const cfg: CustomEngineSoundConfig = {
        enabled: true,
        fileName: staged.fileName,
        format: staged.format,
        mimeType: staged.mimeType,
        baseRpm,
        durationSec: staged.durationSec,
        updatedAt: Date.now(),
      };
      onApply(staged.audioBuffer, cfg, staged.arrayBuffer);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to save custom engine sound locally in IndexedDB.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = () => {
    stopPreview();
    onRemove();
    onClose();
  };

  const previewRate = clampPreviewRate(previewRpm, baseRpm);

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-slate-950/88 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div className="w-full max-w-lg bg-slate-900 border border-white/15 rounded-2xl p-4 sm:p-5 flex flex-col gap-4 text-slate-100 max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-400">
              <Volume2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-bold text-lg text-white leading-tight">
                Custom Engine Sound
              </h2>
              <p className="text-[11px] text-slate-400">
                Supports WAV, MP3, and OGG · Saved locally offline
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              stopPreview();
              onClose();
            }}
            aria-label="Close Engine Sound Modal"
            className="min-h-[38px] min-w-[38px] rounded-xl bg-slate-800 border border-white/15 text-slate-200 flex items-center justify-center active:bg-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Error Alert */}
        {errorMsg && (
          <div className="bg-rose-950/75 border border-rose-500/45 rounded-xl p-3 flex items-start gap-2.5 text-xs text-rose-100">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1 leading-relaxed">{errorMsg}</div>
          </div>
        )}

        {/* Loading Indicator */}
        {loading && (
          <div className="bg-slate-950/70 border border-white/10 rounded-xl p-4 text-center text-xs text-slate-300">
            Decoding audio file...
          </div>
        )}

        {/* Staged / Active Audio Card */}
        {!loading && staged ? (
          <div className="flex flex-col gap-3">
            {/* File Metadata */}
            <div className="bg-slate-950/70 border border-white/10 rounded-xl p-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileAudio className="w-5 h-5 text-amber-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">
                    {staged.fileName}
                  </div>
                  <div className="text-[11px] text-slate-400 font-telemetry">
                    {staged.format.toUpperCase()} · {staged.durationSec.toFixed(2)}s ·{' '}
                    {staged.isUnsavedImport ? 'Ready to assign' : 'Active engine sound'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={onTriggerFilePicker}
                className="min-h-[36px] px-2.5 rounded-lg bg-slate-800 border border-white/15 text-xs font-medium text-slate-200 flex items-center gap-1.5 shrink-0 active:bg-slate-700"
              >
                <FolderOpen className="w-3.5 h-3.5 text-sky-400" />
                <span>Replace</span>
              </button>
            </div>

            {/* Interactive RPM Preview Section */}
            <div className="bg-slate-950/65 border border-white/10 rounded-xl p-3.5 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-100">
                    Audio & RPM Preview
                  </div>
                  <div className="text-[11px] text-slate-400 font-telemetry">
                    {previewRpm} RPM · Pitch {previewRate.toFixed(2)}x
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleTogglePreview}
                  className={`min-h-[40px] px-3.5 rounded-xl font-semibold text-xs flex items-center gap-1.5 transition-colors ${
                    isPlaying
                      ? 'bg-rose-600 text-white border border-rose-400'
                      : 'bg-amber-500 text-slate-950 border border-amber-300'
                  }`}
                >
                  {isPlaying ? (
                    <>
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>Stop Preview</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Preview Sound</span>
                    </>
                  )}
                </button>
              </div>

              {/* Test Preview RPM Slider */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span>Test Throttle / RPM</span>
                  <span className="font-telemetry text-amber-300 font-semibold">
                    {previewRpm} RPM
                  </span>
                </div>
                <input
                  type="range"
                  min={750}
                  max={7200}
                  step={50}
                  value={previewRpm}
                  onChange={(e) => setPreviewRpm(parseInt(e.target.value, 10))}
                  className="w-full accent-amber-400"
                />
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { label: 'Idle', rpm: 900 },
                    { label: 'Cruise', rpm: 2400 },
                    { label: 'Sport', rpm: 4600 },
                    { label: 'Redline', rpm: 6800 },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setPreviewRpm(preset.rpm)}
                      className={`min-h-[32px] rounded-lg text-[11px] font-medium border ${
                        Math.abs(previewRpm - preset.rpm) < 250
                          ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                          : 'bg-slate-800/90 border-white/10 text-slate-300'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Base Reference RPM Calibration */}
              <div className="border-t border-white/10 pt-2.5 flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span className="flex items-center gap-1">
                    <Sliders className="w-3.5 h-3.5 text-sky-400" />
                    Sample Base RPM
                  </span>
                  <span className="font-telemetry text-sky-300 font-semibold">
                    {baseRpm} RPM
                  </span>
                </div>
                <input
                  type="range"
                  min={600}
                  max={4500}
                  step={50}
                  value={baseRpm}
                  onChange={(e) => {
                    const next = parseInt(e.target.value, 10);
                    setBaseRpm(next);
                    if (!staged.isUnsavedImport && activeConfig?.enabled) {
                      onUpdateActiveBaseRpm(next);
                    }
                  }}
                  className="w-full accent-sky-500"
                />
                <p className="text-[10px] text-slate-400 leading-snug">
                  Set lower if the clip sounds too slow at idle, or higher if the clip was recorded at high revs.
                </p>
              </div>
            </div>
          </div>
        ) : (
          !loading && (
            <div className="bg-slate-950/65 border border-dashed border-white/15 rounded-xl p-5 flex flex-col items-center text-center gap-3">
              <FileAudio className="w-8 h-8 text-amber-400" />
              <div>
                <div className="text-sm font-semibold text-white">
                  No Custom Engine Sound Selected
                </div>
                <p className="text-xs text-slate-400 mt-0.5 max-w-xs">
                  Select a looping WAV, MP3, or OGG engine clip from your phone to replace the built-in synth.
                </p>
              </div>
              <button
                type="button"
                onClick={onTriggerFilePicker}
                className="min-h-[42px] px-4 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs flex items-center gap-2"
              >
                <FolderOpen className="w-4 h-4" />
                <span>Choose Audio File (WAV / MP3 / OGG)</span>
              </button>
            </div>
          )
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
          <div className="flex items-center gap-2">
            {activeConfig?.enabled && (
              <button
                type="button"
                onClick={handleRemove}
                disabled={saving}
                className="min-h-[40px] px-3 rounded-xl bg-rose-950/80 border border-rose-500/40 text-rose-200 text-xs font-semibold flex items-center gap-1.5 active:bg-rose-900"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove Sound</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={() => {
                stopPreview();
                onClose();
              }}
              className="min-h-[40px] px-3.5 rounded-xl bg-slate-800 border border-white/15 text-xs font-semibold text-slate-200"
            >
              Cancel
            </button>

            {staged && (
              <button
                type="button"
                disabled={saving || loading}
                onClick={handleAssign}
                className="min-h-[40px] px-4 rounded-xl bg-emerald-600 border border-emerald-400 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                <span>
                  {saving
                    ? 'Saving...'
                    : staged.isUnsavedImport
                    ? 'Assign Engine Sound'
                    : 'Save & Close'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
