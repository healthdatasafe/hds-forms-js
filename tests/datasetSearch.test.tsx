// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * DatasetSearch: the person's own entries first, and a free-text fallback when the search
 * finds nothing (the needs behind hds-webapp's one medication entry).
 */
const datasources: Record<string, any> = {
  medication: {
    endpoint: 'https://example.invalid/medication',
    queryParam: 'search',
    minQueryLength: 3,
    resultKey: 'medications',
    displayFields: { label: 'label', description: 'description' },
    valueFields: ['label', 'description', 'codes', 'hdsId']
  }
};

const eventTypeDefs: Record<string, any> = {
  'medication/coded-v1': {
    type: 'object',
    required: ['drug'],
    properties: {
      drug: { type: 'object' },
      intake: { type: 'object', properties: { doseValue: { type: 'number' } } }
    }
  }
};

// The data-model 3.46.0 shapes (trimmed): timing, course, status and reasons.
const regimen = {
  type: 'object',
  properties: {
    doseValue: { type: 'number' },
    timeOfDay: { type: 'array', items: { type: 'string' } },
    when: { type: 'array', items: { type: 'string', enum: ['morning', 'evening'] } },
    bounds: {
      type: 'object',
      properties: { duration: { type: 'number' }, durationUnit: { type: 'string', enum: ['d', 'wk'] }, start: { type: 'string' }, end: { type: 'string' } },
      dependencies: { duration: ['durationUnit'], durationUnit: ['duration'] },
      not: { required: ['duration', 'end'] }
    }
  }
};
const reason = { type: 'string', enum: ['medical-advice', 'other'] };
const eventTypes346: Record<string, any> = {
  'medication/coded-v1': {
    type: 'object',
    required: ['drug'],
    properties: {
      drug: { type: 'object' },
      intake: regimen,
      status: { type: 'string', enum: ['taken', 'skipped'] },
      skipReason: { type: 'string', enum: ['forgot', 'other'] },
      stopReason: reason
    }
  },
  'medication/prescription-v1': {
    type: 'object',
    required: ['drug'],
    properties: {
      drug: { type: 'object' },
      posology: regimen,
      status: { type: 'string', enum: ['active', 'stopped', 'completed'] },
      statusChanged: { type: 'string' },
      stopReason: reason
    }
  }
};

const itemDefs: Record<string, any> = {
  'medication-coded': {
    key: 'medication-coded',
    data: { type: 'datasource-search', datasource: 'medication', eventType: 'medication/coded-v1', label: { en: 'Medication' } }
  }
};

// The person's language, as hds-lib's preferred locale; tests change it.
let mockLocale = 'en';

vi.mock('hds-lib', () => ({
  localizeText: (t: any) => (typeof t === 'string' ? t : (t?.[mockLocale] ?? t?.en ?? '')),
  getHDSModel: () => ({
    datasources: { forKey: (key: string) => datasources[key] },
    itemsDefs: { forKey: (key: string) => itemDefs[key] ?? null },
    eventTypes: {
      getEventTypeDefinition: (t: string) => eventTypeDefs[t],
      getEventTypeExtra: () => undefined
    }
  }),
  HDSSettings: { isHooked: false, get: () => undefined },
  appTemplates: {},
  getPreferredInput: () => undefined
}));

const { DatasetSearch } = await import('../src/components/fields/DatasetSearch');
const { ItemSearchPicker } = await import('../src/components/ItemSearchPicker');
const { HDSFormSection } = await import('../src/components/HDSFormSection');
const { HDSFormField } = await import('../src/components/HDSFormField');
const { getCompanionSchema } = await import('../src/schema/companionFields');

const LEVO = { label: { en: 'Levothyroxine' }, codes: [{ system: 'ATC', code: 'H03AA01' }], hdsId: 'hds:med:levo' };
const IBU = { label: { en: 'Ibuprofen' }, codes: [{ system: 'ATC', code: 'M01AE01' }], hdsId: 'hds:med:ibu' };
const PARA = { label: { en: 'Paracetamol' }, codes: [{ system: 'ATC', code: 'N02BE01' }], hdsId: 'hds:med:para' };

let searchResponse: any[] = [];
let root: Root | null = null;
let container: HTMLElement | null = null;

async function mount (node: React.ReactNode): Promise<HTMLElement> {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root!.render(node); });
  return container;
}

async function type (input: HTMLInputElement, text: string): Promise<void> {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!;
    setter.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => { vi.advanceTimersByTime(350); });
  await act(async () => {});
}

beforeEach(() => {
  vi.useFakeTimers();
  searchResponse = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
    json: async () => (String(url).endsWith('/sources') ? { sources: {} } : { medications: searchResponse })
  })));
});

