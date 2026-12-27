// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * A value rescaled by its item (data-model 4.101.0, hds-lib 2.145.0): total cholesterol printed `1,85 g/L`, proposed
 * 185 mg/dL with `hdsRescaledFrom: { value: 1.85, unit: 'g/L' }`. R9's refusal said, "printed …" beside the value, and
 * her correction typed in the printed unit.
 */
let lang: 'en' | 'fr' = 'en';
const ITEM = 'body-blood-serum-cholesterol-total';
const PLAIN = 'body-blood-serum-ferritin';
const MG = 'concentration/mg-dl';
const MMOL = 'concentration/mmol-l';
const itemDef = {
  key: ITEM,
  data: {
    type: 'number',
    label: { en: 'Total cholesterol', fr: 'Cholestérol total' },
    streamId: ITEM,
    variations: { eventType: { options: [{ value: MG, label: { en: 'mg/dL' } }, { value: MMOL, label: { en: 'mmol/L' } }] } }
  },
  rescaleEntries: [{ from: 'g/L', to: MG, factor: 100 }, { from: 'ug/mL', to: MG, factor: 0.1 }]
};
const plainDef = { key: PLAIN, data: { type: 'number', label: { en: 'Ferritin' }, streamId: PLAIN, eventType: 'concentration/ug-l' }, rescaleEntries: [] };
const defs: Record<string, any> = { [ITEM]: itemDef, [PLAIN]: plainDef };

vi.mock('hds-lib', async (importOriginal) => {
  const real: any = await importOriginal();
  return {
    ...real,
    localizeText: (t: any) => (typeof t === 'string' ? t : (t?.[lang] ?? t?.en ?? '')),
    getHDSModel: () => ({
      itemsDefs: { forKey: (k: string) => defs[k] ?? null },
      eventTypes: { getEventTypeDefinition: () => null }
    }),
    eventToShortText: (e: any) => `${e.content} ${e.type.split('/')[1]}`,
    cmcConversation: {
      ...real.cmcConversation,
      checkValueProposal: () => null,
      // hds-lib's own reads the loaded pack: the same steps on this test's item (its pure `checkRescaledFrom` and `rescalePrinted`)
      correctionInPrintedUnit: (pv: any, value: string | number) => {
        const p = pv?.content?.proposal;
        const key = p?.clientData?.hdsRescaledFrom;
        if (p == null || key == null || !real.checkRescaledFrom(defs[p.itemKey], p.type, p.content, key)) return null;
        const r = real.rescalePrinted(defs[p.itemKey], value, key.unit);
        if (r == null || r.eventType !== p.type) return null;
        const { hdsRescaledFrom: _k, ...rest } = p.clientData;
        return { itemKey: p.itemKey, type: r.eventType, content: r.content, clientData: { ...rest, hdsRescaledFrom: r.hdsRescaledFrom } };
      }
    }
  };
});

const { blockText } = await import('../src/conversation/conversationRun');
const { CONVERSATION_TEXTS } = await import('../src/conversation/conversationTexts');
const { proposalText } = await import('../src/conversation/labels');
const { correctedClientData } = await import('../src/conversation/answers');
const { ValueCorrectionEditor } = await import('../src/conversation/ValueCorrectionEditor');

const proposal = (over: Record<string, any> = {}, cd: Record<string, any> = {}) => ({
  itemKey: ITEM,
  type: MG,
  content: 185,
  clientData: { hdsTimePrecision: 'day', hdsRefRange: { lowerLimit: 150, upperLimit: 200, text: '1,50 - 2,00' }, hdsFlag: 'H', hdsRescaledFrom: { value: 1.85, unit: 'g/L' }, ...cd },
  ...over
});

