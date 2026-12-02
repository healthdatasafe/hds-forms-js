import { cmcConversation } from 'hds-lib';
import type { DocumentConversation, QuestionView } from 'hds-lib';

/** Today where she is, `YYYY-MM-DD` */
export function localToday (): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/**
 * The day to pre-fill in a `which-row-date` for its marked box: hds-lib `suggestedRowDays` (data-model 4.66.0, § A row's
 * pre-filled day; 0.77.0, it was computed here since D64). Rows of a chart are consecutive cycles: row n starts the day
 * after row n - 1 ends, once row n - 1's day is given and kept and its last box was read; `firstDay` (the day of column 1
 * the host was given) for the first asked row of the first page. Null otherwise, when the row would end after `today`,
 * for an answered question, or for the day that was not kept. She checks it on the crop and saves it, or changes it.
 */
export function suggestedRowDay (conv: DocumentConversation, question: QuestionView, today: string = localToday(), firstDay?: string | null): string | null {
  if (question.code !== cmcConversation.QUESTION_CODES.WHICH_ROW_DATE) return null;
  return cmcConversation.suggestedRowDays(conv, { today, firstDay: firstDay ?? null })[question.item.id] ?? null;
}
