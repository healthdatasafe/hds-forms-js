import { useEffect, useId, useState } from 'react';
import { durationToLabel, localizeText } from 'hds-lib';

const TEXT = {
  label: { en: 'Duration', fr: 'Durée', es: 'Duración', it: 'Durata', 'pt-BR': 'Duração' },
  none: { en: 'No duration', fr: 'Sans durée', es: 'Sin duración', it: 'Senza durata', 'pt-BR': 'Sem duração' },
  ongoing: { en: 'Ongoing', fr: 'En cours', es: 'En curso', it: 'In corso', 'pt-BR': 'Em andamento' },
  length: { en: 'Length', fr: 'Longueur', es: 'Duración', it: 'Durata', 'pt-BR': 'Tempo' },
  endTime: { en: 'End time', fr: 'Fin', es: 'Hora de fin', it: 'Ora di fine', 'pt-BR': 'Término' },
  placeholder: { en: 'e.g. 30', fr: 'p. ex. 30', es: 'p. ej. 30', it: 'ad es. 30', 'pt-BR': 'p. ex. 30' },
  unit: { en: 'Unit', fr: 'Unité', es: 'Unidad', it: 'Unità', 'pt-BR': 'Unidade' },
  tooLong: { en: 'Longer than {max}', fr: 'Plus long que {max}', es: 'Más de {max}', it: 'Durata superiore a {max}', 'pt-BR': 'Superior a {max}' },
  endBeforeStart: { en: 'The end must be after the start', fr: 'La fin doit être après le début', es: 'El fin debe ser posterior al inicio', it: "La fine deve essere dopo l'inizio", 'pt-BR': 'O término deve ser depois do início' },
  seconds: { en: 'seconds', fr: 'secondes', es: 'segundos', it: 'secondi', 'pt-BR': 'segundos' },
  minutes: { en: 'minutes', fr: 'minutes', es: 'minutos', it: 'minuti', 'pt-BR': 'minutos' },
  hours: { en: 'hours', fr: 'heures', es: 'horas', it: 'ore', 'pt-BR': 'horas' },
  days: { en: 'days', fr: 'jours', es: 'días', it: 'giorni', 'pt-BR': 'dias' },
  months: { en: 'months', fr: 'mois', es: 'meses', it: 'mesi', 'pt-BR': 'meses' },
  years: { en: 'years', fr: 'ans', es: 'años', it: 'anni', 'pt-BR': 'anos' }
};
const tx = (k: keyof typeof TEXT) => localizeText(TEXT[k]) ?? TEXT[k].en;

/** Pryv-native duration: positive seconds = span, `0` = no duration (point-in-time), `null` = ongoing/unbounded. */
export type EventDuration = number | null;

/** Internal UI mode for picking the duration. The output (`value`) is the resolved EventDuration only. */
export type DurationMode = 'none' | 'ongoing' | 'length' | 'endTime';

export interface EventDurationInputProps {
  /** Resolved duration. Pass `undefined` to mean "user has not chosen yet" (initial state). */
  value: EventDuration | undefined;
  /** Fires with the resolved duration. Does not fire while the user is mid-input with an invalid value. */
  onChange: (duration: EventDuration | undefined) => void;
  /**
   * Anchor for the End time mode (Unix seconds). End must be strictly greater. Defaults to `now` at
   * change-time when omitted. Pass the form's `event.time` so the two pickers stay coherent.
   */
  eventTime?: number;
  /**
   * When true, hide the "No duration" mode (item declares a duration is required).
   * Maps to `itemDef.duration.mandatory`.
   */
  mandatory?: boolean;
  /**
   * When false, hide the "Ongoing" mode (item declares a duration must be a finite number).
   * Maps to `itemDef.duration.canBeNull`. Defaults to true.
   */
  allowNull?: boolean;
  /**
   * Maximum allowed duration in seconds. Lengths exceeding this emit `undefined` and show an inline error.
   * Maps to `itemDef.duration.maxSeconds`.
   */
  maxSeconds?: number;
  /** Visible label, default "Duration" in the current language. */
  label?: string;
  className?: string;
}