afterEach(() => {
  act(() => { root?.unmount(); });
  container?.remove();
  root = null;
  container = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const base = { label: 'Medication', required: false, disabled: false, datasource: 'medication', eventType: 'medication/coded-v1' };

describe('DatasetSearch — own entries first', () => {
  const recent = [
    { drug: LEVO, intake: { doseValue: 50 } },
    { drug: IBU },
    { drug: LEVO, intake: { doseValue: 75 } } // older duplicate
  ];

  it('offers her entries on focus, deduped, before anything is typed', async () => {
    const c = await mount(<DatasetSearch {...base} value={null} onChange={() => {}} recentEntries={recent} />);
    const input = c.querySelector('input')!;
    await act(async () => { input.focus(); });
    expect(c.textContent).toContain('Your entries');
    const buttons = Array.from(c.querySelectorAll('button')).map(b => b.textContent);
    expect(buttons.filter(t => t === 'Levothyroxine').length).toBe(1);
    expect(buttons).toContain('Ibuprofen');
  });

  it('lists matching own entries above the search results, without duplicates', async () => {
    searchResponse = [PARA, LEVO];
    const c = await mount(<DatasetSearch {...base} value={null} onChange={() => {}} recentEntries={recent} />);
    await type(c.querySelector('input')!, 'levo');
    const text = c.textContent || '';
    expect(text.indexOf('Your entries')).toBeLessThan(text.indexOf('Search results'));
    expect(text.indexOf('Levothyroxine')).toBeLessThan(text.indexOf('Paracetamol'));
    expect(text.split('Levothyroxine').length - 1).toBe(1);
    expect(text).not.toContain('Ibuprofen');
  });

  it('matches an own entry by its code', async () => {
    const c = await mount(<DatasetSearch {...base} value={null} onChange={() => {}} recentEntries={recent} />);
    await type(c.querySelector('input')!, 'm01ae01');
    expect(c.textContent).toContain('Ibuprofen');
  });

  it('selects the concept only, not her old dose', async () => {
    const onChange = vi.fn();
    const c = await mount(<DatasetSearch {...base} value={null} onChange={onChange} recentEntries={recent} />);
    await act(async () => { c.querySelector('input')!.focus(); });
    const levo = Array.from(c.querySelectorAll('button')).find(b => b.textContent === 'Levothyroxine')!;
    await act(async () => { levo.click(); });
    expect(onChange).toHaveBeenCalledWith({ drug: LEVO });
  });

  it('shows nothing extra without recentEntries (unchanged for existing hosts)', async () => {
    const c = await mount(<DatasetSearch {...base} value={null} onChange={() => {}} />);
    await act(async () => { c.querySelector('input')!.focus(); });
    expect(c.textContent).not.toContain('Your entries');
  });
});

describe('DatasetSearch — free-text fallback', () => {
  it('offers the typed text when nothing is found, without changing the value', async () => {
    const onFreeText = vi.fn();
    const onChange = vi.fn();
    const c = await mount(<DatasetSearch {...base} value={null} onChange={onChange} onFreeText={onFreeText} />);
    await type(c.querySelector('input')!, 'Grandma tea ');
    const use = Array.from(c.querySelectorAll('button')).find(b => b.textContent?.startsWith('Use'))!;
    expect(use.textContent).toBe('Use “Grandma tea”');
    await act(async () => { use.click(); });
    expect(onFreeText).toHaveBeenCalledWith('Grandma tea');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('says nothing was found when the host takes no free text', async () => {
    const c = await mount(<DatasetSearch {...base} value={null} onChange={() => {}} />);
    await type(c.querySelector('input')!, 'zzzz');
    expect(c.textContent).toContain('Nothing found');
    expect(Array.from(c.querySelectorAll('button')).some(b => b.textContent?.startsWith('Use'))).toBe(false);
  });

  it('does not offer free text while results exist', async () => {
    searchResponse = [PARA];
    const c = await mount(<DatasetSearch {...base} value={null} onChange={() => {}} onFreeText={() => {}} />);
    await type(c.querySelector('input')!, 'para');
    expect(c.textContent).toContain('Paracetamol');
    expect(c.textContent).not.toContain('Use “');
  });

  it('does not offer free text below the minimum query length', async () => {
    const c = await mount(<DatasetSearch {...base} value={null} onChange={() => {}} onFreeText={() => {}} />);
    await type(c.querySelector('input')!, 'ab');
    expect(c.textContent).not.toContain('Use “');
    expect(c.textContent).not.toContain('Nothing found');
  });
});

describe('DatasetSearch — language hint', () => {
  afterEach(() => { mockLocale = 'en'; });

  function searchUrls (): string[] {
    return (fetch as any).mock.calls.map((c: any[]) => String(c[0])).filter((u: string) => !u.endsWith('/sources'));
  }

  it('sends the person\'s language as lang with the query', async () => {
    mockLocale = 'fr';
    const c = await mount(<DatasetSearch {...base} value={null} onChange={() => {}} />);
    await type(c.querySelector('input')!, 'diab');
    expect(searchUrls()).toEqual(['https://example.invalid/medication?search=diab&lang=fr']);
  });

  it('sends pt-BR and de as they are', async () => {
    for (const locale of ['pt-BR', 'de']) {
      mockLocale = locale;
      (fetch as any).mockClear();
      const c = await mount(<DatasetSearch {...base} value={null} onChange={() => {}} />);
      await type(c.querySelector('input')!, 'asma');
      expect(searchUrls()).toEqual([`https://example.invalid/medication?search=asma&lang=${encodeURIComponent(locale)}`]);
      act(() => { root?.unmount(); });
      container?.remove();
      root = null;
    }
  });
});

describe('DatasetSearch — code-system source filter (hds-forms-js#171)', () => {
  const SOURCES = { sources: { ATC: {}, RxNorm: {}, 'SNOMED-CT': {} } };
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
      json: async () => (String(url).endsWith('/sources') ? SOURCES : { medications: searchResponse })
    })));
  });

  function fetched (): string[] {
    return (fetch as any).mock.calls.map((c: any[]) => String(c[0]));
  }

  it('[DSF1] shows one checkbox per source by default, in a row with a stable class', async () => {
    const c = await mount(<DatasetSearch {...base} value={null} onChange={() => {}} />);
    const row = c.querySelector('.hds-dataset-source-filter');
    expect(row).not.toBeNull();
    expect(row!.querySelectorAll('input[type="checkbox"]').length).toBe(3);
    expect(row!.textContent).toBe('ATCRxNormSNOMED-CT');
  });

  it('[DSF2] showSourceFilter={false}: no filter, no /sources fetch, the search covers every source', async () => {
    const c = await mount(<DatasetSearch {...base} value={null} onChange={() => {}} showSourceFilter={false} />);
    expect(c.querySelector('.hds-dataset-source-filter')).toBeNull();
    expect(c.textContent).not.toContain('RxNorm');
    await type(c.querySelector('input')!, 'levo');
    expect(fetched()).toEqual(['https://example.invalid/medication?search=levo&lang=en']);
  });

  it('[DSF3] unticking a source narrows the search to the others', async () => {
    const c = await mount(<DatasetSearch {...base} value={null} onChange={() => {}} />);
    const rx = c.querySelectorAll('.hds-dataset-source-filter input')[1] as HTMLInputElement;
    await act(async () => { rx.click(); });
    await type(c.querySelector('input')!, 'levo');
    expect(fetched().filter(u => !u.endsWith('/sources')).at(-1)).toBe('https://example.invalid/medication?search=levo&system=ATC,SNOMED-CT&lang=en');
  });

  it('[DSF4] HDSFormField passes showSourceFilter to the datasource-search field', async () => {
    const c = await mount(<HDSFormField itemData={itemDefs['medication-coded'].data} itemKey='medication-coded' value={null} onChange={() => {}} showSourceFilter={false} />);
    expect(c.querySelector('.hds-dataset-source-filter')).toBeNull();
    expect(fetched().some(u => u.endsWith('/sources'))).toBe(false);
  });

  it('[DSF5] HDSFormSection: itemCustomizations[itemKey].showSourceFilter false hides it; absent keeps it', async () => {
    const section = (cust?: Record<string, any>) => ({ type: 'permanent' as const, itemKeys: ['medication-coded'], itemCustomizations: cust });
    let c = await mount(<HDSFormSection section={section({ 'medication-coded': { showSourceFilter: false } })} onSubmit={() => {}} />);
    expect(c.querySelector('input[type="text"]')).not.toBeNull();
    expect(c.querySelector('.hds-dataset-source-filter')).toBeNull();
    act(() => { root?.unmount(); });
    container?.remove();
    c = await mount(<HDSFormSection section={section()} onSubmit={() => {}} />);
    expect(c.querySelector('.hds-dataset-source-filter')).not.toBeNull();
  });
});

