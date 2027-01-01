import { AlertTriangle, Crosshair, Loader2, ShieldAlert, SlidersHorizontal } from 'lucide-react';
import type { AutoTuneResult, MissionBriefing } from '../lib/physics';

interface MissionDirectorPanelProps {
  briefing: MissionBriefing | null;
  autoTuneResult: AutoTuneResult | null;
  loadingBriefing: boolean;
  loadingAutoTune: boolean;
  error: string | null;
  onRequestBriefing: () => void;
  onRequestAutoTune: () => void;
}

export function MissionDirectorPanel({
  briefing,
  autoTuneResult,
  loadingBriefing,
  loadingAutoTune,
  error,
  onRequestBriefing,
  onRequestAutoTune,
}: MissionDirectorPanelProps) {
  const threatColor =
    briefing?.threatLevel === 'Critical'
      ? 'text-red-400'
      : briefing?.threatLevel === 'Elevated'
        ? 'text-amber-400'
        : 'text-emerald-400';

  const threatGlyph =
    briefing?.threatLevel === 'Critical'
      ? '✖'
      : briefing?.threatLevel === 'Elevated'
        ? '▲'
        : '●';

  return (
    <section
      id="ai-briefing"
      className="border-t border-slate-800 bg-[#0B0F17] px-5 py-5 lg:px-6"
    >
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <h2 className="text-base font-semibold tracking-tight text-slate-100">
            Gemini AI Mission Director
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Live telemetry synthesis and safe thermal optimization powered by Gemini 3.5 Flash Lite (gemini-3.5-flash-lite) · Created by Deepak Sharma, Yamuna Nagar, Haryana
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onRequestAutoTune}
            disabled={loadingAutoTune || loadingBriefing}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-slate-700 bg-[#111827] px-4 text-xs font-medium text-slate-100 transition-colors hover:border-amber-500/70 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {loadingAutoTune ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
            ) : (
              <SlidersHorizontal className="h-3.5 w-3.5 text-amber-400" />
            )}
            <span>{loadingAutoTune ? 'Tuning lens...' : 'AI Auto-Tune'}</span>
          </button>

          <button
            type="button"
            onClick={onRequestBriefing}
            disabled={loadingBriefing}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-amber-500 px-4 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {loadingBriefing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Crosshair className="h-3.5 w-3.5" />
            )}
            <span>
              {loadingBriefing
                ? 'Analyzing telemetry...'
                : 'Ask Gemini AI Mission Director'}
            </span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2.5 border border-red-500/35 bg-red-950/30 px-4 py-3 text-xs text-red-200 rounded-md"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <p className="leading-relaxed">{error}</p>
        </div>
      )}

      {autoTuneResult && (
        <div className="mt-4 flex flex-col gap-1.5 border border-amber-500/25 bg-amber-500/[0.05] px-4 py-3 rounded-md sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs leading-relaxed text-slate-200">
            <span className="font-semibold text-amber-300">Auto-Tune Applied:</span>{' '}
            {autoTuneResult.rationale}
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] text-amber-200 tabular-nums whitespace-nowrap shrink-0">
            <span>{autoTuneResult.diameterM} m</span>
            <span aria-hidden="true" className="text-amber-500/50">·</span>
            <span>{autoTuneResult.focusPercent}% focus</span>
            <span aria-hidden="true" className="text-amber-500/50">·</span>
            <span>{autoTuneResult.estimatedTempC.toFixed(0)} °C</span>
          </div>
        </div>
      )}

      {!briefing && !loadingBriefing && !error && (
        <div className="mt-4 border-t border-slate-800/80 pt-4 text-sm text-slate-400">
          Request a briefing to evaluate current debris proximity to INSAT-Weather, NavIC-GPS, and Global-Comms, verify thermal safety relative to the 2550 °C threshold, and receive step-by-step tactical lens guidance.
        </div>
      )}

      {loadingBriefing && !briefing && (
        <div className="mt-4 grid gap-6 border-t border-slate-800/80 pt-4 md:grid-cols-3">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="space-y-2 animate-pulse">
              <div className="h-3 w-40 rounded bg-slate-800" />
              <div className="h-3 w-full rounded bg-slate-800/70" />
              <div className="h-3 w-4/5 rounded bg-slate-800/70" />
            </div>
          ))}
        </div>
      )}

      {briefing && (
        <div className="mt-5 border-t border-slate-800/80 pt-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className={`font-mono font-medium ${threatColor}`}>
              {threatGlyph} Threat level: {briefing.threatLevel}
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="text-slate-300">{briefing.summaryLine}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="font-mono text-slate-500">
              {briefing.modelUsed}
            </span>
          </div>

          <div className="mt-5 grid gap-6 md:grid-cols-3 md:gap-0 md:divide-x md:divide-slate-800">
            <article className="md:pr-6">
              <h3 className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-200">
                <ShieldAlert className="h-3.5 w-3.5 text-sky-400" />
                <span>01. Humanitarian Satellite Protection</span>
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                {briefing.satelliteProtection}
              </p>
            </article>

            <article className="md:px-6">
              <h3 className="text-xs font-semibold tracking-wide text-slate-200">
                02. Thermal Optimization Advice
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                {briefing.thermalOptimization}
              </p>
            </article>

            <article className="md:pl-6">
              <h3 className="text-xs font-semibold tracking-wide text-slate-200">
                03. Tactical Next Steps
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                {briefing.tacticalNextSteps}
              </p>
            </article>
          </div>
        </div>
      )}
    </section>
  );
}
