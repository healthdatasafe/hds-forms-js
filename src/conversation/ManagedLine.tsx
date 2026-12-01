import { managedNotice, type ConversationActions } from './conversationRun';

/**
 * The line above the values in a managed session (0.72.0): without a declared role, why only she confirms
 * (`data-managed-session`); with one, that each value is saved as confirmed by a delegate (`data-delegate-confirms`).
 * 0.75.0 (D70): a professional's check for a person, that what is checked is sent to her (`data-hand-over`). Nothing in
 * her own session.
 */
export function ManagedLine ({ actions, className, roleLabel }: { actions: ConversationActions | null | undefined; className?: string; roleLabel?: (role: string) => string }) {
  const notice = managedNotice(actions, roleLabel);
  if (notice == null) return null;
  if (notice.handOver) return <p className={className} data-hand-over=''>{notice.text}</p>;
  return notice.confirms
    ? <p className={className} data-delegate-confirms=''>{notice.text}</p>
    : <p className={className} data-managed-session=''>{notice.text}</p>;
}