describe('DatasetSearch — label', () => {
  it('ties the field label to the search input', async () => {
    const c = await mount(<DatasetSearch {...base} value={null} onChange={() => {}} />);
    const label = c.querySelector('label')!;
    const input = c.querySelector('input')!;
    expect(label.getAttribute('for')).toBe(input.id);
    expect(input.id).not.toBe('');
  });
});

describe('DatasetSearch — data-model 3.46.0 medication fields', () => {
  const saved = { ...eventTypeDefs };
  beforeEach(() => { Object.assign(eventTypeDefs, eventTypes346); });
  afterEach(() => {
    for (const k of Object.keys(eventTypeDefs)) delete eventTypeDefs[k];
    Object.assign(eventTypeDefs, saved);
  });

  function labels (c: HTMLElement): string[] {
    return Array.from(c.querySelectorAll('label, legend')).map(e => e.textContent || '');
  }

  it('asks for the dose only: no status, reason, timing or course input', async () => {
    const c = await mount(<DatasetSearch {...base} value={{ drug: LEVO }} onChange={() => {}} />);
    const shown = labels(c);
    expect(shown).toContain('Dose Value');
    for (const hidden of ['Status', 'Skip Reason', 'Stop Reason', 'Bounds', 'Time Of Day', 'When', 'Duration']) {
      expect(shown).not.toContain(hidden);
    }
  });

  it('hides the order status of a prescription', async () => {
    const c = await mount(<DatasetSearch {...base} eventType='medication/prescription-v1' value={{ drug: LEVO }} onChange={() => {}} />);
    const shown = labels(c);
    expect(shown).toContain('Dose Value');
    for (const hidden of ['Status', 'Status Changed', 'Stop Reason', 'Bounds']) {
      expect(shown).not.toContain(hidden);
    }
  });

  it('keeps hidden values when the dose is edited', async () => {
    const onChange = vi.fn();
    const value = {
      drug: LEVO,
      intake: { doseValue: 50, timeOfDay: ['08:00'], when: ['morning'], bounds: { duration: 30, durationUnit: 'd' } },
      status: 'skipped',
      skipReason: 'forgot'
    };
    const c = await mount(<DatasetSearch {...base} value={value} onChange={onChange} />);
    const dose = c.querySelector('input[type="number"]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(dose), 'value')!.set!;
      setter.call(dose, '75');
      dose.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith({ ...value, intake: { ...value.intake, doseValue: 75 } });
  });

  it('lists the hidden top-level keys; types without hiding are unchanged', () => {
    expect(getCompanionSchema('medication/coded-v1')).toMatchObject({
      datasourceProp: 'drug',
      companions: [{ key: 'intake' }],
      hidden: ['status', 'skipReason', 'stopReason']
    });
    expect(Object.keys(getCompanionSchema('medication/prescription-v1')!.companions[0].schema.properties)).toEqual(['doseValue']);
    eventTypeDefs['treatment/coded-v1'] = { type: 'object', required: ['regimen'], properties: { regimen: { type: 'object' }, count: { type: 'number' }, notes: { type: 'string' } } };
    expect(getCompanionSchema('treatment/coded-v1')).toMatchObject({ companions: [{ key: 'count' }, { key: 'notes' }], hidden: [] });
  });

  it('hides the contrast of a coded procedure (data-model 4.98.0)', () => {
    eventTypeDefs['procedure/coded-v1'] = {
      type: 'object',
      required: ['procedure'],
      properties: {
        procedure: { type: 'object' },
        count: { type: 'integer' },
        contrast: { type: 'object', properties: { medium: { type: 'string', enum: ['oil-based', 'water-soluble'] }, agent: { type: 'object' } } },
        notes: { type: 'string' }
      }
    };
    expect(getCompanionSchema('procedure/coded-v1')).toMatchObject({
      datasourceProp: 'procedure',
      companions: [{ key: 'count' }, { key: 'notes' }],
      hidden: ['contrast']
    });
  });
});

describe('ItemSearchPicker — accessibility (B-2026-10-27-11)', () => {
  const items = [{ key: 'body-weight', label: 'Weight' }, { key: 'body-height', label: 'Height' }];

  it('names the search box with a default label', async () => {
    const c = await mount(<ItemSearchPicker items={items} onSelect={() => {}} />);
    expect(c.querySelector('input')!.getAttribute('aria-label')).toBe('Search items');
  });

  it('takes a host label', async () => {
    const c = await mount(<ItemSearchPicker items={items} onSelect={() => {}} searchLabel='Chercher une donnée' />);
    expect(c.querySelector('input')!.getAttribute('aria-label')).toBe('Chercher une donnée');
  });

  it('draws count badges in gray-700 on gray-200 (≥ 4.5:1)', async () => {
    const c = await mount(<ItemSearchPicker items={items} onSelect={() => {}} />);
    const badge = c.querySelector('span.rounded-full')!;
    expect(badge.className).toContain('text-gray-700');
    expect(badge.className).not.toContain('text-gray-500');
  });
});
