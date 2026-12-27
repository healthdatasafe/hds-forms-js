import { useId, useMemo, useState } from 'react';
import { cmcConversation, getHDSModel, labUnitText, localizeText, shiftDecimal } from 'hds-lib';
import type { ConversationItem, ValueCorrection } from 'hds-lib';
import { registry, stampChoices } from 'hds-feminine-cycle-ui';
import { HDSFormField } from '../components/HDSFormField';
import { StampGridPicker } from '../components/StampGridPicker';
import { STAMP_ITEM_KEY, stampOf } from './stamps';
import { itemLabel, tx } from './labels';
import { correctedClientData } from './answers';
import { btn, cx, small } from './ui';

export interface ValueCorrectionEditorProps {
  /** The proposal she corrects: its item stays, its value (and unit, when the item offers several) changes */
  proposal: { itemKey: string; type: string; content: unknown; clientData?: Record<string, unknown> };
  busy?: boolean;
  onSubmit: (c: ValueCorrection) => void;
  onCancel: () => void;
  className?: string;
}

/** The content in one spelling: keys in order; an observation of a method by its method, reading and annotations */
function spelled (content: unknown): string {
  const source = (content as any)?.source;
  if (typeof source?.key === 'string' && source.sourceData != null) {
    const data = source.sourceData;
    const reading = typeof data === 'object' && Object.keys(data).length === 1 ? Object.values(data)[0] : data;
    return JSON.stringify(['source', source.key, reading, ordered(source.annotations ?? {})]);
  }
  return JSON.stringify(ordered(content));
}

function ordered (v: unknown): unknown {
  if (Array.isArray(v)) return v.map(ordered);
  if (v == null || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, ordered(x)]));
}

const sameContent = (a: unknown, b: unknown): boolean => spelled(a) === spelled(b);

/** The unit select's option for the printed unit: never an event type (those have a `/`) */
const PRINTED = 'printed-unit';

type Proposal = ValueCorrectionEditorProps['proposal'];

/** A figure as she types it, in dot decimal ("1,9" → "1.9": hds-lib throws `rescale-not-a-decimal` on a comma) */
const dotDecimal = (figure: string): string => figure.trim().replace(',', '.');

/**
 * Her correction typed in the printed unit of a value rescaled by its item (data-model 4.101.0, hds-lib
 * `correctionInPrintedUnit`): the item's entry applied to her figure, `hdsRescaledFrom` rewritten to it. Without the
 * flag and interpretation, as any correction. Null when the proposal is not a rescaled value whose key passes the
 * check; throws on a figure that is not a decimal number.
 */
function printedCorrection (proposal: Proposal, figure: string): ValueCorrection | null {
  const c = cmcConversation.correctionInPrintedUnit({ content: { proposal } } as unknown as ConversationItem, dotDecimal(figure));
  if (c == null) return null;
  const clientData = { ...(c.clientData ?? {}) };
  delete clientData.hdsFlag;
  delete clientData.hdsInterpretation;
  return { ...c, clientData };
}

/** The printed figure and unit (as text, `ug/L` → `µg/L`) of a rescaled proposal whose key passes the check, else null */
function printedOf (proposal: Proposal): { figure: string; unit: string } | null {
  const key = proposal.clientData?.hdsRescaledFrom as { value?: unknown; unit?: unknown } | undefined;
  if (key == null || typeof key.value !== 'number' || typeof key.unit !== 'string') return null;
  try {
    const figure = shiftDecimal(String(key.value), 0);
    if (printedCorrection(proposal, figure) == null) return null;
    return { figure, unit: labUnitText({ unit: key.unit }) ?? key.unit };
  } catch {
    return null;
  }
}

/**
 * The value as she corrects it, with the item's own field (hds-forms `HDSFormField`, prefilled with the proposal) and
 * the item's units. Returns a `ValueCorrection` checked like a proposal (hds-lib `checkValueProposal`, R9); the host
 * writes it through `acceptProposedValues` (with `hdsExtraction.corrected`), never directly. The proposal's flag and
 * interpretation are not carried (they were about the printed value), its reference range only in the same unit. An
 * observation of a charting method is corrected in the method it was read in, whatever her own is: the document's words.
 * A value rescaled by its item (data-model 4.101.0, a valid `hdsRescaledFrom`) is corrected in the unit printed on her
 * document, prefilled with the printed figure (CONVERSATION.md § A value rescaled by its item); the item's own units
 * stay offered, and a correction in one of them carries no key.
 */
