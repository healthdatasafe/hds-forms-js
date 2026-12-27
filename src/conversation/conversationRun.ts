import { useCallback, useRef, useState } from 'react';
import { corrections } from 'hds-lib';
import type { cmcConversation, CorrectionLike, ValueCorrection } from 'hds-lib';
import { tx } from './labels';
import type { ConversationTextKey } from './conversationTexts';
import type { QuestionAnswer } from './QuestionCard';
import type { RowBlock } from './rowBlock';

/** What she confirms or corrects for a proposed document (hds-lib `DocumentFields`, not exported at the top level) */
export type DocumentFields = cmcConversation.DocumentFields;

/**
 * What filing a document as she confirms its kind does (data-model DOCUMENTS.md "Filing", 4.35.0), as the host knows it
 * from the grants it read: shown on the step, and given back with her confirm when she ticked it.
 */
export interface StepFiling {
  /** The stream of the kind the document goes to (hds-lib `documentKinds.streamFor`) */
  place: string;
  /** Its name, as she reads it */
  label: string;
  /** Who newly sees the document there */
  gains: string[];
  /** Who no longer does */
  loses: string[];
  /** false: not all who see her documents are known, `gains` and `loses` may miss some */
  complete: boolean;
  /**
   * The host's own identity of who gains and who loses (two readers may share a name): never shown, part of what her
   * tick stands for, and what the host compares before it writes
   */
  key?: string;
}

/** What an action came to: done (some candidates may have been refused, each with hds-lib's reason) or failed */
export type ConversationOutcome = { ok: true; refused?: Array<{ candidateId: string; reason: string }> } | { ok: false; reason: string };

/**
 * What the host does when she answers (hds-lib `cmcConversation`): each call gets the `shownAt` of what she saw (R3:
 * an answer binds to what was shown) and resolves once the host read the conversation again.
 */
export interface ConversationActions {
  /**
   * `note`: her comment typed in the chat line, carried by this answer (`answer.note`, 4.26.0). `stampsShown` (0.88.0,
   * data-model 4.78.0): the box stamps among `candidateIds` the screen showed her with their colour and the box's crop
   * (hds-lib 2.122.0 `acceptProposedValues({ stampsShown })`); a stamp not in it is refused `stamp-not-shown`. Values that
   * are not stamps are confirmed as before.
   */
  confirm (candidateIds: string[], shownAt: number, note?: string, stampsShown?: string[]): Promise<ConversationOutcome>;
  correct (candidateId: string, correction: ValueCorrection, shownAt: number, note?: string, stampsShown?: string[]): Promise<ConversationOutcome>;
  dismiss (candidateIds: string[], action: 'skip' | 'request-item' | 'duplicate', shownAt: number, note?: string): Promise<ConversationOutcome>;
  answer (questionId: string, answer: QuestionAnswer, shownAt: number, note?: string): Promise<ConversationOutcome>;
  /**
   * A proposed document's date and kind (hds-lib `acceptProposedDocument`): no `correction` confirms the proposal, a
   * correction (only what she changed) corrects it. `filing` (only when she ticked it): what she was told, the document is
   * also filed there (hds-lib `file`). A host that offers it reads the document and the grants again first, and answers
   * `{ ok: false, reason: 'changed-since-shown' }` with nothing written when it would tell her something else now.
   */
  confirmDocument? (candidateId: string, correction: DocumentFields | undefined, shownAt: number, note?: string, filing?: StepFiling): Promise<ConversationOutcome>;
  /** A proposed document set aside (hds-lib `skipProposedDocument`): her note sent alone on it */
  skipDocument? (candidateId: string, shownAt: number, note?: string): Promise<ConversationOutcome>;
  /**
   * false in a managed session (a delegate acting for her account, data-model 4.59.0 D66): `confirm` and `correct` write
   * nothing and answer `{ ok: false, reason: 'managed-session' }`, and the cards disable them. Absent: true.
   */
  canConfirm?: boolean;
  /**
   * 0.72.0, data-model 4.63.0: a managed session (an account delegate acting for her account). With the `role` the
   * delegate declared, `confirm` and `correct` write each value as confirmed by a delegate with that role; with none,
   * `canConfirm` is false. Either way the delegate is never offered to remove her values: `not-mine` once a value of the
   * document is written answers `{ ok: false, reason: 'delegate-not-mine' }`, and `ChartReview` offers no "Replace with
   * the chart's". Absent: her own session.
   */
  managed?: { role: string | null };
  /**
   * 0.75.0, plan 128 D70: a professional checks, on its own account, a document the Reader read for a person, and hands
   * her the values (hds-lib `cmcHandOver`). `confirm` and `correct` send each value to her (`name`) as a correction she
   * saves herself; nothing is written on the professional's account. `sent`: the candidates already sent (hds-lib
   * `sentCandidates`). `ChartReview` then says "Send to {name}", offers no "Replace with the chart's", and marks what was
   * sent. Absent: her own document.
   */
  handOver?: { name: string; sent?: ReadonlySet<string>; /** 0.101.0 (B-2026-12-21-4): hds-lib `sentEntries`, drawn on the chart */ entered?: ReadonlyMap<string, readonly CorrectionLike[]> };
}

