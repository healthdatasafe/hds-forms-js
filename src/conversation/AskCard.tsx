import { useState, type ReactNode } from 'react';
import { cmcConversation } from 'hds-lib';
import type { ProposedValueView, ValueCorrection } from 'hds-lib';
import { AnchoredDocumentView, type AnchoredDocumentSource } from './AnchoredDocumentView';
import type { PdfJsLike } from './pdfjs';
import { itemLabel, lineText, proposalText, tx } from './labels';
import { anchorOn } from './rowBlock';
import { ValueCorrectionEditor } from './ValueCorrectionEditor';
import { btn, cx, small } from './ui';

export interface AskCardProps {
  /** One box's open asks (hds-lib `askBoxOf`), never another box's: what one answer covers */
  asks: ProposedValueView[];
  /** Her answers may be sent (actions present, nothing running) */
  can: boolean;
  /** Her app may write values (not a managed session without a role) */
  writes: boolean;
  /** "Yes, as read": `confirm` on every ask of the box */
  onConfirm: (candidateIds: string[]) => void;
  /** "Correct" on one part of the box */
  onCorrect: (candidateId: string, correction: ValueCorrection) => void;
  /** "Not sure": `skip` on every ask of the box */
  onSkip: (candidateIds: string[]) => void;
  /** "Enter this day" on a box without a reading to confirm, its day known: the host's own entry, then `skip` */
  onEnter?: ((candidateIds: string[]) => void) | null;
  /** The crop of the box on her document; null: the host shows its own */
  sourceOf?: ((attachmentId?: string) => AnchoredDocumentSource | null) | null;
  loadPdfJs?: () => Promise<PdfJsLike>;
  pdfOptions?: Record<string, unknown>;
  /** false: no line of its own while its row has no day (the host says it). Default true */
  undatedNote?: boolean;
}

/**
 * A box the document marks unsure (data-model 4.77.0, status `ask`, D110), asked on its own card beside its crop, never in a
 * row's, a day's or a batch's confirm. With a reading for each part: "This box reads {value}. It is marked with a "?" on
 * the chart. Is that right?" Yes, as read · Correct · Not sure. Without (its readings disagree): no Yes, she enters what it
 * says (`onEnter`) or answers Not sure. A part whose row has no day yet is shown, never answered.
 */
export function AskCard ({ asks: given, can, writes, onConfirm, onCorrect, onSkip, onEnter, sourceOf, loadPdfJs, pdfOptions, undatedNote = true }: AskCardProps) {
  const [correcting, setCorrecting] = useState<string | null>(null);
  // 0.87.1: once the box is proposed on its day, its undated twin (still there until the work is done) is not asked
  const dated = given.some((pv) => typeof pv.item.content.proposal?.time === 'number');
  const asks = dated ? given.filter((pv) => !cmcConversation.isUndatedGridValue(pv.item.content)) : given;
  if (asks.length === 0) return null;
  const first = asks[0].item.content;
  const ids = asks.map((pv) => pv.candidateId);
  const value = [...new Set(asks.map((pv) => pv.item.content.printed?.value).filter((v): v is string => typeof v === 'string' && v !== ''))].join(' / ');
  const reading = asks.every((pv) => pv.item.content.proposal != null);
  const undated = asks.some((pv) => cmcConversation.isUndatedGridValue(pv.item.content));
  const known = asks.every((pv) => pv.item.content.reason === cmcConversation.REASON_MARKED_UNSURE);
  const text = !known ? tx('ask.unknown') : reading ? tx('ask.marked-unsure', { value }) : tx('ask.marked-unsure.noProposal', { value });
  const anchor = anchorOn(first.anchor, first.about);
  const editing = correcting != null ? asks.find((pv) => pv.candidateId === correcting) ?? null : null;

  let answers: ReactNode = null;
  if (editing != null && editing.item.content.proposal != null) {
    answers = (
      <ValueCorrectionEditor
        proposal={editing.item.content.proposal}
        busy={!can}
        onSubmit={(correction) => onCorrect(editing.candidateId, correction)}
        onCancel={() => setCorrecting(null)}
      />
    );
  } else if (undated) {
    answers = undatedNote ? <p className={small} data-ask-undated=''>{tx('chart.undatedValues')}</p> : null;
  } else {
    answers = (
      <div className='flex flex-wrap gap-2'>
        {reading && <button type='button' className={btn.primary} disabled={!writes} data-ask-confirm='' onClick={() => onConfirm(ids)}>{tx('ask.confirm')}</button>}
        {reading && asks.map((pv) => (
          <button
            key={pv.candidateId} type='button' className={btn.outline} disabled={!writes}
            aria-label={asks.length > 1 ? tx('chart.changeOne', { line: partText(pv) }) : undefined}
            onClick={() => setCorrecting(pv.candidateId)}
          >
            {tx('correct')}
          </button>
        ))}
        {!reading && onEnter != null && <button type='button' className={btn.primary} disabled={!can} data-ask-enter='' onClick={() => onEnter(ids)}>{tx('chart.enterIt')}</button>}
        <button type='button' className={btn.ghost} disabled={!can} data-ask-skip='' onClick={() => onSkip(ids)}>{tx('ask.skip')}</button>
      </div>
    );
  }

  return (
    <div className='space-y-2' data-ask-card={ids.join(',')}>
      <p className='text-sm'>
        <span className='font-medium'>{lineText({ ...first, printed: undefined })}</span>
        <span className='ml-2 rounded bg-amber-100 px-1 text-xs font-medium text-amber-800 dark:bg-amber-900 dark:text-amber-200' data-ask-badge=''>{tx('reason.marked-unsure')}</span>
      </p>
      <p className='text-sm' data-ask-text=''>{text}</p>
      {reading && (
        <ul className='space-y-1'>
          {asks.map((pv) => <li key={pv.candidateId} className={cx(small)}>{partText(pv)}</li>)}
        </ul>
      )}
      {answers}
      {sourceOf != null && (
        <AnchoredDocumentView
          source={sourceOf(anchor?.attachmentId)}
          anchor={anchor != null ? { page: anchor.page, bbox: anchor.bbox } : null}
          label={lineText(first)}
          loadPdfJs={loadPdfJs}
          pdfOptions={pdfOptions}
        />
      )}
    </div>
  );
}

/** "Would be saved as {item}: {value}" for one part, else its line */
function partText (pv: ProposedValueView): string {
  const p = pv.item.content.proposal;
  const item = p != null ? itemLabel(p.itemKey) : null;
  const value = p != null ? proposalText(p) : null;
  return item != null && value != null ? tx('wouldSave', { item, value }) : lineText(pv.item.content);
}
