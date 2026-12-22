import { useState, useRef, useEffect, useCallback, useMemo, useId } from 'react';
import { getHDSModel, localizeText } from 'hds-lib';
import type { FieldProps } from '../../types';
import { getCompanionSchema, extractCompanionDefaults, getEnumLabel, keyToLabel } from '../../schema/companionFields';
import { buildPinnedValue, pinDisplayLabel } from '../../schema/itemPin';
import type { ItemPin } from '../../schema/itemPin';
import { ALL_OR_NOTHING_HINT, useAllOrNothing } from './allOrNothing';
import { fill } from '../../textUtils';

const l = localizeText;

interface DatasetSearchProps extends FieldProps {
  datasource: string;
  eventType?: string;
  /**
   * Concept fixed by the form author. When set, the search box is replaced by
   * the concept rendered as a static label and only the companion fields are
   * asked for. See `schema/itemPin.ts`.
   */
  pin?: ItemPin;
  /**
   * The person's own recent entries of this item, newest first, as stored (`{ drug, intake }`
   * or the flat legacy shape). Their concepts are offered first: on focus before anything is
   * typed, then those matching the query above the datasource's results. Picking one selects
   * its concept only; companion values (dose…) are not copied.
   */
  recentEntries?: any[];
  /**
   * Free-text fallback. When set and a search finds nothing, the list offers
   * "Use “<text>”", which calls this with the typed text. The field's value is NOT changed:
   * a typed name is not a coded concept, so the host decides where it goes (e.g. the item's
   * `-basic` twin). Without it, the list just says nothing was found.
   */
  onFreeText?: (text: string) => void;
  /**
   * Show the code-system source filter (one checkbox per source the dataset lists, e.g. ATC / RxNorm /
   * SNOMED-CT) when the dataset has more than one. Default `true`. `false` hides it and searches every
   * source: code-system names mean nothing to a person filling in a client-facing form.
   */
  showSourceFilter?: boolean;
}

/** The person's language, sent as `lang` so the datasource ranks terms in it first. */
const SEARCH_LANG = { en: 'en', fr: 'fr', de: 'de', it: 'it', es: 'es', 'pt-BR': 'pt-BR' };

const MAX_RECENT_EMPTY = 8;
const MAX_RECENT_MATCHING = 6;
const T = {
  yours: { en: 'Your entries', fr: 'Vos saisies', es: 'Sus registros', it: 'Le sue registrazioni', 'pt-BR': 'Seus registros' },
  results: { en: 'Search results', fr: 'Résultats', es: 'Resultados de la búsqueda', it: 'Risultati della ricerca', 'pt-BR': 'Resultados da pesquisa' },
  noMatch: { en: 'Nothing found', fr: 'Aucun résultat', es: 'No se ha encontrado nada', it: 'Nessun risultato', 'pt-BR': 'Nada encontrado' },
  useTyped: { en: 'Use “{text}”', fr: 'Utiliser « {text} »', es: 'Usar «{text}»', it: 'Usa “{text}”', 'pt-BR': 'Usar “{text}”' },
  typeToSearch: { en: 'Type at least {n} characters to search...', fr: 'Saisissez au moins {n} caractères pour rechercher...', es: 'Escriba al menos {n} caracteres para buscar...', it: 'Inserisca almeno {n} caratteri per cercare...', 'pt-BR': 'Digite pelo menos {n} caracteres para buscar...' },
  typeToSearchOne: { en: 'Type at least 1 character to search...', fr: 'Saisissez au moins 1 caractère pour rechercher...', es: 'Escriba al menos 1 carácter para buscar...', it: 'Inserisca almeno 1 carattere per cercare...', 'pt-BR': 'Digite pelo menos 1 caractere para buscar...' },
  searching: { en: 'Searching...', fr: 'Recherche...', es: 'Buscando...', it: 'Ricerca in corso...', 'pt-BR': 'Buscando...' },
  pinMismatch: {
    en: 'Pinned concept belongs to datasource "{pinned}", but this field searches "{datasource}". Fix the form\'s itemCustomizations.',
    fr: 'Le concept imposé appartient à la source « {pinned} », mais ce champ cherche dans « {datasource} ». Corrigez les itemCustomizations du formulaire.',
    es: 'El concepto fijado pertenece a la fuente de datos "{pinned}", pero este campo busca en "{datasource}". Corrija los itemCustomizations del formulario.',
    it: 'Il concetto fissato appartiene alla fonte di dati "{pinned}", ma questo campo cerca in "{datasource}". Corregga gli itemCustomizations del modulo.',
    'pt-BR': 'O conceito fixado pertence à fonte de dados "{pinned}", mas este campo busca em "{datasource}". Corrija os itemCustomizations do formulário.'
  }
};

