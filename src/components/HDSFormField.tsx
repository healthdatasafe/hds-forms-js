import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { localizeText, HDSSettings, HDSProfile, getHDSModel, appTemplates } from 'hds-lib';
import type { ItemData } from '../schema/schemas';
import { ageInYears, plausibilityText, plausibilityWarnings } from '../schema/plausibility';
import { mergeSliderLabels } from './sliderLabels';
import { Checkbox } from './fields/Checkbox';
import { DateInput } from './fields/DateInput';
import { PartialDateInput } from './fields/PartialDateInput';
import { acceptsPartialDate } from './fields/partialDate';
import { TextInput } from './fields/TextInput';
import { NumberInput } from './fields/NumberInput';
import { Select } from './fields/Select';
import { MultiSelect } from './fields/MultiSelect';
import { Composite } from './fields/Composite';
import { eventTypeObjectSchema } from './fields/allOrNothing';
import { DatasetSearch } from './fields/DatasetSearch';
import type { ItemPin } from '../schema/itemPin';
import { ratioGenericFieldValue } from '../schema/ratioGeneric';
import { Convertible } from './fields/Convertible';
import { Slider } from './fields/Slider';

const NOT_EDITABLE_HERE = { en: 'Not editable here: add it as a document.', fr: 'Non modifiable ici : ajoutez-le comme document.', es: 'No se puede modificar aquí: añádalo como documento.', it: 'Non modificabile qui: lo aggiunga come documento.', 'pt-BR': 'Não editável aqui: adicione como documento.' };
const NOT_EDITABLE = { en: 'Not editable here.', fr: 'Non modifiable ici.', es: 'No se puede modificar aquí.', it: 'Non modificabile qui.', 'pt-BR': 'Não editável aqui.' };

const l = localizeText;

/**
 * Form-level label overrides. Re-exported from hds-lib so consumers can use
 * either `FieldLabelOverrides` (form renderer) or `appTemplates.ItemLabels`
 * (data layer) — they are the same shape.
 */
export type FieldLabelOverrides = appTemplates.ItemLabels;
export type FieldLabelOverridesWithSource = appTemplates.ItemLabelsWithSource;

interface HDSFormFieldProps {
  /** Raw item data (from itemDef.data or composite sub-field) */
  itemData: ItemData;
  /** Item key (needed for preferred API resolution) */
  itemKey?: string;
  value: any;
  onChange: (value: any) => void;
  required?: boolean;
  disabled?: boolean;
  /**
   * Optional form-level label overrides:
   * - single override (object): single form context, replaces item-def labels.
   * - array (with source attribution): multiple forms requesting the same
   *   item with different wording — every variant is rendered, each labelled
   *   with its source. The single shared input is bound to all of them.
   */
  labelOverrides?: FieldLabelOverrides | FieldLabelOverridesWithSource[];
  /**
   * Optional pinned datasource concept (`itemCustomizations[itemKey].pin`).
   * Only `datasource-search` items read it; ignored for every other type.
   */
  pin?: ItemPin;
  /**
   * `datasource-search` only: show the code-system source filter (ATC / RxNorm / SNOMED-CT checkboxes).
   * Default `true`; `false` hides it and searches every source. `HDSFormSection` sets it from
   * `itemCustomizations[itemKey].showSourceFilter`. Ignored for every other type.
   */
  showSourceFilter?: boolean;
  /**
   * Least decimals a `number` field steps by when the item declares no `step`, in the display
   * scale (2 for a basal temperature: 36.50 → 36.51). Defaults to the item's
   * `number.display.precision`; the field also steps by the decimals typed (36.52 → 0.01).
   */
  precision?: number;
  /**
   * The unit the host chose for an item with `variations.eventType` (its own Unit select, or the stored
   * event's type). The number field shows that option's unit; without it the field falls back to the
   * person's preference, which disagreed with the host's select (B-2026-10-28-39). Ignored when it is not
   * one of the item's options.
   */
  eventType?: string;
  /**
   * The charting method a `convertible` field opens in and keeps (cervical fluid, mood), over the person's own: a host that
   * has her correct a value in the method it was recorded in. Ignored when the converter does not know it.
   */
  inputMethod?: string;
  /**
   * The value was pre-filled by the host (e.g. from the person's last entry) rather than typed.
   * Until the field is touched (focused, clicked or changed) its wrapper carries
   * `data-hds-prefilled="true"`, which the host styles (a tint), so the person sees which
   * values she has checked. Turning `prefilled` on again starts a new untouched period.
   * Pass `false` rather than `undefined` when it may turn on later: the wrapper is only
   * rendered when `prefilled` or `onFieldTouched` is set, and adding it remounts the field.
   */
  prefilled?: boolean;
  /**
   * Called once, on the first focus, click or change inside the field, with the item key.
   * Set with or without `prefilled`; when either is set the field is wrapped in a `<div>`.
   */
  onFieldTouched?: (itemKey: string | undefined) => void;
  /**
   * Show a warning under the field when the value looks implausible for the item and its unit (a systolic below its
   * diastolic, a weight out of range: `plausibilityWarnings`). On by default; `false` turns it off.
   */
  plausibility?: boolean;
  /** The person's age in years for the plausibility ranges; defaults to the hooked HDSProfile's date of birth */
  ageYears?: number;
  /**
   * Internal, set by `Composite` for its sub-fields: the eventType JSON schema of this
   * sub-field (`null` when the eventType has none). Leave unset on an item: a top-level
   * composite then reads its schema from the item's `eventType`.
   */
  objectSchema?: any;
}

