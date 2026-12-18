import { useEffect, useMemo, useRef, useState } from 'react';
import { getHDSModel, localizeText } from 'hds-lib';
import { FORM_TEXTS } from './formTexts';
import { registry, bleedingBandOf } from 'hds-feminine-cycle-ui';
import { NotationPicker } from './NotationPicker';
import { canonicalObservation } from '../schema/convertibleMethod';
import { buildNotation, itemValuesOf, candidateOf, recordOf, storedAnnotations, withAnnotations, type AnnotationPicks, type NotationModel, type BleedingEntryLike } from '../schema/methodNotation';
import { resolve, selectionOf, type Selection } from '../schema/notationFacets';
import { NOTATION_CONVERTER as CONVERTER, type MethodNotation } from './useMethodNotation';

export interface NotationState {
  /** Nothing picked. */
  empty: boolean;
  /** The picks resolve to exactly one record, with its required annotations (Creighton frequency). */
  valid: boolean;
  /** The record as written, e.g. "L 6C X2". */
  text?: string;
}

export interface MethodNotationPickerProps {
  /** From `useMethodNotation`, status 'ready'. */
  notation: MethodNotation;
  /** Form values by item key, HDSFormField shapes. Seeds the picks (edit, prefill). */
  values: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>, state: NotationState) => void;
  /** hds-feminine-cycle-ui `ComposeOptions['dayContext']`. */
  dayContext?: { isPeak?: boolean; peakCount?: number; inPeriod?: boolean };
  disabled?: boolean;
}

/** The option of the item marked `unspecified: true` with this value (data-model 4.58.0: bleeding 0.5), if any. */
function unspecifiedOptionOf (itemKey: string, value: number): any {
  try {
    const options = getHDSModel().itemsDefs?.forKey(itemKey, false)?.data?.options;
    return Array.isArray(options) ? options.find((o: any) => o.unspecified === true && o.value === value) : undefined;
  } catch { return undefined; }
}

/** The stored record in `values`: its mucus code in the method, its bleeding letter. */
function storedRecord (model: NotationModel, methodDef: any, engine: any, values: Record<string, unknown>): { mucus?: string; bleeding?: string } {
  const out: { mucus?: string; bleeding?: string } = {};
  const content: any = model.mucusItemKey ? values[model.mucusItemKey] : undefined;
  if (content?.source?.key === model.methodId) {
    out.mucus = String(canonicalObservation(methodDef, content.source.sourceData));
  } else if (content?.vectors && engine) {
    try { const d = engine.fromVector(model.methodId, content.vectors)?.data; if (d != null) out.mucus = String(d); } catch { /* none */ }
  }
  const entries: BleedingEntryLike[] = [];
  for (const c of model.candidates) if (c.payload.bleeding && !entries.includes(c.payload.bleeding)) entries.push(c.payload.bleeding);
  for (const e of entries) {
    const v = values[e.itemKey];
    if (e.value == null || typeof v !== 'number' || v <= 0) continue;
    // Bleeding of unstated amount has no letter: shown as recorded by its label, nothing picked.
    const unstated = unspecifiedOptionOf(e.itemKey, v);
    if (unstated) { out.bleeding = localizeText(unstated.label) || String(v); break; }
    if (bleedingBandOf(v) === e.band) { out.bleeding = e.code; break; }
  }
  if (!out.bleeding) out.bleeding = entries.find(e => e.value == null && values[e.itemKey] != null && values[e.itemKey] !== false)?.code;
  return out;
}

/**
 * The person's charting method's notation picker for several items at once (mucus and bleeding). The partial picks
 * are kept here; `values` only seeds them. Every `onChange` patch has one entry per key of `notation.writes`, all
 * `undefined` while the picks are incomplete, so a host that saves only non-null values never saves a partial record.
 */