/** Resolve a display field name — handles both plain string and LocalizableText */
function resolveFieldName (field: unknown): string {
  if (typeof field === 'string') return field;
  if (typeof field === 'object' && field !== null) return l(field as any) || '';
  return '';
}

/** Text of a concept's display label (localized when it is an object). */
function conceptLabel (concept: any, labelField: string): string {
  const v = concept?.[labelField];
  if (v != null && typeof v === 'object') return l(v) || v.en || '';
  return v == null ? '' : String(v);
}

/** Identity of a concept, to dedupe the person's entries against search results. */
function conceptKey (concept: any, labelField: string): string {
  if (concept?.hdsId) return `id:${concept.hdsId}`;
  const code = Array.isArray(concept?.codes) ? concept.codes.find((c: any) => c?.code) : undefined;
  if (code) return `code:${String(code.system || '').toLowerCase()}:${String(code.code).toLowerCase()}`;
  const label = conceptLabel(concept, labelField).trim().toLowerCase();
  return label ? `label:${label}` : '';
}

const inputClass = 'block w-full rounded-lg border border-[color:var(--hds-input,#848c97)] bg-gray-50 p-2 text-sm text-gray-900 focus:border-primary-500 focus:ring-primary-500 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400';
const labelClass = 'mb-1 block text-xs font-medium text-gray-600 dark:text-gray-400';

/**
 * A nested object inside a companion (e.g. `intake.frequency`), rendered as its own group:
 * all or nothing when its schema lists `required` keys, so a partial object is never emitted.
 */
function CompanionGroup ({ name, schema, value, onChange, locked }: { name: string; schema: any; value: any; onChange: (v: any) => void; locked: boolean }) {
  const { draft, update, incomplete, isFieldRequired } = useAllOrNothing(value, schema.required, onChange, undefined);
  return (
    <fieldset className='rounded border border-gray-200 p-2 dark:border-gray-600' title={schema.description || ''}>
      <legend className={labelClass}>{keyToLabel(name)}</legend>
      <CompanionFields
        schema={schema}
        value={draft}
        onChange={update}
        readonlyKeys={locked ? new Set(Object.keys(schema.properties)) : undefined}
        isFieldRequired={isFieldRequired}
      />
      {incomplete && <p className='mt-1 text-xs text-red-600 dark:text-red-300' role='alert'>{l(ALL_OR_NOTHING_HINT)}</p>}
    </fieldset>
  );
}