/** Whether these actions hand values over to a person (D70) rather than writing them on this account */
export function isHandOver (actions: ConversationActions | null | undefined): boolean {
  return actions?.handOver != null;
}

/** Whether the host lets these actions confirm or correct values (not in a managed session) */
export function confirmsValues (actions: ConversationActions | null | undefined): boolean {
  return actions != null && actions.canConfirm !== false;
}

/** Whether these actions are a delegate's (a managed session), who never removes her values */
export function isManaged (actions: ConversationActions | null | undefined): boolean {
  return actions?.managed != null;
}

/**
 * The line a managed session shows above the values (null in her own session): with a declared role, what confirming
 * does; without, why she alone confirms. `roleLabel` names the role as the reader reads it.
 */
export function managedNotice (actions: ConversationActions | null | undefined, roleLabel?: (role: string) => string): { text: string; confirms: boolean; handOver?: true } | null {
  if (actions == null) return null;
  if (actions.handOver != null) return { text: tx('handOver.line', { name: actions.handOver.name }), confirms: true, handOver: true };
  if (!confirmsValues(actions)) return { text: tx('managedSession'), confirms: false };
  const role = actions.managed?.role;
  if (role == null) return null;
  return { text: tx('delegateConfirms', { role: (roleLabel ?? defaultRoleLabel)(role) }), confirms: true };
}

/** A `professional-role` key as she reads it (hds-lib's label when it has one, else the key) */
function defaultRoleLabel (role: string): string {
  try {
    return (corrections as { professionalRoleLabel?: (r: string) => string } | undefined)?.professionalRoleLabel?.(role) ?? role;
  } catch {
    return role;
  }
}

/** A refusal because of what happened since she saw it: changed by the contact, or already answered */
const MEANWHILE = new Set(['changed-since-shown', 'answered']);

/**
 * One action at a time and what it came to: `busy` while it runs, `message` when it failed or was refused because what
 * she saw changed meanwhile (R3), `after` when it went through.
 */
export function useConversationRun () {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const running = useRef(false);
  const run = useCallback(async (key: string, fn: () => Promise<ConversationOutcome>, after?: () => void): Promise<void> => {
    if (running.current) return;
    running.current = true;
    setBusy(key);
    setMessage(null);
    try {
      const out = await fn();
      const refused = 'refused' in out ? out.refused ?? [] : [];
      if ('reason' in out) setMessage(out.reason === 'changed-since-shown' ? tx('updated') : out.reason === 'managed-session' ? tx('managedSession') : out.reason === 'delegate-not-mine' ? tx('delegateNotMine') : tx('failed'));
      else if (refused.length > 0) setMessage(refused.some((r) => MEANWHILE.has(r.reason)) ? tx('updated') : tx('failed'));
      else after?.();
    } catch {
      setMessage(tx('failed'));
    } finally {
      running.current = false;
      setBusy(null);
    }
  }, []);
  return { busy, message, setMessage, run };
}

export const STATE_TEXT: Record<string, ConversationTextKey> = {
  confirmed: 'state.confirmed',
  corrected: 'state.corrected',
  skipped: 'state.skipped',
  requested: 'state.requested',
  duplicate: 'state.duplicate',
  replaced: 'state.replaced'
};

const BLOCK_KEYS = new Set([
  'block.identity-open', 'block.still-reading', 'block.unit-missing', 'block.not-mine', 'block.no-date',
  'block.question-open', 'block.awaiting-reproposal', 'block.engine-not-vouched', 'block.rescaled-from', 'block.status'
]);

/** Why a value cannot be confirmed now, in words ('' for answered / replaced: their state says it) */
export function blockText (block: RowBlock, contactName: string): string {
  if (block === 'answered' || block === 'replaced') return '';
  const key = `block.${block}`;
  return tx((BLOCK_KEYS.has(key) ? key : 'block.unknown') as ConversationTextKey, { name: contactName });
}