let root: Root | null = null;
let container: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  lang = 'en';
});
async function edit (p: any, onSubmit: (c: any) => void = () => {}): Promise<HTMLElement> {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root!.render(<ValueCorrectionEditor proposal={p} onSubmit={onSubmit} onCancel={() => {}} />); });
  for (let i = 0; i < 3; i++) await act(async () => {});
  return container;
}
const save = (c: HTMLElement) => Array.from(c.querySelectorAll('button')).find((b) => b.textContent === 'Save') as HTMLButtonElement;
const said = (c: HTMLElement) => c.querySelector('p[role="status"]')!.textContent;
const figureInput = (c: HTMLElement) => c.querySelector<HTMLInputElement>('[data-printed-unit-field] input');
async function type (c: HTMLElement, text: string): Promise<void> {
  const input = figureInput(c)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('[RSF] a value rescaled by its item (data-model 4.101.0)', () => {
  it('[RSF1] R9\'s refusal rescaled-from is said, in every locale the lib ships', () => {
    expect(blockText('rescaled-from', 'Lab')).toBe('What was printed does not match the value proposed: it cannot be saved as it is.');
    expect(blockText('rescaled-from', 'Lab')).not.toBe(blockText('unknown-type', 'Lab'));
    lang = 'fr';
    expect(blockText('rescaled-from', 'Lab')).toContain('Ce qui est imprimé ne correspond pas');
    for (const key of ['block.rescaled-from', 'correct.printedUnit', 'correct.printedUnitOption', 'correct.notANumber', 'rescaledFrom']) {
      for (const l of ['en', 'fr', 'es', 'it', 'pt-BR']) expect((CONVERSATION_TEXTS as any)[key][l], key + ' ' + l).toBeTruthy();
    }
  });

  it('[RSF2] the value as stored says what was printed, only when its key passes the check', () => {
    expect(proposalText(proposal())).toBe('185 mg-dl (printed 1.85 g/L)');
    expect(proposalText(proposal({ content: 46 }, { hdsRescaledFrom: { value: 460, unit: 'ug/mL' } }))).toBe('46 mg-dl (printed 460 µg/mL)');
    lang = 'fr';
    expect(proposalText(proposal())).toBe('185 mg-dl (imprimé 1.85 g/L)');
    lang = 'en';
    // the factor applied twice, a unit the item does not list, an item stored as printed: content wins, nothing said
    expect(proposalText(proposal({ content: 18500 }))).toBe('18500 mg-dl');
    expect(proposalText(proposal({}, { hdsRescaledFrom: { value: 1.85, unit: 'mmol/L' } }))).toBe('185 mg-dl');
    expect(proposalText({ itemKey: PLAIN, type: 'concentration/ug-l', content: 48, clientData: { hdsRescaledFrom: { value: 48, unit: 'ug/L' } } })).toBe('48 ug-l');
    expect(proposalText(proposal({}, { hdsRescaledFrom: undefined }))).toBe('185 mg-dl');
  });

  it('[RSF3] a correction on the stored scale never carries the proposal\'s key', () => {
    expect(correctedClientData(proposal(), MG)).toEqual({ hdsTimePrecision: 'day', hdsRefRange: { lowerLimit: 150, upperLimit: 200, text: '1,50 - 2,00' } });
    expect(correctedClientData(proposal(), MMOL)).toEqual({ hdsTimePrecision: 'day' });
  });

  it('[RSF4] her correction is typed in the printed unit, prefilled with the printed figure; a comma is her decimal point', async () => {
    const out = vi.fn();
    const c = await edit(proposal(), out);
    expect(figureInput(c)!.value).toBe('1.85');
    expect(c.querySelector('[data-printed-unit]')!.textContent).toBe('g/L');
    expect(c.textContent).toContain('As printed on your document, in g/L.');
    const select = c.querySelector('select')!;
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['g/L (as printed)', 'mg/dL', 'mmol/L']);
    expect(select.value).toBe('printed-unit');
    expect([save(c).disabled, said(c)]).toEqual([true, 'Nothing is changed yet.']);
    await type(c, '1,850');
    expect([save(c).disabled, said(c)]).toEqual([true, 'Nothing is changed yet.']);
    await type(c, '1,9');
    expect([save(c).disabled, said(c)]).toEqual([false, '']);
    await act(async () => { c.querySelector('form')!.requestSubmit(); });
    // the item's entry applied on the digits, the key rewritten to her figure, the printed unit kept; no flag
    expect(out).toHaveBeenCalledWith({
      itemKey: ITEM,
      type: MG,
      content: 190,
      clientData: { hdsTimePrecision: 'day', hdsRefRange: { lowerLimit: 150, upperLimit: 200, text: '1,50 - 2,00' }, hdsRescaledFrom: { value: 1.9, unit: 'g/L' } }
    });
  });

  it('[RSF5] a figure that is not a number, or none, is never sent', async () => {
    const out = vi.fn();
    const c = await edit(proposal(), out);
    await type(c, '1.9.3');
    expect([save(c).disabled, said(c)]).toEqual([true, 'This is not a number.']);
    await type(c, 'abc');
    expect(said(c)).toBe('This is not a number.');
    await type(c, ' ');
    expect([save(c).disabled, said(c)]).toEqual([true, 'The value is not complete yet.']);
    await act(async () => { c.querySelector('form')!.requestSubmit(); });
    expect(out).not.toHaveBeenCalled();
  });

  it('[RSF6] one of the item\'s own units leaves the printed field; a proposal whose key fails is corrected as any other', async () => {
    const c = await edit(proposal());
    const select = c.querySelector('select')!;
    await act(async () => {
      select.value = MMOL;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(figureInput(c)).toBeNull();
    act(() => root?.unmount());
    container?.remove();
    const failed = await edit(proposal({ content: 18500 }));
    expect(figureInput(failed)).toBeNull();
    expect(Array.from(failed.querySelector('select')!.options).map((o) => o.textContent)).toEqual(['mg/dL', 'mmol/L']);
  });
});