/** Render input fields for a companion object's sub-properties */
function CompanionFields ({ schema, value, onChange, readonlyKeys, isFieldRequired }: { schema: any; value: any; onChange: (v: any) => void; readonlyKeys?: Set<string>; isFieldRequired?: (key: string) => boolean }) {
  if (schema.type !== 'object' || !schema.properties) return null;
  const current = value || {};
  const star = (key: string) => (isFieldRequired?.(key) ? ' *' : '');

  function update (field: string, val: any) {
    const next = { ...current, [field]: val };
    // Remove empty values
    if (val === '' || val === undefined || val === null) delete next[field];
    onChange(Object.keys(next).length > 0 ? next : undefined);
  }

  const entries = Object.entries(schema.properties) as Array<[string, any]>;
  // Separate: inline (number, enum selects, boolean), text (free text, full width below)
  const inlineFields = entries.filter(([, s]) => s.type === 'number' || (s.type === 'string' && s.enum) || s.type === 'boolean');
  const textFields = entries.filter(([, s]) => s.type === 'string' && !s.enum);
  const objectFields = entries.filter(([, s]) => s.type === 'object' && s.properties);
  const ro = readonlyKeys || new Set<string>();
  const readonlyClass = 'opacity-60 cursor-not-allowed';

  return (
    <div className='space-y-2'>
      {inlineFields.length > 0 && (
        <div className='flex items-end gap-2'>
          {inlineFields.map(([key, propSchema]) => {
            const locked = ro.has(key);
            return (
              <div key={key} className={propSchema.type === 'number' ? 'w-20 shrink-0' : 'min-w-0 flex-1'} title={propSchema.description || ''}>
                <label className={labelClass}>{keyToLabel(key)}{star(key)}</label>
                {propSchema.type === 'number' && (
                  <input
                    type='number'
                    value={current[key] ?? ''}
                    onChange={e => update(key, e.target.value ? parseFloat(e.target.value) : undefined)}
                    disabled={locked}
                    placeholder='—'
                    className={`${inputClass} ${locked ? readonlyClass : ''}`}
                  />
                )}
                {propSchema.type === 'string' && propSchema.enum && (
                  <select
                    value={current[key] || ''}
                    onChange={e => update(key, e.target.value || undefined)}
                    disabled={locked}
                    className={`${inputClass} ${locked ? readonlyClass : ''}`}
                  >
                    <option value=''>—</option>
                    {propSchema.enum.map((v: string) => (
                      <option key={v} value={v}>{getEnumLabel(v)}</option>
                    ))}
                  </select>
                )}
                {propSchema.type === 'boolean' && (
                  <label className='flex cursor-pointer items-center gap-2'>
                    <input
                      type='checkbox'
                      checked={!!current[key]}
                      onChange={e => update(key, e.target.checked || undefined)}
                      disabled={locked}
                      className={`h-4 w-4 rounded border-[color:var(--hds-input,#848c97)] text-primary-600 focus:ring-primary-500 dark:bg-gray-700 ${locked ? readonlyClass : ''}`}
                    />
                  </label>
                )}
              </div>
            );
          })}
        </div>
      )}
      {objectFields.map(([key, propSchema]) => (
        <CompanionGroup
          key={key}
          name={key}
          schema={propSchema}
          value={current[key]}
          onChange={(v) => update(key, v)}
          locked={ro.has(key)}
        />
      ))}
      {textFields.map(([key, propSchema]) => {
        const locked = ro.has(key);
        return (
          <div key={key} title={propSchema.description || ''}>
            <label className={labelClass}>{keyToLabel(key)}{star(key)}</label>
            <input
              type='text'
              value={current[key] || ''}
              onChange={e => update(key, e.target.value || undefined)}
              disabled={locked}
              placeholder={propSchema.description || keyToLabel(key)}
              className={`${inputClass} ${locked ? readonlyClass : ''}`}
            />
          </div>
        );
      })}
    </div>
  );
}

