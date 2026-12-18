import { useState, useEffect, useMemo } from 'react';
import { getHDSModel, localizeText } from 'hds-lib';
import type { FieldProps } from '../../types';
import { readPreferredMethod, initialConvertibleMethod, isKnownMethod, observationLabel, canonicalObservation, offeredOptions } from '../../schema/convertibleMethod';
import { InfoIcon } from './FieldLabel';
import { StampGridPicker } from '../StampGridPicker';
import { isRepresentationAvailable } from '../representationAvailability';
import { FORM_TEXTS as T } from '../formTexts';
import { registry } from 'hds-feminine-cycle-ui';
import { NotationPicker } from '../NotationPicker';
import { buildNotation, candidateOf, recordOf, storedAnnotations, withAnnotations, type AnnotationPicks, type NotationModel } from '../../schema/methodNotation';
import { resolve, selectionOf, type Selection } from '../../schema/notationFacets';

/**
 * The notation rows for one stored mucus code (plan 134). The partial picks live here; a complete record (code and
 * required annotations, plan 131 frequency) calls `onPick(code, annotations)`, an incomplete or cleared one
 * `onPick(undefined)`.
 */
function ConvertibleNotation ({ model, current, stored, disabled, onPick }: { model: NotationModel; current: any; stored: any; disabled?: boolean; onPick: (code: string | undefined, annotations?: AnnotationPicks) => void }) {
  const [selection, setSelection] = useState<Selection>(() => {
    const c = current != null ? candidateOf(model, String(current), undefined) : null;
    return c ? selectionOf(c, model.rows) : {};
  });
  // the annotations the record carried when opened: kept on a `notFor` code ("0 X3")
  const [kept] = useState<AnnotationPicks>(() => storedAnnotations(model, stored));
  const [annotations, setAnnotations] = useState<AnnotationPicks>(kept);
  const pick = (next: Selection, nextAnnotations: AnnotationPicks) => {
    setSelection(next);
    setAnnotations(nextAnnotations);
    const resolved = resolve(model.candidates, model.rows, next);
    const record = recordOf(model, resolved, nextAnnotations, kept);
    if (record.valid) onPick(resolved!.payload.mucus, record.annotations);
    else onPick(undefined);
  };
  return (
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
}

interface ConverterEngine {
  key: string;
  version: string;
  models: string; // itemKey for the converter (e.g. 'cervical-fluid', 'mood')
}

interface ConvertibleFieldProps extends FieldProps {
  /** converter-engine block from the itemDef */
  converterEngine?: ConverterEngine;
  /** HDS item key (e.g. `body-vulva-mucus-inspect`): its `preferred-input-<itemKey>` setting is read first. */
  itemKey?: string;
  /** The method the field opens in and keeps, over the person's own (a value corrected in the method it was read in). */
  inputMethod?: string;
}

/**
 * Field component for convertible items (euclidian-distance converter engine).
 *
 * Option B: Method picker → observation selector, with _raw (dimension stops) as fallback.
 * - If the person's method is set (`preferred-input-<itemKey>`, then the converter-model form
 *   `preferred-input-<models>`), pre-selects that method and hides the method picker. It wins
 *   over the method a stored value was recorded in: that one is shown as a "recorded as" note,
 *   and the stored observation is highlighted in her method's words (closest match).
 * - Otherwise shows a method dropdown (pre-selected on the recorded method), then the method's
 *   observation options.
 * - Selecting an observation calls convertMethodToEvent to produce the vector + source block.
 * - "_raw" virtual method shows dimension stop selectors.
 */
export function Convertible ({ label, description, value, onChange, converterEngine, required, disabled, itemKey: hdsItemKey, inputMethod }: ConvertibleFieldProps) {
  const [engine, setEngine] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [selectedMethod, setSelectedMethod] = useState<string>('');

  const itemKey = converterEngine?.models;
  const source = value?.source;
  const vectors = value?.vectors;
  const preferredMethod = useMemo(() => readPreferredMethod(hdsItemKey, itemKey), [hdsItemKey, itemKey]);

  // Load converter engine
  useEffect(() => {
    if (!itemKey) return; // nothing to load: not loading (below)
    (async () => {
      try {
        const model = getHDSModel();
        const eng = await model.converters.ensureEngine(itemKey);
        setEngine(eng);
        // Her method first; the recorded method only when she has none (B-2026-10-26-10).
        setSelectedMethod(initialConvertibleMethod({ fixed: inputMethod, preferred: preferredMethod, sourceKey: source?.key, methodIds: eng.methodIds }));
      } catch (e) {
        console.error('Failed to load converter engine:', e);
      }
      setLoading(false);
    })();
  }, [itemKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Available methods (including _raw which is now "HDS Native")
  const methods = useMemo(() => {
    if (!engine) return [];
    const allMethods = [...engine.methodIds];
    // Add _raw if not already in methodIds (it's auto-generated, not in the pack)
    if (!allMethods.includes('_raw')) allMethods.push('_raw');
    return allMethods.map((m: string) => {
      const def = engine.getMethodDef(m);
      return {
        id: m,
        name: def?.name ? (localizeText(def.name) || m) : m,
      };
    });
  }, [engine]);

  // Method selector hidden when the host or her setting names the method (known to the engine) — show its name instead
  const hideMethodSelector = !!engine && (isKnownMethod(inputMethod, engine.methodIds) || isKnownMethod(preferredMethod, engine.methodIds));

  // Get components (observation options) for the selected method
  const methodDef = selectedMethod && engine ? engine.getMethodDef(selectedMethod) : null;
  const components = methodDef?.components || [];
  const isSingleComponent = components.length === 1;

  // Handle observation selection; `annotations` (notation methods) go to `source.annotations`.
  async function handleObservationSelect (observation: any, annotations?: AnnotationPicks) {
    if (!itemKey || !selectedMethod) return;
    try {
      const model = getHDSModel();
      const event = await model.converters.convertMethodToEvent(itemKey, selectedMethod, observation);
      onChange(withAnnotations(event.content, annotations));
    } catch (e) {
      console.error('Conversion error:', e);
    }
  }

  // Handle _raw dimension changes
  function handleRawDimChange (dim: string, newVal: number) {
    const newVectors = { ...(vectors || {}), [dim]: newVal };
    onChange({ vectors: newVectors });
  }

  // The stored observation, in the selected method's words: as recorded when the methods match,
  // else the closest observation of the selected method (what the diary shows). Display only:
  // an untouched field keeps the stored value as recorded.
  const currentObservation = useMemo(() => {
    if (source && source.key === selectedMethod) return canonicalObservation(engine?.getMethodDef(selectedMethod), source.sourceData);
    if (!engine || !selectedMethod || selectedMethod === '_raw' || !vectors || typeof vectors !== 'object') return undefined;
    try {
      return engine.fromVector(selectedMethod, vectors)?.data;
    } catch {
      return undefined;
    }
  }, [engine, selectedMethod, source, vectors]);
  const recordedElsewhere = !!source?.key && source.key !== selectedMethod;

  if (loading && itemKey) {
    return (
      <div>
        <label className='mb-1 block text-sm font-medium text-gray-900 dark:text-white'>
          {label}{required && <span className='text-red-600 dark:text-red-300'> *</span>}
        </label>
        {description && <p className='mb-2 text-sm text-gray-500 dark:text-gray-400'>{description}</p>}
        <p className='text-sm text-gray-400'>{localizeText(T.loadingConverter)}</p>
      </div>
    );
  }

  if (!engine) {
    return (
      <div>
        <label className='mb-1 block text-sm font-medium text-gray-900 dark:text-white'>
          {label}{required && <span className='text-red-600 dark:text-red-300'> *</span>}
        </label>
        {description && <p className='mb-2 text-sm text-gray-500 dark:text-gray-400'>{description}</p>}
        <p className='text-sm text-red-600 dark:text-red-300'>{localizeText(T.converterUnavailable)}</p>
      </div>
    );
  }

  return (
    <div>
      <label className='mb-1 block text-sm font-medium text-gray-900 dark:text-white'>
        {label}{required && <span className='text-red-600 dark:text-red-300'> *</span>}
      </label>
      {description && <p className='mb-2 text-sm text-gray-500 dark:text-gray-400'>{description}</p>}

      {/* Method selector (hidden when converter-default is set — show label instead) */}
      {!hideMethodSelector
        ? (
          <div className='mb-3'>
            <label className='mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400'>{localizeText(T.inputMethod)}</label>
            <select
              value={selectedMethod}
              onChange={e => { setSelectedMethod(e.target.value); onChange(undefined); }}
              disabled={disabled}
              aria-label={localizeText(T.inputMethod)}
              className='block w-full rounded-lg border border-[color:var(--hds-input,#848c97)] bg-white p-2 text-sm text-gray-900 focus:border-primary-500 focus:ring-primary-500 dark:bg-gray-700 dark:text-white'
            >
              <option value=''>{localizeText(T.selectMethod)}</option>
              {methods.map((m: any) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </div>
          )
        : selectedMethod && (
          <p className='mb-3 text-xs font-medium text-gray-500 dark:text-gray-400'>
            {methods.find((m: any) => m.id === selectedMethod)?.name || selectedMethod}
          </p>
        )}

      {/* Observation selector for the chosen method — visual stamp grid when
          the method has a registered cycle representation; dropdown otherwise. */}
      {selectedMethod && selectedMethod !== '_raw' && components.length > 0 && (
        <div className='space-y-3'>
          {components.map((comp: any) => {
            const compLabel = comp.label ? (localizeText(comp.label) || comp.field) : comp.field;
            const currentVal = isSingleComponent
              ? currentObservation
              : (typeof currentObservation === 'object' ? currentObservation?.[comp.field] : undefined);
            // Stamp grid only for the mucus component of cervical-fluid representations.
            const useStampGrid = isSingleComponent &&
              comp.field === 'mucus' &&
              isRepresentationAvailable(selectedMethod);
            const shownOptions = offeredOptions(comp.options, currentVal);
            // The method's notation rows (plan 134) replace the stamp grid when the model carries a `notation`.
            const rep = useStampGrid ? registry.get(selectedMethod) : undefined;
            const mucusItem = rep?.spec.consumes.find(c => c.role === 'mucus')?.itemKey;
            const notationModel = rep && mucusItem
              ? buildNotation({ methodDef, rep, itemKeys: [mucusItem], current: currentVal })
              : null;

            const setValue = (val: any) => {
              if (isSingleComponent) {
                handleObservationSelect(val);
              } else {
                const obs = typeof currentObservation === 'object' ? { ...currentObservation } : {};
                obs[comp.field] = val;
                handleObservationSelect(obs);
              }
            };

            return (
              <div key={comp.field}>
                {!isSingleComponent && (
                  <label className='mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400'>{compLabel}</label>
                )}
                {notationModel
                  ? (
                    <ConvertibleNotation
                      key={selectedMethod}
                      model={notationModel}
                      current={currentVal}
                      stored={value}
                      disabled={disabled}
                      onPick={(code, annotations) => code != null ? handleObservationSelect(code, annotations) : onChange(undefined)}
                    />
                    )
                  : useStampGrid
                    ? (
                      <StampGridPicker
                        representationId={selectedMethod}
                        options={shownOptions}
                        value={currentVal}
                        disabled={disabled}
                        onChange={setValue}
                      />
                      )
                    : (
                      <select
                        value={currentVal ?? ''}
                        disabled={disabled}
                        aria-label={isSingleComponent ? label : compLabel}
                        onChange={e => {
                          const raw = e.target.value;
                          // Parse back to original type (number or string)
                          const opt = comp.options.find((o: any) => String(o.value) === raw);
                          const val = opt ? opt.value : raw;
                          setValue(val);
                        }}
                        className='block w-full rounded-lg border border-[color:var(--hds-input,#848c97)] bg-white p-2 text-sm text-gray-900 focus:border-primary-500 focus:ring-primary-500 dark:bg-gray-700 dark:text-white'
                      >
                        <option value=''>--</option>
                        {shownOptions.map((opt: any) => {
                          const optLabel = opt.label ? (localizeText(opt.label) || String(opt.value)) : String(opt.value);
                          return <option key={String(opt.value)} value={String(opt.value)}>{optLabel}</option>;
                        })}
                      </select>
                      )}
              </div>
            );
          })}
        </div>
      )}

      {/* _raw method: dimension stop dropdowns */}
      {selectedMethod === '_raw' && engine.dimensions && (
        <div className='space-y-3'>
          {engine.dimensionNames.map((dim: string) => {
            const dimDef = engine.dimensions[dim];
            if (!dimDef?.stops) return null;
            const dimLabel = dimDef.label ? (localizeText(dimDef.label) || dim) : dim;
            const currentDimVal = vectors?.[dim];

            const dimDesc = dimDef.description ? (localizeText(dimDef.description) || undefined) : undefined;

            return (
              <div key={dim}>
                <div className='mb-1 flex items-center'>
                  <label className='text-xs font-medium text-gray-500 dark:text-gray-400'>{dimLabel}</label>
                  {dimDesc && <InfoIcon description={dimDesc} />}
                </div>
                <select
                  value={currentDimVal ?? ''}
                  disabled={disabled}
                  aria-label={dimLabel}
                  onChange={e => handleRawDimChange(dim, parseFloat(e.target.value))}
                  className='block w-full rounded-lg border border-[color:var(--hds-input,#848c97)] bg-white p-2 text-sm text-gray-900 focus:border-primary-500 focus:ring-primary-500 dark:bg-gray-700 dark:text-white'
                >
                  <option value=''>--</option>
                  {dimDef.stops.map((stop: any) => {
                    const stopLabel = stop.label ? (localizeText(stop.label) || String(stop.value)) : String(stop.value);
                    return <option key={stop.value} value={stop.value}>{stopLabel}</option>;
                  })}
                </select>
              </div>
            );
          })}
        </div>
      )}

      {/* Where the stored value comes from; "recorded as" when it was recorded in another method */}
      {source && (
        <div className='mt-2 rounded bg-gray-100 px-2 py-1 text-xs text-gray-600 dark:bg-gray-800 dark:text-gray-300'>
          {localizeText(recordedElsewhere ? T.recordedAs : T.source)}: <span className='font-medium'>{observationLabel(engine.getMethodDef(source.key), source.sourceData)}</span>{' '}
          <span>({localizeText(engine.getMethodDef(source.key)?.name) || source.key})</span>
        </div>
      )}
    </div>
  );
}
