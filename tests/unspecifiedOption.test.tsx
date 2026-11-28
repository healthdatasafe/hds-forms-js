// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * data-model 4.58.0 marks two options `unspecified: true`: bleeding 0.5 "Bleeding (amount not stated)" on a numeric
 * scale, importer-only, and sexual activity `unspecified` on a string select, a true answer offered at entry.
 */
vi.mock('hds-lib', () => ({
  localizeText: (t: any) => (typeof t === 'string' ? t : (t?.en ?? '')),
  durationToLabel: (s: number) => `${s} s`,
  getHDSModel: () => ({
    datasources: { forKey: () => undefined },
    eventTypes: { getEventTypeDefinition: () => undefined, getEventTypeExtra: () => undefined }
  }),
  HDSSettings: { isHooked: false, get: () => undefined },
  appTemplates: {},
  getPreferredInput: () => undefined
}));

const { HDSFormField } = await import('../src/components/HDSFormField');

const bleeding: any = {
  type: 'select',
  eventType: 'ratio/proportion',
  label: { en: 'Bleeding' },
  options: [
    { value: 0, label: { en: 'None' } },
    { value: 0.35, label: { en: 'Light' } },
    { value: 0.55, label: { en: 'Moderate' } },
    { value: 0.5, label: { en: 'Bleeding (amount not stated)' }, unspecified: true }
  ]
};
const sexualActivity: any = {
  type: 'select',
  eventType: 'reproductive-sexuality/detailed',
  label: { en: 'Sexual activity' },
  options: [
    { value: 'protected', label: { en: 'Protected' } },
    { value: 'unspecified', label: { en: 'Intercourse, protection not stated' }, unspecified: true }
  ]
};

let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; });
async function mount (node: React.ReactNode): Promise<HTMLElement> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root!.render(node); });
  return container;
}
const optionTexts = (c: HTMLElement) => [...c.querySelectorAll('option')].map(o => o.textContent).filter(t => t !== '--');

describe('an option marked unspecified', () => {
  it('[UNSP1] numeric select: hidden from entry', async () => {
    const c = await mount(<HDSFormField itemData={bleeding} value={null} onChange={() => {}} />);
    expect(optionTexts(c)).toEqual(['None', 'Light', 'Moderate']);
  });

  it('[UNSP2] numeric select: shown with its label when it is the stored value', async () => {
    const c = await mount(<HDSFormField itemData={bleeding} value={0.5} onChange={() => {}} />);
    expect(optionTexts(c)).toEqual(['None', 'Light', 'Moderate', 'Bleeding (amount not stated)']);
    expect((c.querySelector('select') as HTMLSelectElement).value).toBe('0.5');
  });

  it('[UNSP3] string select: offered', async () => {
    const c = await mount(<HDSFormField itemData={sexualActivity} value={null} onChange={() => {}} />);
    expect(optionTexts(c)).toEqual(['Protected', 'Intercourse, protection not stated']);
  });
});
