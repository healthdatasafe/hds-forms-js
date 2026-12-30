import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

/**
 * The data model's `number.plausible` envelope comes before the local ranges (site-agents#94 follow-up): a lab value
 * outside its sourced envelope is warned about, and an item the model has no envelope for keeps the local ranges.
 * The model is mocked: `plausibleRange` answers as hds-lib's `HDSItemDef.plausibleRange` does.
 */
const envelopes: Record<string, Record<string, { min: number, max: number }>> = {
  'body-blood-glucose-fasting': { 'concentration/mg-dl': { min: 2, max: 2375 } },
  // an envelope on an item that also has a local range: the model's wins
  'body-heart-rate': { 'frequency/bpm': { min: 10, max: 400 } }
};

vi.mock('hds-lib', () => ({
  localizeText: (t: any) => (typeof t === 'string' ? t : (t?.en ?? '')),
  getHDSModel: () => ({
    itemsDefs: {
      forKey: (key: string) => (envelopes[key] || key === 'body-weight')
        ? { plausibleRange: (type: string) => envelopes[key]?.[type] ?? null }
        : null
    },
    eventTypes: { getEventTypeDefinition: () => undefined, getEventTypeExtra: () => undefined }
  }),
  HDSSettings: { isHooked: false, get: () => undefined },
  HDSProfile: { isHooked: false },
  appTemplates: {},
  getPreferredInput: () => undefined
}));

const { plausibilityWarnings, modelPlausibleRange } = await import('../src/schema/plausibility');
const { HDSFormField } = await import('../src/components/HDSFormField');

describe('plausibilityWarnings: the model envelope first', () => {
  it('reads the envelope of the item in the unit', () => {
    expect(modelPlausibleRange('body-blood-glucose-fasting', 'concentration/mg-dl')).toEqual({ min: 2, max: 2375 });
    expect(modelPlausibleRange('body-blood-glucose-fasting', 'concentration/mmol-l')).toBeNull();
    expect(modelPlausibleRange('no-such-item', 'concentration/mg-dl')).toBeNull();
  });

  it('warns on a lab value outside its envelope, bounds included as plausible', () => {
    expect(plausibilityWarnings('body-blood-glucose-fasting', 3000, 'concentration/mg-dl'))
      .toEqual([{ code: 'range', value: 3000, min: 2, max: 2375 }]);
    expect(plausibilityWarnings('body-blood-glucose-fasting', 2375, 'concentration/mg-dl')).toEqual([]);
    expect(plausibilityWarnings('body-blood-glucose-fasting', 2, 'concentration/mg-dl')).toEqual([]);
    expect(plausibilityWarnings('body-blood-glucose-fasting', 1, 'concentration/mg-dl')).toHaveLength(1);
  });

  it('says nothing in a unit the model has no envelope for', () => {
    expect(plausibilityWarnings('body-blood-glucose-fasting', 3000, 'concentration/mmol-l')).toEqual([]);
  });

  it('prefers the model envelope to a local range', () => {
    expect(plausibilityWarnings('body-heart-rate', 300, 'frequency/bpm')).toEqual([]);
    expect(plausibilityWarnings('body-heart-rate', 300, 'frequency/bpm', { envelope: null }))
      .toEqual([{ code: 'range', value: 300, min: 25, max: 250 }]);
  });

  it('keeps the local ranges, adult included, where the model has no envelope', () => {
    expect(plausibilityWarnings('body-weight', 400, 'mass/kg')).toHaveLength(1);
    expect(plausibilityWarnings('body-weight', 12, 'mass/kg', { ageYears: 40 })).toEqual([{ code: 'range', value: 12, min: 30, max: 350 }]);
  });

  it('takes an envelope passed by the host', () => {
    expect(plausibilityWarnings('anything', 5, 'ratio/generic', { envelope: { min: 0, max: 1 } }))
      .toEqual([{ code: 'range', value: 5, min: 0, max: 1 }]);
  });

  it('shows the warning under the field', () => {
    const glucose: any = { type: 'number', label: { en: 'Fasting glucose' }, streamId: 'body-blood-glucose', eventType: 'concentration/mg-dl' };
    const render = (value: number) => renderToStaticMarkup(<HDSFormField onChange={() => {}} itemData={glucose} itemKey='body-blood-glucose-fasting' value={value} />);
    expect(render(3000)).toContain('data-hds-plausibility');
    expect(render(95)).not.toContain('data-hds-plausibility');
  });
});