export function MethodNotationPicker ({ notation, values, onChange, dayContext, disabled }: MethodNotationPickerProps) {
  const [engine, setEngine] = useState<any>(null);
  useEffect(() => {
    getHDSModel().converters.ensureEngine(CONVERTER).then(setEngine).catch(() => setEngine(false));
  }, []);

  // `engine` false: unavailable; the stored mucus then seeds only when recorded in the method.
  const seed = useMemo(() => notation.model && engine !== null ? storedRecord(notation.model, notation.methodDef, engine, values) : null,
    [notation.model, engine]); // eslint-disable-line react-hooks/exhaustive-deps
  const model = useMemo(() => notation.model
    ? buildNotation({ methodDef: notation.methodDef, rep: registry.get(notation.model.methodId), itemKeys: notation.covers.length ? notation.covers : notation.writes, current: seed?.mucus, dayContext }) ?? notation.model
    : null, [notation, seed, dayContext]);

  const [selection, setSelection] = useState<Selection | null>(null);
  const [annotations, setAnnotations] = useState<AnnotationPicks>({});
  // the annotations the record carried when opened: kept on a `notFor` code ("0 X3" read by the Reader)
  const [kept, setKept] = useState<AnnotationPicks>({});
  // A stored record the picker does not offer (B-2026-11-23-10: H or M bleeding with a mucus code, saved before the
  // picker): shown as recorded, nothing picked, so she sees it and picks again.
  const [recorded, setRecorded] = useState<string | null>(null);
  // seeded once, while rendering, as soon as the engine and the stored record are known (`selection` is then set)
  if (selection == null && model && seed) {
    const c = candidateOf(model, seed.mucus, seed.bleeding);
    setSelection(c ? selectionOf(c, model.rows) : {});
    if (c?.payload.mucus != null && model.mucusItemKey) {
      const stored = storedAnnotations(model, values[model.mucusItemKey]);
      setAnnotations(stored);
      setKept(stored);
    }
    if (!c && (seed.mucus != null || seed.bleeding != null)) {
      const stored = seed.mucus != null && model.mucusItemKey ? storedAnnotations(model, values[model.mucusItemKey]) : {};
      setRecorded([seed.bleeding, seed.mucus, ...model.annotations.map(a => stored[a.id])].filter(Boolean).join(' '));
    }
  }

  const seq = useRef(0);
  async function pick (next: Selection, nextAnnotations: AnnotationPicks) {
    if (!model) return;
    setSelection(next);
    setAnnotations(nextAnnotations);
    const resolved = resolve(model.candidates, model.rows, next);
    const record = recordOf(model, resolved, nextAnnotations, kept);
    const state: NotationState = {
      empty: Object.keys(next).length === 0 && Object.keys(nextAnnotations).length === 0,
      valid: record.valid,
      text: record.valid ? record.text : undefined
    };
    const { mucus, items } = itemValuesOf(model, record.valid ? resolved!.payload : null);
    const patch: Record<string, unknown> = { ...items };
    const n = ++seq.current;
    if (mucus != null && model.mucusItemKey) {
      try {
        const event = await getHDSModel().converters.convertMethodToEvent(CONVERTER, model.methodId, mucus);
        patch[model.mucusItemKey] = withAnnotations(event.content, record.annotations);
      } catch (e) {
        console.error('Conversion error:', e);
        for (const k of Object.keys(patch)) patch[k] = undefined;
        state.valid = false;
      }
    }
    if (n === seq.current) onChange(patch, state);
  }

  if (!model || selection == null) return null;
  const picker = (
    <NotationPicker
      model={model}
      selection={selection}
      onSelectionChange={s => pick(s, annotations)}
      annotations={annotations}
      onAnnotationsChange={a => pick(selection, a)}
      keptAnnotations={kept}
      disabled={disabled}
    />
  );
  if (!recorded || Object.keys(selection).length > 0) return picker;
  return (
    <>
      <p data-hds-notation-recorded={recorded} className='mb-2 text-sm text-gray-700 dark:text-gray-300'>
        {localizeText(FORM_TEXTS.recordedAs)}: <span className='font-medium'>{recorded}</span>
      </p>
      {picker}
    </>
  );
}