interface UnitOption { value: 'seconds' | 'minutes' | 'hours' | 'days' | 'months' | 'years'; seconds: number }

const UNIT_OPTIONS: UnitOption[] = [
  { value: 'seconds', seconds: 1 },
  { value: 'minutes', seconds: 60 },
  { value: 'hours', seconds: 3600 },
  { value: 'days', seconds: 86400 },
  { value: 'months', seconds: 2592000 }, // 30 days nominal
  { value: 'years', seconds: 31557600 } // 365.25 days nominal
];

const inputClass = 'rounded-lg border border-[color:var(--hds-input,#848c97)] bg-white p-2 text-sm text-gray-900 focus:border-primary-500 focus:ring-primary-500 dark:bg-gray-800 dark:text-white';
const labelClass = 'mb-1 block text-xs font-medium text-gray-600 dark:text-gray-400';

function pad (n: number): string { return n < 10 ? '0' + n : String(n); }

function toDatetimeLocal (d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Pick the largest whole unit that divides `seconds` exactly, falling back to seconds. */
function decomposeLength (seconds: number): { num: number; unit: string } {
  for (let i = UNIT_OPTIONS.length - 1; i >= 0; i--) {
    const u = UNIT_OPTIONS[i];
    if (seconds >= u.seconds && seconds % u.seconds === 0) {
      return { num: seconds / u.seconds, unit: u.value };
    }
  }
  return { num: seconds, unit: 'seconds' };
}

/** Derive the initial mode from a value passed in by the parent, respecting visibility constraints. */
function modeFromValue (value: EventDuration | undefined, mandatory: boolean, allowNull: boolean): DurationMode {
  if (value === null) return allowNull ? 'ongoing' : 'length';
  if (typeof value === 'number' && value > 0) return 'length';
  // value is undefined or 0
  if (mandatory) return allowNull ? 'ongoing' : 'length';
  return 'none';
}

/**
 * Four-mode duration picker for a Pryv event:
 *   No duration → emits 0
 *   Ongoing     → emits null
 *   Length      → number + unit (seconds…years), emits seconds
 *   End time    → datetime-local, emits (end - eventTime) seconds; invalid if end ≤ eventTime
 */
export function EventDurationInput ({
  value,
  onChange,
  eventTime,
  mandatory = false,
  allowNull = true,
  maxSeconds,
  label = tx('label'),
  className
}: EventDurationInputProps) {
  const labelId = useId();
  const [mode, setMode] = useState<DurationMode>(() => modeFromValue(value, mandatory, allowNull));
  // a required duration that may be ongoing starts on Ongoing: say so to the host, which otherwise holds no value
  useEffect(() => {
    if (value === undefined && mode === 'ongoing') onChange(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount: the starting mode's value
  }, []);
  const [length, setLength] = useState<{ num: string; unit: string }>(() => {
    if (typeof value === 'number' && value > 0) {
      const d = decomposeLength(value);
      return { num: String(d.num), unit: d.unit };
    }
    return { num: '', unit: 'minutes' };
  });
  const [endStr, setEndStr] = useState<string>(() => {
    if (typeof value === 'number' && value > 0 && eventTime != null) {
      return toDatetimeLocal(new Date((eventTime + value) * 1000));
    }
    return '';
  });
  const [tooLong, setTooLong] = useState(false);

  // Mode is internal UI state — the parent only sees the resolved value.
  // To reset the picker (e.g. when the form's underlying item changes), pass a stable `key={…}` from the parent.

  function emitForMode (nextMode: DurationMode, nextLength = length, nextEnd = endStr) {
    if (nextMode === 'none') { setTooLong(false); return onChange(0); }
    if (nextMode === 'ongoing') { setTooLong(false); return onChange(null); }
    if (nextMode === 'length') {
      const n = parseFloat(nextLength.num);
      const u = UNIT_OPTIONS.find(o => o.value === nextLength.unit);
      if (!Number.isFinite(n) || n <= 0 || !u) { setTooLong(false); return onChange(undefined); }
      const sec = Math.round(n * u.seconds);
      if (maxSeconds != null && sec > maxSeconds) { setTooLong(true); return onChange(undefined); }
      setTooLong(false);
      return onChange(sec);
    }
    // endTime
    const endSec = Math.floor(new Date(nextEnd).getTime() / 1000);
    // emitForMode runs from event handlers only (a pick, a typed length or end), never during a render
    // eslint-disable-next-line react-hooks/purity
    const startSec = eventTime ?? Math.floor(Date.now() / 1000);
    if (!Number.isFinite(endSec) || endSec <= startSec) { setTooLong(false); return onChange(undefined); }
    const sec = endSec - startSec;
    if (maxSeconds != null && sec > maxSeconds) { setTooLong(true); return onChange(undefined); }
    setTooLong(false);
    return onChange(sec);
  }

  function pickMode (next: DurationMode) {
    setMode(next);
    emitForMode(next);
  }

  const lengthLabel = (mode === 'length' && typeof value === 'number' && value > 0)
    ? safeDurationLabel(value)
    : null;
  const endLabel = (mode === 'endTime' && typeof value === 'number' && value > 0)
    ? safeDurationLabel(value)
    : null;
  const endInvalid = mode === 'endTime' && endStr !== '' && value === undefined && !tooLong;
  const maxLabel = maxSeconds != null ? safeDurationLabel(maxSeconds) : null;

  const radio = (m: DurationMode, text: string) => (
    <label className='flex cursor-pointer items-center gap-1 select-none'>
      <input
        type='radio'
        checked={mode === m}
        onChange={() => pickMode(m)}
        className='h-3.5 w-3.5 border-[color:var(--hds-input,#848c97)] text-primary-600 focus:ring-primary-500 dark:bg-gray-700'
      />
      <span className='text-xs text-gray-700 dark:text-gray-300'>{text}</span>
    </label>
  );

  // the whole picker is one group named by its label (no single control to tie a <label> to)
  return (
    <div role='group' aria-labelledby={labelId} className={className}>
      <span id={labelId} className={labelClass}>{label}</span>
      <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
        {!mandatory && radio('none', tx('none'))}
        {allowNull && radio('ongoing', tx('ongoing'))}
        {radio('length', tx('length'))}
        {radio('endTime', tx('endTime'))}
      </div>
      {mode === 'length' && (
        <div className='mt-2 flex items-center gap-2'>
          <input
            type='number'
            min='0'
            step='any'
            value={length.num}
            onChange={e => {
              const next = { ...length, num: e.target.value };
              setLength(next);
              emitForMode('length', next);
            }}
            placeholder={tx('placeholder')}
            aria-label={tx('length')}
            className={`${inputClass} w-24`}
          />
          <select
            value={length.unit}
            onChange={e => {
              const next = { ...length, unit: e.target.value };
              setLength(next);
              emitForMode('length', next);
            }}
            aria-label={tx('unit')}
            className={`${inputClass} pr-8`}
          >
            {UNIT_OPTIONS.map(u => (
              <option key={u.value} value={u.value}>{tx(u.value)}</option>
            ))}
          </select>
          {lengthLabel && <span className='text-xs text-gray-500 dark:text-gray-400'>= {lengthLabel}</span>}
          {tooLong && maxLabel && (
            <span className='text-xs text-red-600 dark:text-red-300'>{tx('tooLong').replace('{max}', maxLabel)}</span>
          )}
        </div>
      )}
      {mode === 'endTime' && (
        <div className='mt-2 flex items-center gap-2'>
          <input
            type='datetime-local'
            value={endStr}
            onChange={e => {
              setEndStr(e.target.value);
              emitForMode('endTime', length, e.target.value);
            }}
            aria-label={tx('endTime')}
            className={inputClass}
          />
          {endLabel && <span className='text-xs text-gray-500 dark:text-gray-400'>= {endLabel}</span>}
          {endInvalid && (
            <span className='text-xs text-red-600 dark:text-red-300'>{tx('endBeforeStart')}</span>
          )}
          {tooLong && maxLabel && (
            <span className='text-xs text-red-600 dark:text-red-300'>{tx('tooLong').replace('{max}', maxLabel)}</span>
          )}
        </div>
      )}
    </div>
  );
}

function safeDurationLabel (sec: number): string | null {
  try { return durationToLabel(sec); } catch { return null; }
}
