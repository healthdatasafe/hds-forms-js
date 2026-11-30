import type { DocumentConversation, QuestionView } from 'hds-lib';
import { gridRowKey, notRead } from './labels';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

/** Today where she is, `YYYY-MM-DD` */
function localToday (): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

const columnOf = (c: Record<string, any>): number | null => {
  const col = (c.grid ?? c.context?.grid)?.column;
  return Number.isInteger(col) && col >= 1 ? col : null;
};

/**
 * The day a `which-row-date` suggests for its marked box (provisional, Fable, D64; Mater Fecunda 2026-11-29): rows of a
 * chart are consecutive cycles, so row n starts the day after row n - 1 ends. Only when the row above, on the same page,
 * is dated (not skipped) and its values are proposed: its last box is the last column with a value, not-read boxes
 * included. Null otherwise, or when the day would be after today. She checks it on the crop and saves it, or changes it.
 */
export function suggestedRowDay (conv: DocumentConversation, question: QuestionView, today: string = localToday()): string | null {
  if (question.code !== 'which-row-date' || question.state === 'answered') return null;
  const c = question.item.content;
  const row = (c.grid ?? c.context?.grid)?.row;
  const key = gridRowKey(c);
  if (key == null || !Number.isInteger(row) || row < 2) return null;
  const prevKey = [...key.split(':').slice(0, 2), String(row - 1)].join(':');
  const prev = conv.questions.find((q) => q.code === 'which-row-date' && gridRowKey(q.item.content) === prevKey);
  const a = prev?.state === 'answered' ? prev.answer?.content : null;
  if (prev == null || a == null || a.action !== 'confirm' || a.timePrecision === 'unknown' || typeof a.time !== 'number') return null;
  const values = conv.proposedValues.filter((pv) => pv.state !== 'replaced' && gridRowKey(pv.item.content) === prevKey);
  if (!values.some((pv) => !notRead(pv.item.content))) return null;
  const columns = values.map((pv) => columnOf(pv.item.content)).filter((n): n is number => n != null);
  if (columns.length === 0) return null;
  const marked = Date.parse(new Date(a.time * 1000).toISOString().slice(0, 10) + 'T00:00:00Z');
  const offset = Math.max(...columns) - (columnOf(prev.item.content) ?? 1) + 1 + ((columnOf(c) ?? 1) - 1);
  const day = new Date(marked + offset * DAY_MS).toISOString().slice(0, 10);
  return ISO_DAY.test(day) && day <= today ? day : null;
}