export function ValueCorrectionEditor ({ proposal, busy = false, onSubmit, onCancel, className }: ValueCorrectionEditorProps) {
  const unitId = useId();
  const figureId = useId();
  const itemDef = useMemo(() => {
    try { return getHDSModel().itemsDefs.forKey(proposal.itemKey, false); } catch { return null; }
  }, [proposal.itemKey]);
  const units: Array<{ value: string; label: unknown }> = (itemDef?.data as any)?.variations?.eventType?.options ?? [];
  const printed = useMemo(() => printedOf(proposal), [proposal]);
  const [type, setType] = useState(printed != null ? PRINTED : proposal.type);
  const [value, setValue] = useState<unknown>(proposal.content);
  const [figure, setFigure] = useState(printed?.figure ?? '');
  const [error, setError] = useState(false);

  // 0.88.0: a box's stamp (data-model 4.78.0) is corrected with the method's stamps, not the item's field (`imported`)
  const stamp = proposal.itemKey === STAMP_ITEM_KEY ? stampOf(proposal) : null;
  const stampRep = stamp != null ? registry.get(stamp.method) : undefined;
  if (itemDef == null || (stamp != null && stampRep == null)) return null;
  const inPrinted = printed != null && type === PRINTED;
  let typed: ValueCorrection | null = null;
  let blocked: 'correct.incomplete' | 'correct.unchanged' | 'correct.notANumber' | null;
  if (inPrinted) {
    try {
      typed = dotDecimal(figure) === '' ? null : printedCorrection(proposal, figure);
      blocked = typed == null ? 'correct.incomplete' : Number(dotDecimal(figure)) === Number(printed.figure) ? 'correct.unchanged' : null;
    } catch {
      blocked = 'correct.notANumber';
    }
  } else {
    blocked = value == null || value === '' ? 'correct.incomplete' : type === proposal.type && sameContent(value, proposal.content) ? 'correct.unchanged' : null;
  }
  const readMethod = (proposal.content as any)?.source?.key;
  const choices = (printed != null ? 1 : 0) + units.length;

  const submit = (): void => {
    if (blocked != null) return;
    const correction: ValueCorrection | null = inPrinted ? typed : { itemKey: proposal.itemKey, type, content: value, clientData: correctedClientData(proposal, type) };
    if (correction == null || cmcConversation.checkValueProposal(correction) != null) { setError(true); return; }
    setError(false);
    onSubmit(correction);
  };

  return (
    <form className={cx('mt-2 space-y-3', className)} onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <p className='text-sm font-semibold'>{tx('correctTitle')}</p>
      {choices > 1 && (
        <div>
          <label htmlFor={unitId} className='mb-1 block text-sm font-medium'>{tx('unit')}</label>
          <select id={unitId} value={type} onChange={(e) => { setType(e.target.value); setError(false); }} className='h-11 w-full rounded-md border border-gray-300 bg-white px-2 text-sm dark:border-gray-600 dark:bg-gray-800'>
            {printed != null && <option value={PRINTED}>{tx('correct.printedUnitOption', { unit: printed.unit })}</option>}
            {units.map((u) => <option key={u.value} value={u.value}>{localizeText(u.label as any) ?? u.value}</option>)}
          </select>
        </div>
      )}
      {inPrinted
        ? (
          // data-model 4.101.0: her figure as on her document, in the printed unit; hds-lib applies the item's entry to it
          <div data-printed-unit-field=''>
            <label htmlFor={figureId} className='mb-1 block text-sm font-medium'>{itemLabel(proposal.itemKey) ?? tx('correctTitle')}</label>
            <div className='flex items-center gap-2'>
              <input id={figureId} type='text' inputMode='decimal' autoComplete='off' value={figure} aria-describedby={`${figureId}-hint`} onChange={(e) => { setFigure(e.target.value); setError(false); }} className='h-11 w-40 rounded-md border border-gray-300 bg-white px-2 text-sm dark:border-gray-600 dark:bg-gray-800' />
              <span className='text-sm' data-printed-unit=''>{printed.unit}</span>
            </div>
            <p id={`${figureId}-hint`} className={cx(small, 'mt-1')}>{tx('correct.printedUnit', { unit: printed.unit })}</p>
          </div>
          )
        : stamp != null
        ? (
          // 0.88.0 (4.78.0): a box's stamp, picked among the method's stamps as its chart draws them; 0.89.0 (4.79.0): all of
          // them, yellow included, whatever her preference: the correction is what her chart shows
          <StampGridPicker
            representationId={stamp.method}
            mode='stamp'
            options={stampChoices(stampRep!).map((c) => ({ value: c.id, label: c.label }))}
            value={stampOf({ content: value })?.stamp}
            onChange={(id) => { setValue({ ...(proposal.content as object), stamp: id }); setError(false); }}
          />
          )
        : <HDSFormField itemData={itemDef.data as any} itemKey={proposal.itemKey} value={value} onChange={(v) => { setValue(v); setError(false); }} eventType={type} inputMethod={typeof readMethod === 'string' ? readMethod : undefined} prefilled={false} />}
      {error && <p className={cx(small, 'text-red-700 dark:text-red-400')} role='alert'>{tx('failed')}</p>}
      <div className='flex flex-wrap gap-2'>
        <button type='submit' className={btn.primary} disabled={busy || blocked != null}>{tx('save')}</button>
        <button type='button' className={btn.ghost} disabled={busy} onClick={onCancel}>{tx('cancel')}</button>
      </div>
      <p className={small} role='status'>{blocked != null ? tx(blocked) : ''}</p>
    </form>
  );
}
