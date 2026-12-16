// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { applyDependencies, fieldShown } from '../src/components/fields/compositeDependencies';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * A composite follows its eventType's `dependencies` (data-model 4.92.0 `nutrition/regimen-v1`): `diets` only on a
 * `kind: diet` line (schema form), `dailyEnergyValue` and its one-option `dailyEnergyUnit` together (array form).
 */
const regimenSchema = {
  type: 'object',
  required: ['kind'],
  properties: {
    kind: { type: 'string', enum: ['diet', 'supplement', 'enteral'] },
    diets: { type: 'array', items: { type: 'string', enum: ['normal', 'low-fat'] } },
    name: { type: 'string', minLength: 1 },
    dailyEnergyValue: { type: 'number', minimum: 0 },
    dailyEnergyUnit: { type: 'string', enum: ['energy/kcal'] }
  },
  dependencies: {
    dailyEnergyValue: ['dailyEnergyUnit'],
    dailyEnergyUnit: ['dailyEnergyValue'],
    diets: { properties: { kind: { enum: ['diet'] } } }
  }
};

vi.mock('hds-lib', () => ({
  localizeText: (t: any) => (typeof t === 'string' ? t : (t?.en ?? '')),
  getHDSModel: () => ({
    datasources: { forKey: () => undefined },
    eventTypes: {
      getEventTypeDefinition: (t: string) => (t === 'nutrition/regimen-v1' ? regimenSchema : undefined),
      getEventTypeExtra: () => undefined
    }
  }),
  HDSSettings: { isHooked: false, get: () => undefined },
  appTemplates: {},
  getPreferredInput: () => undefined
}));

const { HDSFormField } = await import('../src/components/HDSFormField');

const regimenItem: any = {
  type: 'composite',
  eventType: 'nutrition/regimen-v1',
  label: { en: 'Prescribed nutrition' },
  composite: {
    kind: {
      label: { en: 'Kind' },
      type: 'select',
      options: [{ value: 'diet', label: { en: 'Diet' } }, { value: 'supplement', label: { en: 'Supplement' } }, { value: 'enteral', label: { en: 'Tube feeding' } }]
    },
    diets: {
      label: { en: 'Type of diet' },
      type: 'multi-select',
      canBeNull: true,
      options: [{ value: 'normal', label: { en: 'Normal' } }, { value: 'low-fat', label: { en: 'Low fat' } }]
    },
    name: { label: { en: 'Name' }, type: 'text', canBeNull: true },
    dailyEnergyValue: { label: { en: 'Energy per day' }, type: 'number', canBeNull: true },
    dailyEnergyUnit: { label: { en: 'Unit' }, type: 'select', canBeNull: true, options: [{ value: 'energy/kcal', label: { en: 'kcal' } }] }
  }
};

describe('composite dependencies, pure', () => {
  it('shows a schema-form dependent field only once its condition holds', () => {
    expect(fieldShown('diets', null, regimenSchema)).toBe(false);
    expect(fieldShown('diets', { kind: 'supplement' }, regimenSchema)).toBe(false);
    expect(fieldShown('diets', { kind: 'diet' }, regimenSchema)).toBe(true);
    expect(fieldShown('name', null, regimenSchema)).toBe(true);
    expect(fieldShown('diets', { kind: 'supplement' }, undefined)).toBe(true);
  });

  it('pairs a value with its one-option unit, both ways', () => {
    const c = regimenItem.composite;
    expect(applyDependencies({ kind: 'supplement', dailyEnergyValue: 300 }, 'dailyEnergyValue', c, regimenSchema))
      .toEqual({ kind: 'supplement', dailyEnergyValue: 300, dailyEnergyUnit: 'energy/kcal' });
    expect(applyDependencies({ kind: 'supplement', dailyEnergyUnit: 'energy/kcal' }, 'dailyEnergyValue', c, regimenSchema))
      .toEqual({ kind: 'supplement' });
  });

  it('drops a dependent value when its condition goes', () => {
    expect(applyDependencies({ kind: 'supplement', diets: ['low-fat'], name: 'X' }, 'kind', regimenItem.composite, regimenSchema))
      .toEqual({ kind: 'supplement', name: 'X' });
  });
});

let root: Root | null = null;
let container: HTMLElement | null = null;

afterEach(() => {
  act(() => { root?.unmount(); });
  container?.remove();
  root = null;
  container = null;
});

async function mountHost (initial: any, emitted: any[]): Promise<HTMLElement> {
  function Host () {
    const [v, setV] = useState<any>(initial);
    return <HDSFormField itemData={regimenItem} value={v} onChange={(x) => { emitted.push(x); setV(x); }} />;
  }
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root!.render(<Host />); });
  return container;
}

async function setInput (el: HTMLInputElement | HTMLSelectElement, value: string, event: 'input' | 'change'): Promise<void> {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!;
    setter.call(el, value);
    el.dispatchEvent(new Event(event, { bubbles: true }));
  });
}

const hasDiets = (c: HTMLElement) => (c.textContent ?? '').includes('Type of diet');

describe('composite dependencies, on screen (nutrition/regimen-v1)', () => {
  it('shows the diets on a diet line only, and drops them when the kind changes', async () => {
    const emitted: any[] = [];
    const c = await mountHost({ kind: 'diet', diets: ['low-fat'] }, emitted);
    expect(hasDiets(c)).toBe(true);
    const kind = c.querySelector('select') as HTMLSelectElement;
    await setInput(kind, 'supplement', 'change');
    expect(emitted.at(-1)).toEqual({ kind: 'supplement' });
    expect(hasDiets(c)).toBe(false);
  });

  it('fills the energy unit with the value', async () => {
    const emitted: any[] = [];
    const c = await mountHost({ kind: 'supplement' }, emitted);
    const energy = c.querySelector('input[type="number"]') as HTMLInputElement;
    await setInput(energy, '300', 'input');
    expect(emitted.at(-1)).toMatchObject({ kind: 'supplement', dailyEnergyValue: 300, dailyEnergyUnit: 'energy/kcal' });
  });
});