/**
 * Wraps a field to report the first touch and to mark it while pre-filled and untouched.
 * Capture-phase listeners, so every input inside (composite parts, stamp grids, companion
 * fields) counts, without reaching into the field's DOM.
 */
function TouchTracker ({ itemKey, prefilled, onFieldTouched, children }: { itemKey?: string; prefilled?: boolean; onFieldTouched?: (itemKey: string | undefined) => void; children: ReactNode }) {
  const [touched, setTouched] = useState(false);
  const touchedRef = useRef(false);
  const wasPrefilled = useRef(prefilled);
  useEffect(() => {
    if (prefilled && !wasPrefilled.current) {
      touchedRef.current = false;
      setTouched(false);
    }
    wasPrefilled.current = prefilled;
  }, [prefilled]);
  function touch () {
    if (touchedRef.current) return;
    touchedRef.current = true;
    setTouched(true);
    onFieldTouched?.(itemKey);
  }
  return (
    <div
      data-hds-prefilled={prefilled && !touched ? 'true' : undefined}
      onFocusCapture={touch}
      onClickCapture={touch}
      onChangeCapture={touch}
    >
      {children}
    </div>
  );
}

function sourceCaption (source?: appTemplates.ItemLabelSource): string {
  if (!source) return '';
  const parts: string[] = [];
  if (source.contactName) parts.push(source.contactName);
  if (source.formTitle) {
    const t = l(source.formTitle);
    if (t) parts.push(t);
  }
  return parts.join(' · ');
}

/** The person's age from the hooked profile, when it holds a date of birth */
function profileAge (): number | undefined {
  try {
    return HDSProfile.isHooked ? ageInYears(HDSProfile.getAll().dateOfBirth) : undefined;
  } catch { return undefined; }
}

/** The plausibility warnings of an item's value, under the field (B-2026-11-05-6); a composite's parts are not checked alone */
function PlausibilityNote ({ itemData, itemKey, value, eventType, ageYears }: Pick<HDSFormFieldProps, 'itemData' | 'itemKey' | 'value' | 'eventType' | 'ageYears'>) {
  const unit = eventType ?? ((itemData as any).variations ? undefined : (itemData as any).eventType);
  const warnings = plausibilityWarnings(itemKey, value, unit, { ageYears: ageYears ?? profileAge() });
  if (warnings.length === 0) return null;
  const composite = (itemData as any).composite as Record<string, ItemData> | undefined;
  const partLabels = Object.fromEntries(Object.entries(composite ?? {}).map(([k, d]) => [k, l(d.label) || k]));
  return (
    <div className='mt-1 space-y-1' role='status' data-hds-plausibility='warning'>
      {warnings.map((w, i) => <p key={i} className='text-sm text-amber-700 dark:text-amber-400'>{plausibilityText(w, partLabels)}</p>)}
    </div>
  );
}

export function HDSFormField (props: HDSFormFieldProps) {
  const { prefilled, onFieldTouched, plausibility, ageYears, ...fieldProps } = props;
  // checked on the item only, never on a composite's part (it has no item key and carries `objectSchema`)
  const note = plausibility !== false && props.itemKey && props.objectSchema === undefined
    ? <PlausibilityNote itemData={props.itemData} itemKey={props.itemKey} value={props.value} eventType={props.eventType} ageYears={ageYears} />
    : null;
  if (prefilled == null && onFieldTouched == null) return <><HDSFormFieldInner {...fieldProps} />{note}</>;
  return (
    <TouchTracker itemKey={props.itemKey} prefilled={prefilled} onFieldTouched={onFieldTouched}>
      <HDSFormFieldInner {...fieldProps} />
      {note}
    </TouchTracker>
  );
}

