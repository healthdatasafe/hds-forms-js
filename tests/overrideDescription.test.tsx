import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { HDSFormField } from '../src/components/HDSFormField';

/**
 * A form that rewrites an item's question owns the text under it: the item's own description is not shown under
 * another question (the EQ-5D-5L preset overrides EuroQol's questions, and a licensed instrument must not be
 * modified). An override description is shown; with no question override the item's description is kept.
 */
const item: any = {
  type: 'select',
  label: { en: 'Mobility' },
  description: { en: 'HDS item description' },
  options: [
    { value: 0, label: { en: 'No problems' } },
    { value: 1, label: { en: 'Unable' } }
  ]
};

const render = (labelOverrides?: any) =>
  renderToStaticMarkup(<HDSFormField itemData={item} value={0} onChange={() => {}} labelOverrides={labelOverrides} />);

describe('[OVD] item description under an overridden question', () => {
  it('[OVD1] no override: the item description is shown', () => {
    expect(render()).toContain('HDS item description');
  });

  it('[OVD2] a question override hides the item description', () => {
    const html = render({ question: { en: 'MOBILITY' } });
    expect(html).toContain('MOBILITY');
    expect(html).not.toContain('HDS item description');
  });

  it('[OVD3] an override description is shown with the overridden question', () => {
    const html = render({ question: { en: 'MOBILITY' }, description: { en: 'Form text' } });
    expect(html).toContain('Form text');
    expect(html).not.toContain('HDS item description');
  });

  it('[OVD4] an override of options only keeps the item description', () => {
    const html = render({ options: { 0: { en: 'I have no problems walking' } } });
    expect(html).toContain('I have no problems walking');
    expect(html).toContain('HDS item description');
  });

  it('[OVD5] a single-entry override array follows the same rule', () => {
    expect(render([{ question: { en: 'MOBILITY' }, source: { contactName: 'Dr. A' } }])).not.toContain('HDS item description');
  });

  it('[OVD6] several forms: each rendering follows its own override', () => {
    const html = render([
      { question: { en: 'MOBILITY' }, source: { contactName: 'Dr. A' } },
      { options: { 1: { en: 'Cannot walk' } }, source: { contactName: 'Dr. B' } }
    ]);
    expect(html).toContain('MOBILITY');
    expect(html.split('HDS item description').length - 1).toBe(1);
  });
});