export function DatasetSearch ({ label, description, value, onChange, required, disabled, datasource, eventType, pin, recentEntries, onFreeText, showSourceFilter = true }: DatasetSearchProps) {
  const inputId = useId();
  const config = getHDSModel().datasources.forKey(datasource)!;
  const minQueryLength = config.minQueryLength || 3;
  const companionSchema = useMemo(() => getCompanionSchema(eventType), [eventType]);

  // A pin naming a different datasource than the item is a form-authoring
  // error. Render it, rather than falling back to the search box: a silent
  // fallback looks exactly like "the author forgot to pin", so the mistake
  // would ship as a working-but-wrong form.
  const pinMismatch = pin != null && pin.datasource !== datasource;
  const activePin = pin != null && !pinMismatch ? pin : undefined;

  // Extract drug selection and companion data from value
  // Handle both new format {drug: {...}, intake: {...}} and legacy flat format {label, codes, route, ...}
  const hasDatasourceProp = companionSchema && value && value[companionSchema.datasourceProp] !== undefined;
  const drugValue = companionSchema && value
    ? (hasDatasourceProp ? value[companionSchema.datasourceProp] : value)
    : value;
  const companionValues = companionSchema && value
    ? (hasDatasourceProp
        ? Object.fromEntries([...companionSchema.companions.map(c => c.key), ...companionSchema.hidden].map(k => [k, value?.[k]]).filter(([, v]) => v !== undefined))
        : extractCompanionDefaults(companionSchema, value))
    : {};

  // Edit mode: initial value already has a drug selection — lock the drug, only allow companion edits
  // the value at mount, kept: state, not a ref, since render reads it
  const [initialDrug] = useState<any>(drugValue);
  const isEditMode = initialDrug != null;

  // Pinned mode: the concept is fixed by the form author. It renders like edit
  // mode (static label, companion fields only), but unlike edit mode there may
  // be no value yet — the effect below seeds it so an untouched field still
  // submits the concept.
  const pinnedDrug = activePin?.value;
  const effectiveDrug = drugValue ?? pinnedDrug;

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  // The query whose search has completed (empty while typing below the minimum length)
  const [searchedQuery, setSearchedQuery] = useState('');
  const [availableSources, setAvailableSources] = useState<string[]>([]);
  const [selectedSources, setSelectedSources] = useState<Set<string>>(new Set());
  // Track which companion sub-keys were pre-filled from datasource (readonly)
  // In edit mode, derive from the drug object itself
  const [prefilledKeys, setPrefilledKeys] = useState<Record<string, Set<string>>>(() => {
    // Both edit mode and pinned mode start from a concept the respondent did
    // not pick, so whatever that concept pre-fills is locked either way.
    const source = isEditMode ? initialDrug : pinnedDrug;
    if (!source || !companionSchema) return {};
    const locked: Record<string, Set<string>> = {};
    const prefilled = extractCompanionDefaults(companionSchema, source);
    for (const [companionKey, obj] of Object.entries(prefilled)) {
      if (obj && typeof obj === 'object') {
        locked[companionKey] = new Set(Object.keys(obj));
      }
    }
    return locked;
  });
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const lastQueryRef = useRef('');

  // Fetch available sources from {endpoint}/sources; not when the filter is hidden (the search
  // then sends no `system`, so it covers every source)
  useEffect(() => {
    if (!showSourceFilter) return;
    fetch(`${config.endpoint}/sources`)
      .then(res => res.json())
      .then(data => {
        const sources = Object.keys(data.sources || {});
        setAvailableSources(sources);
        setSelectedSources(new Set(sources));
      })
      .catch(() => {}); // silently ignore if /sources not available
  }, [config.endpoint, showSourceFilter]);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside (e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Seed a pinned field that has no value yet.
  //
  // Without this a respondent who fills in only the companion fields — or who
  // submits a pin-only question untouched — would store nothing, because the
  // concept was never "selected". The pin IS the selection, so it is emitted
  // as soon as the field mounts. Runs once: the guard is the value itself, so
  // a later clear by other means does not re-seed behind the user.
  const pinSeededRef = useRef(false);
  useEffect(() => {
    if (!activePin || pinSeededRef.current) return;
    if (drugValue != null) {
      pinSeededRef.current = true;
      return;
    }
    pinSeededRef.current = true;
    onChange(buildPinnedValue(activePin, eventType));
  }, [activePin, drugValue, eventType, onChange]);

  const doSearch = useCallback(async (text: string) => {
    if (text.length < minQueryLength) {
      setResults([]);
      setSearchedQuery('');
      return;
    }
    setIsLoading(true);
    try {
      let url = `${config.endpoint}?${config.queryParam}=${encodeURIComponent(text)}`;
      if (showSourceFilter && selectedSources.size > 0 && selectedSources.size < availableSources.length) {
        url += `&system=${[...selectedSources].join(',')}`;
      }
      // A ranking hint, never a filter: the datasource still matches every language.
      const lang = l(SEARCH_LANG);
      if (lang) url += `&lang=${encodeURIComponent(lang)}`;
      const response = await fetch(url);
      const data = await response.json();
      const items = data[config.resultKey] || [];
      setResults(items);
      setIsOpen(true);
    } catch (err) {
      console.error('DatasetSearch fetch error:', err);
      setResults([]);
      setIsOpen(true);
    } finally {
      setSearchedQuery(text);
      setIsLoading(false);
    }
  }, [config, minQueryLength, selectedSources, availableSources.length, showSourceFilter]);

  function handleInputChange (text: string) {
    setQuery(text);
    setSearchedQuery('');
    lastQueryRef.current = text;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => doSearch(text), 300);
  }

  function toggleSource (source: string) {
    setSelectedSources(prev => {
      const next = new Set(prev);
      if (next.has(source)) {
        if (next.size > 1) next.delete(source);
      } else {
        next.add(source);
      }
      return next;
    });
  }

  // Re-search when source filter changes
  useEffect(() => {
    if (lastQueryRef.current.length >= minQueryLength) {
      doSearch(lastQueryRef.current);
    }
  }, [selectedSources]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Emit combined value: { drug: selected, intake: {...} } or just selected if no companions */
  function emitValue (drug: any, companions?: Record<string, any>) {
    if (!companionSchema || !drug) {
      onChange(drug);
      return;
    }
    const combined: Record<string, any> = { [companionSchema.datasourceProp]: drug };
    if (companions) {
      for (const [k, v] of Object.entries(companions)) {
        if (v !== undefined) combined[k] = v;
      }
    }
    onChange(combined);
  }

  function handleFreeText () {
    const text = query.trim();
    if (!text || !onFreeText) return;
    setIsOpen(false);
    onFreeText(text);
  }

  function handleSelect (item: any) {
    const selected: Record<string, any> = {};
    for (const field of config.valueFields) {
      if (item[field] !== undefined) {
        selected[field] = item[field];
      }
    }
    // Merge pre-filled defaults from search result with any existing companion values
    const prefilled = companionSchema ? extractCompanionDefaults(companionSchema, item) : {};
    // Track which sub-keys in each companion were pre-filled (→ readonly)
    const locked: Record<string, Set<string>> = {};
    for (const [companionKey, obj] of Object.entries(prefilled)) {
      if (obj && typeof obj === 'object') {
        locked[companionKey] = new Set(Object.keys(obj));
      }
    }
    setPrefilledKeys(locked);

    const merged = { ...prefilled };
    for (const [k, v] of Object.entries(companionValues)) {
      if (v !== undefined) merged[k] = v;
    }
    emitValue(selected, merged);

    const fieldName = resolveFieldName(config.displayFields.label);
    const displayText = item[fieldName];
    setQuery(typeof displayText === 'object' ? l(displayText) || '' : String(displayText || ''));
    setIsOpen(false);
    setResults([]);
  }

  function handleClear () {
    setQuery('');
    setSearchedQuery('');
    lastQueryRef.current = '';
    onChange(null);
    setPrefilledKeys({});
    setResults([]);
    setIsOpen(false);
  }

  function handleCompanionChange (companionKey: string, companionValue: any) {
    const newCompanions = { ...companionValues, [companionKey]: companionValue };
    if (companionValue === undefined) delete newCompanions[companionKey];
    // effectiveDrug, not drugValue: on a pinned field the respondent may edit a
    // companion before the seeding effect has landed, and emitting drugValue
    // there would write the companion with no concept attached.
    emitValue(effectiveDrug, newCompanions);
  }

  const labelField = resolveFieldName(config.displayFields.label);
  const descField = resolveFieldName(config.displayFields.description);

  // The person's own concepts, deduped, newest first
  const recentConcepts = useMemo(() => {
    const out: any[] = [];
    const seen = new Set<string>();
    for (const entry of recentEntries || []) {
      if (entry == null || typeof entry !== 'object') continue;
      const concept = companionSchema && entry[companionSchema.datasourceProp] !== undefined
        ? entry[companionSchema.datasourceProp]
        : entry;
      if (concept == null || typeof concept !== 'object') continue;
      const key = conceptKey(concept, labelField);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(concept);
    }
    return out;
  }, [recentEntries, companionSchema, labelField]);

  const trimmedQuery = query.trim();
  const shownRecent = useMemo(() => {
    if (!trimmedQuery) return recentConcepts.slice(0, MAX_RECENT_EMPTY);
    const q = trimmedQuery.toLowerCase();
    return recentConcepts.filter(c => conceptLabel(c, labelField).toLowerCase().includes(q) ||
      (Array.isArray(c.codes) && c.codes.some((code: any) => String(code?.code ?? '').toLowerCase() === q))
    ).slice(0, MAX_RECENT_MATCHING);
  }, [recentConcepts, trimmedQuery, labelField]);
  const shownResults = useMemo(() => {
    if (shownRecent.length === 0) return results;
    const mine = new Set(shownRecent.map(c => conceptKey(c, labelField)));
    return results.filter(r => !mine.has(conceptKey(r, labelField)));
  }, [results, shownRecent, labelField]);
  const nothingFound = !isLoading && searchedQuery !== '' && searchedQuery === query &&
    shownResults.length === 0 && shownRecent.length === 0;
  const showList = isOpen && (shownRecent.length > 0 || shownResults.length > 0 || nothingFound);

  // In edit mode, resolve the drug display label from the stored value
  const editDrugLabel = useMemo(() => {
    if (!isEditMode || !drugValue) return '';
    const labelField = resolveFieldName(config.displayFields.label);
    const drugLabel = drugValue[labelField];
    return typeof drugLabel === 'object' ? (l(drugLabel) || '') : String(drugLabel || '');
  }, [isEditMode, drugValue, config.displayFields.label]);

  // Pinned and edit mode both render the concept as static text. Edit mode
  // reads it off the stored value; a pin reads it off the pin, which is what
  // makes it work before anything has been stored.
  const staticLabel = activePin ? pinDisplayLabel(activePin) : editDrugLabel;
  const showStaticConcept = activePin != null || isEditMode;

  return (
    <div ref={containerRef} className='relative'>
      <label htmlFor={showStaticConcept || pinMismatch ? undefined : inputId} className='mb-1 block text-sm font-medium text-gray-900 dark:text-white'>
        {label}{required && <span className='text-red-600 dark:text-red-300'> *</span>}
      </label>
      {description && <p className='mb-1 text-sm text-gray-500 dark:text-gray-400'>{description}</p>}

      {pinMismatch && (
        <div className='rounded-lg border border-red-300 bg-red-50 p-2.5 text-sm text-red-700 dark:border-red-700 dark:bg-red-900/30 dark:text-red-300'>
          {fill(l(T.pinMismatch), { pinned: pin?.datasource ?? '', datasource })}
        </div>
      )}

      {!pinMismatch && (showStaticConcept
        ? (
          /* Pinned or edit mode: show the concept as static text, no search */
          <div className='block w-full rounded-lg border border-gray-300 bg-gray-100 p-2.5 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-700 dark:text-white'>
            {staticLabel}
          </div>
          )
        : (
      /* Create mode: search input */
          <>
            <div style={{ position: 'relative' }}>
              <input
                id={inputId}
                type='text'
                value={query}
                onFocus={() => { if (recentConcepts.length > 0 || searchedQuery !== '') setIsOpen(true); }}
                onChange={(e) => handleInputChange(e.target.value)}
                placeholder={minQueryLength === 1 ? l(T.typeToSearchOne) : fill(l(T.typeToSearch), { n: minQueryLength })}
                disabled={disabled}
                className='block w-full rounded-lg border border-[color:var(--hds-input,#848c97)] bg-gray-50 p-2.5 pr-8 text-sm text-gray-900 focus:border-primary-500 focus:ring-primary-500 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400 dark:focus:border-primary-500 dark:focus:ring-primary-500'
              />
              {(query || value) && !disabled && (
                <button
                  type='button'
                  onClick={handleClear}
                  style={{ position: 'absolute', right: '0.5rem', top: '50%', transform: 'translateY(-50%)' }}
                  className='text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'
                >
                  &times;
                </button>
              )}
            </div>

            {showSourceFilter && availableSources.length > 1 && (
              <div className='hds-dataset-source-filter mt-1 flex items-center gap-3'>
                {availableSources.map(source => {
                  const active = selectedSources.has(source);
                  return (
                    <label key={source} className='flex cursor-pointer items-center gap-1 select-none'>
                      <input
                        type='checkbox'
                        checked={active}
                        onChange={() => toggleSource(source)}
                        className='h-3 w-3 rounded border-[color:var(--hds-input,#848c97)] text-primary-600 focus:ring-1 focus:ring-primary-500 dark:bg-gray-700'
                      />
                      <span className={`text-xs ${active ? 'text-gray-600 dark:text-gray-400' : 'text-gray-400 line-through dark:text-gray-600'}`}>
                        {source}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}

            {isLoading && (
              <div className='mt-1 text-xs text-gray-500 dark:text-gray-400'>{l(T.searching)}</div>
            )}

            {showList && (
              <div className='mt-1 max-h-60 w-full overflow-auto rounded-lg border border-gray-200 bg-white shadow-lg dark:border-gray-600 dark:bg-gray-700'>
                {shownRecent.length > 0 && (
                  <div>
                    <div className='px-3 pt-2 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-300'>{l(T.yours)}</div>
                    <ul>
                      {shownRecent.map(concept => (
                        <li key={conceptKey(concept, labelField)} className='border-b border-gray-100 last:border-0 dark:border-gray-600'>
                          <button
                            type='button'
                            onClick={() => handleSelect(concept)}
                            className='block w-full px-3 py-2 text-left text-sm font-medium text-gray-900 hover:bg-gray-100 dark:text-white dark:hover:bg-gray-600'
                          >
                            {conceptLabel(concept, labelField)}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {shownRecent.length > 0 && shownResults.length > 0 && (
                  <div className='border-t border-gray-200 px-3 pt-2 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-600 dark:border-gray-600 dark:text-gray-300'>{l(T.results)}</div>
                )}
                {nothingFound && (
                  onFreeText
                    ? (
                      <button
                        type='button'
                        onClick={handleFreeText}
                        className='block w-full px-3 py-2 text-left text-sm text-gray-900 hover:bg-gray-100 dark:text-white dark:hover:bg-gray-600'
                      >
                        {(l(T.useTyped) || '').replace('{text}', () => trimmedQuery)}
                      </button>
                      )
                    : (
                      <div className='px-3 py-2 text-sm text-gray-600 dark:text-gray-300'>{l(T.noMatch)}</div>
                      )
                )}
                <ul>
                  {shownResults.map((item, idx) => {
                    const itemLabel = item[labelField];
                    const itemDesc = item[descField];
                    const displayLabel = typeof itemLabel === 'object' ? (l(itemLabel) || itemLabel.en || '') : String(itemLabel || '');
                    const displayDesc = typeof itemDesc === 'object' ? (l(itemDesc) || itemDesc.en || '') : String(itemDesc || '');
                    const systems: string[] = Array.from(new Set((item.codes || []).map((c: any) => String(c.system)).filter(Boolean)));
                    return (
                      <li
                        key={idx}
                        onClick={() => handleSelect(item)}
                        className='cursor-pointer border-b border-gray-100 px-3 py-2 last:border-0 hover:bg-gray-100 dark:border-gray-600 dark:hover:bg-gray-600'
                      >
                        <div className='flex items-start justify-between gap-2'>
                          <div className='min-w-0'>
                            <div className='text-sm font-medium text-gray-900 dark:text-white'>{displayLabel}</div>
                            {displayDesc && (
                              <div className='text-xs text-gray-500 dark:text-gray-400'>{displayDesc}</div>
                            )}
                          </div>
                          {systems.length > 0 && (
                            <div className='flex shrink-0 gap-1'>
                              {systems.map(s => (
                                <span key={s} className='rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-500 dark:bg-gray-600 dark:text-gray-300'>{s}</span>
                              ))}
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </>
          ))}

      {effectiveDrug && companionSchema && companionSchema.companions.map(({ key, schema }) => {
        if (schema?.type === 'object') {
          return (
            <div key={key} className='mt-3 rounded-lg border border-gray-200 bg-gray-50 p-3 dark:border-gray-600 dark:bg-gray-700'>
              <CompanionFields
                schema={schema}
                value={companionValues[key]}
                onChange={(v) => handleCompanionChange(key, v)}
                readonlyKeys={prefilledKeys[key]}
              />
            </div>
          );
        }
        const cur = companionValues[key];
        const setScalar = (raw: string | boolean | undefined) => {
          if (raw === undefined || raw === '' || raw === null) {
            handleCompanionChange(key, undefined);
            return;
          }
          if (schema?.type === 'number') {
            const n = typeof raw === 'string' ? parseFloat(raw) : NaN;
            handleCompanionChange(key, Number.isFinite(n) ? n : undefined);
          } else {
            handleCompanionChange(key, raw);
          }
        };
        return (
          <div key={key} className='mt-3' title={schema?.description || ''}>
            <label className={labelClass}>{keyToLabel(key)}</label>
            {schema?.type === 'number' && (
              <input
                type='number'
                value={cur ?? ''}
                onChange={e => setScalar(e.target.value)}
                placeholder='—'
                className={inputClass}
              />
            )}
            {schema?.type === 'boolean' && (
              <input
                type='checkbox'
                checked={!!cur}
                onChange={e => setScalar(e.target.checked || undefined)}
                className='h-4 w-4 rounded border-[color:var(--hds-input,#848c97)] text-primary-600 focus:ring-primary-500 dark:bg-gray-700'
              />
            )}
            {schema?.type === 'string' && (
              schema?.enum
                ? (
                  <select
                    value={cur ?? ''}
                    onChange={e => setScalar(e.target.value || undefined)}
                    className={inputClass}
                  >
                    <option value=''>—</option>
                    {schema.enum.map((v: string) => (
                      <option key={v} value={v}>{getEnumLabel(v)}</option>
                    ))}
                  </select>
                  )
                : (
                  <input
                    type='text'
                    value={cur ?? ''}
                    onChange={e => setScalar(e.target.value || undefined)}
                    placeholder={schema?.description || keyToLabel(key)}
                    className={inputClass}
                  />
                  )
            )}
          </div>
        );
      })}
    </div>
  );
}