function HDSFormFieldInner ({ itemData, itemKey, value, onChange, required, disabled, labelOverrides, pin, showSourceFilter, precision, eventType, inputMethod, objectSchema }:Omit<HDSFormFieldProps, 'prefilled' | 'onFieldTouched' | 'plausibility' | 'ageYears'>) {
  const overrideArray: FieldLabelOverridesWithSource[] | undefined = Array.isArray(labelOverrides)
    ? labelOverrides
    : undefined;
  const singleOverride: FieldLabelOverrides | undefined = Array.isArray(labelOverrides)
    ? undefined
    : labelOverrides;

  // Multi-form path: stack one rendering per override, bound to the same value.
  if (overrideArray && overrideArray.length > 1) {
    return (
      <div className='space-y-4'>
        {overrideArray.map((ov, i) => {
          const caption = sourceCaption(ov.source);
          return (
            <div key={(ov.source?.requestKey || 'src') + ':' + (ov.source?.sectionKey || i)} className='border-l-2 border-gray-200 pl-3 dark:border-gray-700'>
              {caption && (
                <div className='mb-1 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400'>
                  {caption}
                </div>
              )}
              <HDSFormFieldInner
                itemData={itemData}
                itemKey={itemKey}
                value={value}
                onChange={onChange}
                required={required}
                disabled={disabled}
                labelOverrides={{ question: ov.question, description: ov.description, options: ov.options, sliderLabels: ov.sliderLabels }}
                pin={pin}
                showSourceFilter={showSourceFilter}
                precision={precision}
                eventType={eventType}
                objectSchema={objectSchema}
              />
            </div>
          );
        })}
      </div>
    );
  }

  // Single-form / no-override path.
  const effective: FieldLabelOverrides | undefined = overrideArray && overrideArray.length === 1
    ? { question: overrideArray[0].question, description: overrideArray[0].description, options: overrideArray[0].options, sliderLabels: overrideArray[0].sliderLabels }
    : singleOverride;

  const label = l(effective?.question ?? itemData.label) || '';
  // A form that rewrites the question owns the text under it too: the item's description is not shown under another
  // question (a licensed instrument such as EQ-5D-5L must not be modified); an override description is.
  const descSource = effective?.description ?? (effective?.question ? undefined : itemData.description);
  const description = descSource ? (l(descSource) || undefined) : undefined;
  const isRequired = required ?? false;

  const baseProps = { label, description, value: ratioGenericFieldValue(itemData as any, value), onChange, required: isRequired, disabled };
  const labelOverridesForOptions = effective;

  switch (itemData.type) {
    case 'checkbox':
      return <Checkbox {...baseProps} />;
    case 'date':
      // a composite part whose eventType takes YYYY or YYYY-MM (allergy `lastOccurrence`) gets its precision
      return acceptsPartialDate(objectSchema) ? <PartialDateInput {...baseProps} /> : <DateInput {...baseProps} />;
    case 'text':
      return <TextInput {...baseProps} />;
    case 'number': {
      let unit: string | undefined;
      const variations = (itemData as any).variations?.eventType;
      const chosen = eventType != null ? variations?.options?.find((o: any) => o.value === eventType) : undefined;
      if (chosen) {
        // 0. The unit the host chose
        if (chosen.label) unit = l(chosen.label) || undefined;
      } else if (variations?.options && HDSSettings.isHooked) {
        // 1. Per-item override
        const perItem = HDSSettings.get(`preferred-input-${itemKey}`);
        let selected = perItem
          ? variations.options.find((o: any) => o.value === perItem)
          : undefined;
        // 2. Fallback: use unitSystem + model conversions to find matching variation
        if (!selected) {
          try {
            const system = HDSSettings.get('unitSystem');
            const conversions = getHDSModel().modelData.conversions;
            if (conversions && system) {
              for (const opt of variations.options) {
                const et: string = opt.value;
                const slash = et.indexOf('/');
                if (slash < 0) continue;
                const cat = et.substring(0, slash);
                const u = et.substring(slash + 1);
                if (conversions[cat]?.[system] === u) { selected = opt; break; }
              }
            }
          } catch { /* model not loaded */ }
        }
        // 3. Default: first option
        if (!selected) selected = variations.options[0];
        if (selected?.label) unit = l(selected.label) || undefined;
      } else if (variations?.options) {
        // Not hooked: show first option label
        const first = variations.options[0];
        if (first?.label) unit = l(first.label) || undefined;
      }
      return (
        <NumberInput
          {...baseProps}
          unit={unit}
          display={(itemData as any).number?.display}
          min={(itemData as any).min}
          max={(itemData as any).max}
          step={(itemData as any).step}
          precision={precision}
        />
      );
    }
    case 'select':
    case 'multi-select': {
      const optionOverrides = labelOverridesForOptions?.options;
      // An option marked `unspecified: true` on a numeric scale (data-model 4.58.0: bleeding 0.5 "amount not
      // stated") is for importers: hidden from entry, unless it is the stored value. On a string select
      // (sexual activity "protection not stated") it is a true answer and offered.
      const stored = baseProps.value;
      const isStored = (v: unknown) => Array.isArray(stored) ? stored.includes(v) : stored === v;
      const offered = (itemData as any).options.filter((opt: any) =>
        !(opt.unspecified === true && typeof opt.value === 'number' && !isStored(opt.value)));
      const options = offered.map((opt: any) => {
        const override = optionOverrides?.[opt.value];
        return {
          value: opt.value,
          label: (override ? l(override) : l(opt.label)) || ''
        };
      });
      if (itemData.type === 'multi-select') return <MultiSelect {...baseProps} options={options} />;
      // A stored value that matches no option gets an option of its own, so the control can
      // show it. Without this a controlled <select> whose value matches nothing renders BLANK,
      // and under native form validation a `required` field then forces the user to overwrite
      // a real reading just to submit.
      //
      // This is not hypothetical: an item may be a `select` over a continuous eventType, where
      // the options are the human-entry surface and a device bridge writes values in between.
      // `fertility-test-opk` sits on `test-result/scale` (-1..1) with three options, and
      // hds-webapp's HealthKit bridge maps an "estrogen surge" to 0.5.
      const value = baseProps.value;
      const unmatched = value != null && !options.some((o: any) => o.value === value);
      const shownOptions = unmatched ? [...options, { value, label: String(value) }] : options;
      return <Select {...baseProps} options={shownOptions} />;
    }
    case 'composite': {
      const composite = (itemData as any).composite;
      const nested = objectSchema !== undefined;
      const schema = nested ? objectSchema : eventTypeObjectSchema((itemData as any).eventType);
      return <Composite {...baseProps} composite={composite} objectSchema={schema} nested={nested} />;
    }
    case 'datasource-search': {
      const dsKey = (itemData as any).datasource;
      const eventType = (itemData as any).eventType;
      return <DatasetSearch {...baseProps} datasource={dsKey} eventType={eventType} pin={pin} showSourceFilter={showSourceFilter} />;
    }
    case 'convertible': {
      const converterEngine = (itemData as any)['converter-engine'];
      return <Convertible {...baseProps} converterEngine={converterEngine} itemKey={itemKey} inputMethod={inputMethod} />;
    }
    case 'slider': {
      const s = itemData as any;
      return (
        <Slider
          {...baseProps}
          min={s.min}
          max={s.max}
          step={s.step}
          orientation={s.slider?.orientation}
          labels={mergeSliderLabels(s.slider?.labels, labelOverridesForOptions?.sliderLabels)}
          display={s.slider?.display}
        />
      );
    }
    case 'system':
      // State written by software (e.g. `sync-status`), never a user-entered field.
      return null;
    case 'attachments':
      // A document: imported as a file, never entered field by field.
      return (
        <div>
          <div className='mb-1 block text-sm font-medium text-gray-900 dark:text-white'>{label}</div>
          <p className='text-sm text-gray-500 dark:text-gray-400'>{l(NOT_EDITABLE_HERE)}</p>
        </div>
      );
    default:
      // `imported` (a coded result written by an importer, data-model 3.27.0) or a type a newer data model added:
      // shown, never entered here.
      return (
        <div>
          <div className='mb-1 block text-sm font-medium text-gray-900 dark:text-white'>{label}</div>
          <p className='text-sm text-gray-500 dark:text-gray-400'>{l(NOT_EDITABLE)}</p>
        </div>
      );
  }
}
