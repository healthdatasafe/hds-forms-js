# Conversation components (`hds-forms-js/conversation`)

1. [What this is](#1-what-this-is) · 2. [Quick start](#2-quick-start) · 3. [The thread model](#3-the-thread-model) ·
4. [The components](#4-the-components) · 5. [The hook](#5-the-hook-usedocumentconversations) ·
6. [Rules a host must not break](#6-rules-a-host-must-not-break) · 7. [Theming, texts, fallbacks](#7-theming-texts-fallbacks) ·
8. [The contact's side](#8-the-contacts-side-viewer-contact) · 9. [Testing your integration](#9-testing-your-integration) ·
10. [Versions and changes](#10-versions-and-changes)

## 1. What this is

The standard conversation between a person and a contact (a doctor, the HDS Reader, another service's AI) is defined by
the data model's [`documentation/CONVERSATION.md`](https://github.com/healthdatasafe/data-model/blob/main/documentation/CONVERSATION.md)
(data-model 4.22.0 to 4.27.0: codes in 4.24.0, the self-contained anchor and duplicates in 4.25.0, a document's date
and kind, her note and a document's values in 4.26.0, the `ready` notice in 4.27.0). Every item of that conversation
has a component here, so **any HDS app on either side of a conversation** renders it the same way: the person's app
(hds-webapp), a doctor dashboard, another AI's own UI. Nothing here tests who the contact is: the components dispatch on
the item's kind and code, never on an app code.

| hds-forms-js | needs hds-lib | data-model |
|---|---|---|
| 0.37.0 | ≥ 2.61.0 | ≥ 4.25.0 |
| 0.38.0 | ≥ 2.62.0 | ≥ 4.26.0 |
| 0.39.0, 0.40.0 | ≥ 2.63.0 | ≥ 4.26.0 |
| 0.41.0 to 0.46.1 | ≥ 2.63.0 | ≥ 4.27.0 |
| 0.47.0 to 0.49.0 | ≥ 2.69.0 | ≥ 4.33.0 |
| 0.50.0 to 0.54.1 | ≥ 2.70.0 | ≥ 4.36.0 |
| 0.55.0 | ≥ 2.74.0 | ≥ 4.39.0 |
| 0.56.0 to 0.62.0 | ≥ 2.74.0 | ≥ 4.39.0, and hds-feminine-cycle-ui ≥ 0.18.0 |
| 0.72.0 | ≥ 2.92.0 | ≥ 4.63.0 (a delegate's confirm), and hds-feminine-cycle-ui ≥ 0.18.0 |
| 0.77.0 | ≥ 2.101.0 | ≥ 4.66.0 (a dated grid read in one pass), and hds-feminine-cycle-ui ≥ 0.18.0 |
| 0.78.0 | ≥ 2.101.0 (≥ 2.102.0 for the day a changed row would now take) | ≥ 4.66.0, and hds-feminine-cycle-ui ≥ 0.18.0 |
| 0.78.1 | ≥ 2.102.0 | ≥ 4.66.0, and hds-feminine-cycle-ui ≥ 0.18.0 |
| 0.79.0 | ≥ 2.102.0 | ≥ 4.66.0 (texts for `not-accepted` 4.69.0 and `picture-too-small` 4.70.0), and hds-feminine-cycle-ui ≥ 0.18.0 |
| 0.80.0 to 0.80.1 | ≥ 2.104.0 (`progressOf`, `rowMismatchesOf`) | ≥ 4.66.0 (`monthly-limit` 4.67.0, `progress`, `printedDate` and the mismatches 4.69.0), and hds-feminine-cycle-ui ≥ 0.18.0 |
| 0.81.0 | ≥ 2.108.1 (the first asked row `firstDay` pre-fills, which a row day's source line mirrors) | ≥ 4.66.0 (`printedDate` 4.69.0), and hds-feminine-cycle-ui ≥ 0.18.0 |
| 0.86.0 | ≥ 2.115.1 (≥ 2.120.0 for the incremental reads) | as 0.85.0 |
| 0.87.0 to 0.87.1 | ≥ 2.121.0 (`isAsk`, `askBoxOf`) | ≥ 4.77.0 (status `ask`), and hds-feminine-cycle-ui ≥ 0.18.0 |
| 0.88.0 | ≥ 2.122.0 (`stampsShown`) | ≥ 4.78.0 (a box's stamp, `stamp-differs`), and hds-feminine-cycle-ui ≥ 0.23.0 |
| 0.89.0 | ≥ 2.123.0 (a yellow stamp confirmable) | ≥ 4.79.0 (a yellow stamp as any other, per relationship) |
| 0.90.0 | as 0.89.0 | as 0.89.0 (`DatasetSearch` sends `lang` as a ranking hint) |
| 0.91.0 | as 0.89.0 | as 0.89.0 (`ConsentPanel` `groups`; no conversation change) |
| 0.92.0 | as 0.89.0 | ≥ 4.86.0 for a box's I (a code as `proposal.content`), and hds-feminine-cycle-ui ≥ 0.25.0 |
| 0.93.0 | ≥ 2.130.0 (a row day refused only when it starts on or before the row above starts, or the row below starts on or before it) | as 0.92.0 |
| 0.93.1 | as 0.93.0 | as 0.92.0 (number fields open the decimal keypad on a phone) |

The components are **presentational**: they take hds-lib `cmcConversation` views and callbacks, and do no I/O. All the
I/O sits in **one hook**, `useDocumentConversations` (§ 5), which reads every relationship's conversation and answers it
through hds-lib. hds-webapp's `src/pages/Chat.tsx` is a complete host.

**See them:** the test app's Conversation tab
([healthdatasafe.github.io/hds-forms-js/?tab=conversation](https://healthdatasafe.github.io/hds-forms-js/?tab=conversation),
`src-test-app/src/ConversationPanel.tsx`) shows the read-only components on fixtures: her app and a contact's app,
English and French, light and dark.

## 2. Quick start

**Install.** Since 0.42.0, `hds-lib`, `hds-feminine-cycle-ui` and `pdfjs-dist` are **peer dependencies**: the host
installs them and the library uses that one copy. Pin `hds-lib` at or above the minimum of § 1 (npm installs the
minimum in place of an older tag of the same repo, silently).

```json
"hds-forms-js": "github:healthdatasafe/hds-forms-js#0.62.0",
"hds-lib": "github:healthdatasafe/hds-lib-js#2.74.0",
"hds-feminine-cycle-ui": "github:healthdatasafe/hds-feminine-cycle-ui#0.18.0",
"pdfjs-dist": "6.4.299"
```

**CSS** (Tailwind v4, the library's tokens; see the README's Theming):

```css
@import "tailwindcss";
@import "hds-forms-js/css/tokens.css";
```

**A thread** (the person's side; the HDS model is initialized, `connection` is hers, `rels` her relationships with
`accessId`, `localCollectorStreamId`, `grantedPermissions`, `appCode`):

```tsx
import { Fragment, useEffect, useState } from 'react';
import { cmcDocuments } from 'hds-lib';
import {
  useDocumentConversations, useStepChoices, nextStep, conversationProgress,
  ConversationStepBubble, DocumentStatusBubble, ContactWorkingIndicator, workState
} from 'hds-forms-js/conversation';

function Thread ({ connection, rels, alertEventsKey, contactName, sourceOf }: ThreadProps) {
  const [documentAlerts, setDocumentAlerts] = useState<any[]>([]);   // hds-lib DocumentAlert + its `stream`
  useEffect(() => {
    const streams = rels.map(r => r.localCollectorStreamId).filter((s): s is string => s != null);
    Promise.all(streams.map(s => cmcDocuments.listDocumentAlerts(connection, s).then(l => l.map(a => ({ ...a, stream: s })))))
      .then(lists => setDocumentAlerts(lists.flat()));
  }, [connection, rels, alertEventsKey]);
  const { documents } = useDocumentConversations(connection, rels, { alertEventsKey, documentAlerts });
  const { choices, handlers } = useStepChoices();
  return <>
    {documents.map(doc => {
      const status = doc.status?.hds?.status ?? null;
      const progress = conversationProgress(doc.conversation, doc.engines, { status });
      const step = doc.checking ? null : nextStep(doc.conversation, doc.engines, { status, document: doc.document, ...choices[doc.key] });
      return <Fragment key={doc.key}>
        <DocumentStatusBubble title='Lab report' status={doc.status} notices={doc.notices} progress={progress} contactName={contactName} />
        {workState(doc.status, Date.now() / 1000) !== 'idle' && <ContactWorkingIndicator contactName={contactName} status={status} documentTitle='Lab report' sinceS={doc.status?.time} />}
        {step && <ConversationStepBubble key={step.key} step={step} conversation={doc.conversation} progress={progress}
          contactName={contactName} title='Lab report' sourceOf={sourceOf} actions={doc.actions} {...handlers(doc.key)} />}
      </Fragment>;
    })}
  </>;
}
```

`alertEventsKey` changes when an alert arrives (hds-webapp joins its alert events' `id:modified`); `sourceOf(attachmentId)`
returns her file as `{ url, kind: 'pdf' | 'image' }` for `AnchoredDocumentView`.

## 3. The thread model

**What the host renders and what the library renders.** The host owns the thread: its own messages and her own, the
message box, the order of documents, the titles it gives them, the files (`sourceOf`), adding and sharing a document.
The library renders the conversation items inside it: per document a `DocumentStatusBubble` (its state, "6 values · 1
question · 4 answered", "See everything" opening the `DocumentConversationCard` overview), her answers as her bubbles
(`ConversationAnswerBubble`; `answerRuns` folds a run of confirmations into "You confirmed 12 values"), the contact's
notices (`NoticeBubble`), and **one** `ConversationStepBubble` as the contact's last bubble: the next step, with replies
she just taps.

**Several documents** (`nextStepAcross(docs)`, in thread order, oldest first): what holds up the contact's work comes
first, whichever document it is about (the first `is-this-yours`, then the first document date or row, column or page
day: `nextStep(…, { gatingOnly: true })`), then the oldest document's step, a summary only when none has one.
**While the contact works** on the row she just dated, the next row, column or page waiting for its day stays her step.
From row 2 on, a `which-row-date` suggests the day after the row above ends (`suggestedRowDay`, a wrapper on hds-lib
`suggestedRowDays` since 0.77.0: only once the row above has her kept day and its last box was read; she checks and
saves it; 0.81.0: a day pre-filled from the date written in the box says that instead, and row 1's says the first day).
Given `conversation` (0.77.0), `QuestionCard` refuses a row day that would not be kept before it is sent
(hds-lib `rowDayRefusal`: after today; since 0.93.0 and hds-lib 2.130.0, starting on or before the first day of the row
above, or on or after the first day of the row below; a row running on past the next row's first days is the contact's to
judge from the written dates) and names a day the contact handed back.

**The order of steps** (`nextStep`, a pure function of the conversation: leaving and coming back shows the same step):
`is-this-yours` (nothing is written before it, R3) → the document's date and kind when the contact proposes them (§ 4,
`proposed-document`) → the document's `which-date` → the questions about one value (a `choose` brings a re-proposal
while she goes on) → the values to `check` (one at a time, on the document) → once all of those are answered, the values
read clearly as **one batch turn** ("22 items have been found with a high level of confidence. Do you want to review
them one by one?", the list to see, "No, save them all" / "Yes, one by one"; `batchMin` 3, `Infinity` for strictly one by
one; never a value to check, one asked about or one her record holds) → the clear values one by one → one **summary**:
kept aside or unmapped ("Ask for it"), waiting for the contact (a re-proposal, an engine not vouched…), set aside
("Review the N set aside"), questions this version cannot answer, "N values already in your record" ("Add anyway"); "OK"
closes it. While the contact still works (`received`, `reading`) there is no step, only `ContactWorkingIndicator`; while
her app checks her record (`doc.checking`), none either.

**What "Later" means.** "Later" **writes nothing** (`onLater` → `StepOptions.deferred`): an answer `skip` would let the
contact delete the value once its work is `done` (R10), so the value stays open, the contact waits, and the summary
brings it back. `useStepChoices(store?, key?)` keeps these flow choices ("One by one", "Later", the summary closed,
"Review the ones set aside") for the session, under `hds.conversation.steps` in `sessionStorage` by default
(`store: null`: memory only; any `{ getItem, setItem }` otherwise). None of them writes to her account.
`handlers(docKey)` gives `onDeclineBatch`, `onLater`, `onAcknowledgeSummary`, `onReviewSkipped`; `choose(docKey,
choice)` sets any other `StepOptions`.

**What she types while a step waits** is her note on it (§ 4, Her note): the reply she taps carries it; the host's own
send button sends it alone (the contract's `skip` + `note`), after a one-line warning that it sets the item aside.

## 4. The components

| Component | Renders | CONVERSATION.md |
|---|---|---|
| `nextStep` + `ConversationStepBubble` | what she answers next, as the contact's last bubble with quick replies | the document's `question`, `proposed-value`, `proposed-document` events |
| `DocumentStatusBubble` | a document in the thread: its state, progress, notices, "See everything" | alert `task-status`, `notice` |
| `DocumentConversationCard` | one document's conversation at once (the overview): state, notices, questions, proposed values, actions | everything with the same `about` |
| `QuestionCard` | a question with what she needs to answer it, and its answer | event `question` (`code`, `options`, `context.identity` / `dates` / `anchor`, `candidateId`) |
| `DocumentFieldsEditor` | a document's kind and date as she changes them | answer to `proposed-document` |
| `ValueCorrectionEditor` | the value as she corrects it, with the item's own field and units | answer `correct` (`hdsExtraction.corrected`) |
| `DocumentValuesList` | a document's values: read from it, and also printed in it | `hdsDocumentValues`, `hdsPrintedIn` |
| `AnchoredDocumentView` | her document zoomed and highlighted where a value (or the identity) is printed | `anchor` (= `clientData.hdsSourceAnchor`) |
| `ContactWorkingIndicator` + `workState` | "HDS Reader is reading “Lab report”…" with moving dots and the time, like a typing indicator; then "No news from HDS Reader…" | alert `task-status` `received` / `reading` |
| `useReaderQuota` + `ReaderQuotaNotice` | why the Reader is not asked now, in the place of the control that would ask it | hds-lib `readerQuota` (holds, her managed store, a session, `GET /state`) |
| `TaskStatusLine` | the state of the contact's work | alert `task-status` (`status`, `counts`, `errorCode`), R4, R8 |
| `NoticeBubble` | a notice from the contact | alert `notice` (`code`), R6, R12 |
| `ConversationAnswerBubble` | one of her answers, in words, on her side | event `answer` (`action`, `written`, `timePrecision`, `basis`, `note`) |

Each component's full props are its exported `…Props` type. Every component takes `className`; the bubbles and cards
take the host's own surface classes (`bubbleClassName`, `surfaceClassName`) so they look like its other bubbles. Touch
targets are 44 px. An action returns `{ ok: true, refused? } | { ok: false, reason }`; the component shows the
failure (`role=alert`).

### `ConversationStepBubble`

- **Purpose:** the step that waits for her (one by one), as a bubble from the contact with replies she taps.
- **Props:** `step`, `conversation`, `progress?`, `contactName`, `title`, `sourceOf`, `actions` (`null`: shown, no
  answer possible), `locale?`, `loadPdfJs?`, `pdfOptions?`; the flow callbacks of `useStepChoices`
  (`onDeclineBatch`, `onLater`, `onAcknowledgeSummary`, `onReviewSkipped`); her note (`note`, `onClearNote`,
  `onNoteAsMessage`, `noteAloneSignal`).
- **States:** a question (as `QuestionCard`); a value ("I read **Ferritine 48 ng/mL (30 - 400)**. Save it as Ferritin:
  48 µg/L?", "See it on the document", open from the start for a value to check; Confirm · Correct (the item's field,
  inline) · Already in my record · Later); a proposed document; the batch; the summary.
- **Binding:** the answer carries the `shownAt` of when this step first showed (R3); give the bubble `key={step.key}`.
- **Accessibility:** replies are a `role=group` named by the step; expandable parts carry `aria-expanded`; a failed
  answer is a `role=alert`.

### A proposed document (`proposed-document`, CONVERSATION.md § A document's date and kind)

A document shared into a chat waits for its date and kind (`clientData.hdsDocumentPending`, written by her app at
import: hds-webapp's `ImportPopup pendingFields`). The contact proposes both; `nextStep(conv, engines, { …, document })`
(the document event, `DocumentConversationData.document`) gives `{ kind: 'document', proposed, pending }` right after
`is-this-yours` (its `which-document-kind` / `which-document-date` questions first, as question steps). The bubble:
"This looks like a Laboratory report from 18 November 2026. Save that on the document?" (only the pending fields;
`check`: "I am not sure of the date." and the document on its anchor). Confirm → `actions.confirmDocument(candidateId,
undefined, shownAt)`; Change → `DocumentFieldsEditor` → `confirmDocument(candidateId, { documentKind?, time?,
timePrecision? }, shownAt)` (only what she changed); Later writes nothing. A host reads her documents again after an
answer with `applied`. Document kinds come from the pack (`documentKindLabel`, `documentKindOptions`). A field the
proposal does not have is her answer to the question about it: said and confirmed with the rest.

**Filing it too (data-model 4.35.0, DOCUMENTS.md § Filing).** Confirming a kind files nothing, unless the step says where
the document goes and who newly sees it. Give `filingOf(documentKind)`: a `StepFiling` (`place`, `label`, `gains`, `loses`,
`complete`), or null when filing is not offered (no stream for that kind, a document she filed already or its sender can
still change, someone else managing the account). The step then shows a tick, off by default as soon as someone gains or
loses the document or when not all its readers are known. What she ticked comes back as the last argument of
`confirmDocument`. A host reads the document and the grants again before it writes, answers
`{ ok: false, reason: 'changed-since-shown' }` when they changed, and says whether the document was filed (hds-lib files
as best it can, after the kind).

### Her note (`answer.note`, at most `NOTE_MAX_LENGTH` characters)

While a step waits, what she writes in the chat line is a note: the host passes it as `note` (with `onClearNote`,
`onNoteAsMessage` for "Send as a message instead"); the bubble shows "Your note: “…” · goes with your answer" and the
reply she taps carries it (every `ConversationActions` method takes a trailing `note`). The chip says "{name} can read
it." and offers "Send the note alone": the contract's `skip` + `note` on the item (`dismiss(…, 'skip', …, note)`,
`answer({ action: 'skip' }, …, note)`, or `skipDocument` for a proposed document), with its warning; the host's own send
button does the same through `noteAloneSignal`. `ConversationAnswerBubble` shows it under her answer; `answerRuns` never
folds it. A contact that reads no notes says so once (`notice` `note-not-read`).

### `DocumentStatusBubble`

- **Purpose:** a document in the thread, from the contact's side of it.
- **Props:** `title`, `status`, `notices?`, `progress?`, `contactName`, `onOpenDocument?`, `saved?`, `expanded?` /
  `onToggle?` ("See everything"), `children?` (the overview the host renders when expanded), `bubbleClassName?`.
- **Texts:** `progressText` ("6 values · 1 question · 4 answered"), `statusText`.

### `DocumentConversationCard`

One document's conversation, all at once (the overview behind "See everything"): the state of the work and its notices;
`is-this-yours` first (nothing is confirmable before she says the document is hers, when the contact asked); the
document's questions; the values read, each with its printed line and what would be saved. A value opens "Can you
confirm this value is XYZ?" on `AnchoredDocumentView`, then Confirm, Correct, or "Already in my record". "Confirm the N
values read clearly" covers the `clear` values with nothing waiting (`batchCandidates`).

```tsx
<DocumentConversationCard
  conversation={cmcConversation.conversationOf(items, docId)}
  status={cmcConversation.taskStatusOf(alerts, docId)}
  notices={alerts.filter(a => a.kind === 'notice' && a.hds.about === docId)}
  engines={cmcConversation.vouchedEnginesFor(rel.appCode)}
  title='Lab report'
  contactName='Dr Martin'
  sourceOf={(attachmentId) => ({ url: fileUrl(attachmentId), kind: 'pdf' })}
  actions={{ confirm, correct, dismiss, answer }}   // each gets the card's shownAt; null: read-only
  onNotMyDocument={takeBack}                         // "This is not my document" when no is-this-yours was asked
/>
```

- **Callbacks:** `actions.confirm(candidateIds, shownAt)`, `correct(candidateId, correction, shownAt)`,
  `dismiss(candidateIds, 'skip' | 'request-item' | 'duplicate', shownAt)`, `answer(questionId, { action, option?,
  time?, timePrecision? }, shownAt)`. `shownAt` (`shownAtOf`) is the latest `modified` of what the card shows, on the
  server's clock (R3).
- **When a value is confirmable** (`rowBlock(conv, pv, engines, { status })`, null when it is): not when the document is
  not hers; not when hds-lib's `proposalRefusal` refuses it (answered, replaced, its status, its proposal, the engine
  not vouched for this relationship: R9); not while the contact still works (`received`, `reading`: its questions may
  still come); not before `is-this-yours` is confirmed; not while a question about it waits or a `choose` waits for its
  re-proposal; not without a date. `isWritten` wins over all (a value written stays written while the contact deletes
  what was answered, R10).

### `QuestionCard`

| `code` | Shows | Answers |
|---|---|---|
| `is-this-yours` | the printed name and birth date (`context.identity`) and "See it on the document" (`context.anchor`); without an identity, "No name or birth date could be read…" and "See the document" (on `context.anchor`, the header block); after a profile match, "Matched to your profile" and "Not mine" | `confirm`, `not-mine` |
| `which-date` | the dates the document prints (`context.dates`: day, printed text, label, role), another day, "I do not know" | `confirm` + `time` (12:00 UTC of the day) + `timePrecision: day`, or `timePrecision: unknown` |
| `which-unit` | the UCUM options as people read them (`1` "no unit (a ratio)", `10*6/mL` → 10⁶/mL, `uL` → µL) | `choose` + `option` |
| `which-specimen` | specimen codes by their hds-lib `SPECIMEN_CODES` label (`serum-plasma`, `whole-blood`, `citrated-plasma`, `rbc`, `urine`, `urine-24h`, `semen`, `csf`, `stool`, `saliva`; `other`, labelled by this library), or item keys by name | `choose` |
| `which-analyte` | item keys by their name | `choose` |
| `is-fasting` | Yes / No | `choose` |
| `which-document-kind` / `which-document-date` | the pack's document kinds / the dates it prints | `choose` / `confirm` + `time` |
| unknown or `x-…` | "… asks a question this app cannot answer yet", no buttons (R8) | — |

An option the version cannot label is shown, not selectable. Every choice question offers Skip (settles nothing).

### `DocumentFieldsEditor`

The document's kind (the pack's `documentKinds`) and date with its precision, prefilled with the proposal; returns
what she changed (plus the `initial` values she kept, below), for `confirmDocument`, and what she ticked about filing
(`filingOf`).

`initial?: { documentKind?, day? }` gives starting values that are hers (e.g. read from the file by the host, outside a
conversation): they take the place of the proposal's and are sent on Save unless she clears or changes them, even when
the proposal says the same. So an `initial` value she keeps is **confirmed** on Save: it is written on the document and
its pending entry goes. The host must therefore show that these values were read from the file, for her to check them.
A kind the pack does not offer (unknown or deprecated), or a day that is not a real `YYYY-MM-DD` date (`2021-02-31`,
`2021-13-01`), is ignored. Read once, when the editor mounts: mount it once the values are known (a later `initial` is
not taken).

### `ValueCorrectionEditor`

The item's own field (`HDSFormField`, prefilled) and, when the item offers several, its units; the result is checked like
a proposal (hds-lib `checkValueProposal`, R9) and returned as a `ValueCorrection`, which the host writes through
`acceptProposedValues` (never directly). The printed flag and interpretation are dropped; the reference range is kept only
in the same unit (`correctedClientData`). A refused correction is a `role=alert`.

### `DocumentValuesList`

`documentValuesOf(document, events)` → `{ source, matched }`: `source`, written from it (`clientData.related` + a
`sourceKey` of the document, or its `hdsDocumentValues` index); `matched`, values of hers it also prints, found already
in her record (`hdsPrintedIn`). `DocumentValuesList({ values, onOpenValue?, sourceOf?, dayText?, loadPdfJs?, pdfOptions? })`:
"Read from this document (n)", "Also printed here (n)" ("already in your record, not from this document"); nothing when
both are empty. A row is a button when the host passes `onOpenValue(eventId, event)`. `dayText(time, event)` gives its
date in the host's words: read the event's `clientData.hdsTimePrecision` (a value known to the month or the year has no
day), not its `time` alone. With `sourceOf`, a value read from
this document that carries `clientData.hdsSourceAnchor` gets "See it on the document" / "Hide the document" (an
`AnchoredDocumentView` under its row, `aria-expanded`); a value of the second group was read elsewhere and gets none.

### `ChartReview` and `chartDraftOf` (a paper chart, a dated grid)

A dated grid of a charting method (Creighton, data-model 4.36.0) checked as a chart, beside her own records:
`chartDraftOf(conversation, { streamOf?, written?, sent?, today?, firstDay? })` → `{ rows, days }`, the rows of hds-feminine-cycle-ui's
`buildCycleChart({ draftRows })` (one per page and `grid.row`, a day per box; `draft`, `edited`, `incomplete`, `unread`;
a row goes on to its last box with a value, whatever its state, `length`, so the
days already in her record are drawn with her records). Since 0.77.0 (data-model 4.66.0) a row is dated by its values'
`proposal.time`; undated while it has undated values (read before its day); from her kept `which-row-date` answer only
when it has neither (boxes not read left after `done`). Each row's `ref` carries its `state` (hds-lib `gridRows`:
`asked`, `checking`, `dated`, `day-not-kept`, `set-aside`, `unasked`), `notKeptDay` and `suggestedDay`. Each row also
carries its `box` (`{ eventId, attachmentId, page, row }`, the conversation's document, when its attachment and page are
known; B-2026-12-14-27): with hds-feminine-cycle-ui ≥ 0.26.0, a day two rows share shows the other row's saved box under
it ("↕"), never as "recorded otherwise". `recorded` must keep each event's `clientData` (`hdsSourceAnchor`, `hdsSourceGrid`).
`ChartReview({ conversation, actions, recorded?, dayOf?, today?, sourceOf, columns?,
lang?, contactName?, onEnterDay?, onReplace?, streamOf?, loadPdfJs?, pdfOptions?, selected?, onSelect?, showCrop?,
renderDayPanel?, askRowDays?, firstDay?, status? })` draws the chart (`CycleChart`) and,
under the row of the day she taps (above the next row and the legend), that day: what was read, her answers, its box on
her document, Previous / Next. A draft day: Confirm,
Change (one value, `ValueCorrectionEditor`), Not on my chart (`skip`). A day she recorded otherwise: Keep mine
(`duplicate`), and Replace only with `onReplace`, asked twice (confirm, then the host removes her record). A box not read:
Enter it myself (`onEnterDay({ date, candidateIds })`: her own entry form, then `skip`; dated rows only) or Skip. A dated row
offers "Confirm row N at once" for its days read in full that she did not record, after its crop is shown; an undated row
says its first day is asked first. A value refused is said on its day, marked "!" on the chart and counted above it.
A host showing its own picture (0.76.0, D80): `selected` / `onSelect` (a controlled selection), `showCrop={false}`,
`renderDayPanel(panel, selection)`, and the pure `boxAt(draft, { attachmentId?, page, x, y })`.
**Undated values (0.77.0, data-model 4.66.0):** a value read before its row's day (no `proposal.time`) is drawn and shown
as read, never answered: no Confirm, Change, Not on my chart, Skip or Enter this day on it, and never said "not read".
A row whose day is not placed says so by its state: "the days are being placed" (`checking`), "{day} was not kept…
Give the day again" (`day-not-kept`), "has no day. Its values cannot be saved" (`set-aside`). `askRowDays` asks each
row's day in the row itself: the crop of the asked box, the day pre-filled (hds-lib `suggestedRowDays`; `firstDay`, the
day of column 1 the host was given, for the first asked row), Save and Skip through `actions.answer`, a day that would
not be kept said before it is sent; after a save the next row's day is pre-filled at once. 0.81.0: a pre-filled day
says where it comes from (`rowDaySourceOf`, mirroring hds-lib ≥ 2.108.1, which does not say it): the date written in
the marked box ("Suggested: the date written in the marked box, 9 January", a day and a month, never a year), the first
day given (only the first asked row of page 1, the rows in order: page, then row, the attachment id breaking a tie;
before, any row 1), or the day after row n ends; a written date not pre-filled is still said. Without it, an asked row
says to answer its question in the conversation, as before. **Changing a row's day (0.78.0, with `askRowDays`):** an
answered row (`checking` or `dated`) offers "Change the day" while no value of it is saved (`writtenEventId`,
`confirmed`, `corrected`) or sent (`actions.handOver.sent`) and the document is not `done` (`status`, the latest
`hds.status`): the same row-day field, pre-filled with her day, checked with `rowDayRefusal` (the row itself excluded),
Save and Cancel; Save sends a new `confirm` through `actions.answer`, exactly as the first answer, and the contact
re-proposes the row's unsaved values on the new days (a row it hands back reopens as `day-not-kept`). While it is open,
the row's "Confirm at once" is not offered. When the row above changed, the day the row would now take is said, with
"Use {day}" in the field (hds-lib ≥ 2.102.0 `suggestedRowDays({ answered: true })`; older: not said). Once a value of
the row is saved or sent, a line says its day is kept. **A box the chart marks unsure (0.87.0, data-model 4.77.0, status
`ask`):** never in `candidateIds` (`ChartDayRef.askIds` instead), so never in the day's Confirm or Change, a row's confirm
or a batch; the day's panel asks it on its own `AskCard` (Yes, as read · Correct · Not sure; without a reading: Enter this
day · Not sure), one answer for that box only; drawn as a box not read until she answers. The same card is
`nextStep`'s `ask` step and `DocumentConversationCard`'s, once per box. **A box's stamp (0.88.0, data-model 4.78.0,
`fertility-cycles-chart-stamp`):** drawn on the chart, never in `candidateIds` (`ChartDayRef.stampIds` instead), so never in
the codes' Confirm or a row's confirm; confirmed only from what shows it, each confirm or correct passing it in
`stampsShown` (hds-lib ≥ 2.122.0 refuses any other): the row's sticker strip under a dated row (its swatches by day,
"Check the n stickers of {row}", then "Yes" beside the row's band: 2 taps), the day's sticker line (Confirm the sticker ·
Change the sticker, among all the method's stickers, yellow included since 0.89.0 · Not this sticker). A yellow or
yellow + baby sticker (0.89.0, data-model 4.79.0, proposed per relationship) is shown and confirmed as any other, with no
wording of its own. A box whose stamp and writing differ
(`stamp-differs`) is one `AskCard`: both shown, Yes, both as shown · Change the sticker · Change the writing · Not sure.
Confirms of values that are not stamps are unchanged. The
host imports the chart's stylesheet: `import 'hds-feminine-cycle-ui/cycle-chart.css'`. Fixtures: the test app's Chart
review tab (`?tab=chart`).

### `AnchoredDocumentView`

Her own document (PDF through pdf.js, or a picture), zoomed onto an anchor's box and highlighted: a printed row opens
whole, with its value (zoomed to a readable line, from its label, only when it would be too small to make out); zoom out
to the whole page and back; pinch, drag, + / −. Props and the pdf.js setup: the README's section. A `role=region` named "Your
document, {label}", the page a `role=img`, loading and errors a `role=status`. Anchors are read through
`anchorOn(anchor, about)`: an anchor naming another document (`eventId`, data-model 4.25.0) is ignored (R11).

### `useReaderQuota` and `ReaderQuotaNotice`

```tsx
// her app's chat with the Reader: the statuses of that relationship's documents, and her own connection
const statuses = useMemo(() => documents.filter(d => d.rel.accessId === readerRel.accessId).map(d => d.status), [documents, readerRel]);
const { quota, allows } = useReaderQuota({ statuses, service: conversations.serviceStates[rel.accessId], managed: connection });
<ReaderQuotaNotice quota={quota} what='picture' locale={locale}><button onClick={scan}>Scan</button></ReaderQuotaNotice>
// a professional: `isChart` for the checks' documents, the whole control withdrawn, before a picture is copied
<ReaderQuotaNotice quota={quota} what='chart' stillReads={false}><button onClick={open}>Read a chart</button></ReaderQuotaNotice>
// a session client: `useReaderQuota({ envelope })`, or with a key `useReaderQuota({ server: { baseUrl, key } })`
```

An app does not offer what the Reader would only hold (plan 128 phase Q). `allows('pdf')` is always true: a report with a text
layer is never limited. `unknown` (an older engine, no answer) offers everything and says nothing: the server decides. Never shown
in a contact's view of her. The focus of a control withdrawn goes to the reason line.

### `ContactWorkingIndicator` and `workState`

```tsx
{cards.filter(c => workState(c.status, nowS) !== 'idle').map(c =>
  <ContactWorkingIndicator key={c.key} contactName='HDS Reader' status={c.status?.hds?.status} progress={c.status?.hds?.progress} documentTitle={c.title} sinceS={c.status?.time} />)}
```

The contact at work on a document, at the end of the thread: three moving dots, "… received “X” and is starting on it…", "… is
reading “X”…", "… is working…" (an unknown status), and the time since `sinceS`, the latest `task-status`'s `time`. With
`status='sent'` and the time of her share: "Sent “X” to …", before the contact's first status. 0.80.1: `progress?` (the
same alert's `hds.progress`, data-model 4.69.0, read with hds-lib `progressOf`) adds "· 3 of 12 rows read" or "· 12 rows
found" while it reads; an unknown step, no `progress`, or past its time says nothing more.

Past its time, it stops saying the contact works. Her app knows only the last status and its age, never whether the
contact runs: it must not say it stopped, nor promise what the contact will do.

| Last status | Reads as it says | Then |
|---|---|---|
| none yet (`sent`) | 5 min | "No news from … about “X” for 12 min." |
| `received` | 5 min | "… has “X” and has not started reading it yet (12 min)." ("over an hour" past one: a contact that waits says so again every 12 h), and no news past 13 h |
| `on-hold` (4.33.0) | at once, without dots | "… has “X” and cannot read it right now (12 min). You have nothing to do.", "over an hour" past one, and no news past 25 h (it is said again at least once per 24 h) |
| `reading`, or one it does not know (R8) | 10 min | "No news from …" |

Each is followed by "Your document is kept in your account." A new status is one more row of `workInProgress.ts`.

`workState(status, nowS)` is `idle` (settled, or no status), `working`, `not-started`, `on-hold` or `no-news`; `progressState` is the
same from a status and a time. A host stops showing the indicator at the latest after `NO_NEWS_INDICATOR_MAX_S` (a day): the
document's own line keeps saying it. The component moves its own clock; `nowS` fixes it. Announced politely, once per
state: the moving time is hidden from screen readers, which hear since when. `isWorking` (hidden after 30 minutes) is
deprecated.

### `TaskStatusLine`, `NoticeBubble`, `ConversationAnswerBubble`

- `TaskStatusLine({ status, errorCode, counts, contactName, sinceS })`: "Waiting for your answers · 5 values, 1 question",
  "Being read · 1:05" while in progress with `sinceS`, then "Reading started · no news for 12 min",
  "Done", "Could not be read" + the error (`no-attachment`, `write-failed`, `reading-failed`, else a generic text).
  `role=status`. 0.80.0: `progress?` (the alert's `hds.progress`, data-model 4.69.0, read with hds-lib `progressOf`):
  "Being read · 3 of 12 rows read", "Being read · 12 rows found"; an unknown step says nothing more.
- `NoticeBubble({ code, contactName, timeText?, bubbleClassName? })`: `ready`, `no-result-found`,
  `several-sampling-dates`, `typed-text-not-read`, `note-not-read`; any other code a generic text. Never text from the
  contact (R6, R12).
- `ConversationAnswerBubble({ answer, conversation, locale, timeText?, onOpenValue?, bubbleClassName? })`: "You
  confirmed 5 values", "You corrected a value", "You gave the day of the sample: 18 November 2026", "You said the
  document is yours", "Matched to your profile", "You answered: mmol/L"… (`answerText`); it still says what it answered
  once the contact deleted the question (R10). A written value opens with `onOpenValue(eventId)`. Her answer with
  `basis: not-pending` (her app settled a proposed document with nothing left to apply) gets no bubble.

### Helpers

`rowBlock`, `batchCandidates`, `isWritten`, `alreadyInRecord`, `shownAtOf`, `anchorOn`, `workState`, `answerText`,
`questionAnswerText`, `answerRuns`, `optionLabel`, `unitText`, `statusText`, `noticeText`, `errorText`, `reasonText`,
`questionText`, `itemLabel`, `proposalText`, `printedText`, `dayText`, `dayToTime`, `valueDayText`, `proposedDateText`,
`documentKindLabel`, `documentKindOptions`, `correctedClientData`, `progressText`, `conversationText` (one text by key).

## 5. The hook: `useDocumentConversations`

`useDocumentConversations(connection, rels, options)` reads, per relationship with a system channel, the conversation
alerts on its collectors stream and the items on its two conversation children, settled per document
(`conversationOf`), with the actions that answer them. A document gets an entry only when it is shared in that
relationship, or covered by its grant (R11).

**Options:** `alertEventsKey` (changes when an alert arrives: read again), `documentAlerts` (hds-lib
`listDocumentAlerts` per relationship, each with its `stream`), `provisionStreams?(streamIds)` (create the items' model
streams before a value is written: an account that never used an item has none), `onGranted?()` (her app granted a
relationship its conversation children: read the relationships again), `autoConfirmIdentity?` (default true),
`autoMarkDuplicates?` (default true), `managed?` (a managed session, an account delegate acting for her account:
`{ role }`, 0.72.0, the `professional-role` the delegate declared, lets Confirm and Change write each value as
confirmed by a delegate with that role, data-model 4.63.0; `true` or no role refuses them with `managed-session` and
`canConfirm: false`. Either way the actions carry `managed`, a delegate's `not-mine` once a value is written answers
`delegate-not-mine`, and `ChartReview` offers no "Replace with the chart's". `ManagedLine` shows the line above the
values. A delegate works with a contact only once she granted it its children and shared child: hds-lib
`prepareForDelegates`, in her own session), `abouts?` (0.82.0, hds-lib ≥ 2.110.0: the document ids a host shows, e.g.
`[documentId]` on a page about one document; only their items are read, one platform query per document, only they get
an entry and the automatic checks; the entries are the ones a read of every document gives for them. A thread or list
of every document leaves it out), `incremental?` (0.86.0, hds-lib ≥ 2.120.0, default on: below).

```tsx
// a page about one document: one query for its items, not every page of the relationship
const { documents } = useDocumentConversations(connection, rels, { alertEventsKey, documentAlerts, abouts: [documentId] });
```

**Read again, only what changed** (0.86.0, hds-lib ≥ 2.120.0 `cmcConversation.createReadCache`): the first read is whole;
each new `alertEventsKey` then reads only the alerts and items changed, trashed or deleted since (one request per stream
when nothing changed, before: every page of both streams, the children and every document), and the documents whose
conversation changed or that are new; so does `reload()` (0.86.1; an answer always adds an item about its document). The
entries are the ones a whole read gives. Whole again every hour (`incremental: { wholeEveryS }`) and on
`reload({ whole: true })` (a host that changed a document with nothing said about it in the conversation); every document
again when the app comes back to the front, and when the relationships or the shared documents change. So a host may poll
it (bump `alertEventsKey` on a timer). `incremental: false`: every read whole, as before; an hds-lib before 2.120.0 reads whole too.

**State:** `documents` (per document: `key`, `rel`, `about`, `conversation`, `status`, `notices`, `engines` (the
vouched engines, R9), `time`, `checking`, `document`, `actions`), `answers` (her answers with their document),
`looseNotices` (notices about no shared document), `serviceStates` (0.84.0: what each contact last said it can be asked, by
`accessId`, for `useReaderQuota`; never shown as a line), `failed`, `reload(opts?)`.

**Actions** (`doc.actions`, `ConversationActions`): `confirm`, `correct`, `dismiss`, `answer`, `confirmDocument`,
`skipDocument`; each takes `shownAt` and a trailing `note`, writes through hds-lib, then reads the conversation again.

**A professional's check for a person** (0.75.0, plan 128 D70): the host builds `actions` whose `confirm` and `correct`
call hds-lib `cmcHandOver.handOverProposedValues` (each value sent to her as a `correction/entry-v1` `add`; nothing is
written on the professional's account) and sets `handOver: { name, sent }` (`sent`: hds-lib `sentCandidates`).
`ChartReview` then says "Send to {name}", "Keep {name}'s", "Already in {name}'s record", "Not on the chart", offers no
"Replace with the chart's", draws what was sent, and `ManagedLine` says what is sent (`data-hand-over`). The host turns
`autoMarkDuplicates` and `autoConfirmIdentity` off (the professional's record is not hers), answers `is-this-yours` with
`skip`, and passes her records read through its grant as `recorded`. The components never get a connection.

**What it does without a tap:**
- It reads again when an alert arrives, after each answer, and when the app comes back to the front.
- A contact that talks with no children yet gets them (her app creates and grants them, once per relationship and
  screen), then `onGranted`.
- **Profile match:** on `is-this-yours`, when the printed name and birth date match her profile, it answers `confirm`
  with `basis: profile-match`, once per document (`autoConfirmIdentity`).
- **Values she already has** (CONVERSATION.md § A value she already has): once the contact waits for her answers, it
  answers `duplicate` with `basis: existing-value` for the open values her record holds on that day, again for each value
  that arrives (`autoMarkDuplicates`); meanwhile `checking` is true and a host shows no step, so a value she has is never
  offered to save. The summary and the overview list them with "Add anyway" (a confirmation). The contact deletes them
  at `done`; the progress still counts them from her answers.
- **Not pending:** it answers `skip` (`basis: not-pending`) for a proposed document with nothing left to apply.
- **Notes:** it removes her notes once the contact's work is `done` (hds-lib `removeNotes`).

## 6. Rules a host must not break

The contract's rules (CONVERSATION.md § Rules) that a host can break by how it wires the components:

- **R3, an answer binds to what was shown.** Pass the `shownAt` the component gives; key `ConversationStepBubble` by
  `step.key` so a changed step gets a new one; write nothing before she answers (the hook's two automatic answers carry
  their `basis`).
- **R9, the proposal is checked before it is shown and before it is written.** Pass `doc.engines` (hds-lib
  `vouchedEnginesFor(rel.appCode)`) as they are; never widen them, never write a proposed value yourself (corrections go
  through `acceptProposedValues`).
- **R11, pointers resolve only inside the relationship.** Pass `documentAlerts` with the `stream` each was read from,
  and resolve anchors through `anchorOn` / `sourceOf` on her own files only.
- **R6 and R12, nothing from alert words.** Show notices and errors only through `NoticeBubble` / `TaskStatusLine`
  (fixed texts by code); never render a contact's text from an alert.
- **Filing is hers.** Never give `confirmDocument` a `filing` she did not tick, or one that says less than the grants do.
- **R10, retention.** Do not treat a deleted question or value as unanswered: her answers keep what they answered.

## 7. Theming, texts, fallbacks

**Theming.** Tailwind with the library's tokens (`css/tokens.css`: a `primary` scale derived from `--hds-primary`,
class-based dark mode; the README's Theming). Surfaces take the host's classes (`bubbleClassName`, `surfaceClassName`).

**Texts.** English and French, through hds-lib `localizeText`: the host sets the language with hds-lib
`settings.setPreferredLocales([...])`. `CONVERSATION_TEXTS` lists every key (`ConversationTextKey`), each `{ en, fr }`;
a language it lacks shows the English text. Specimen labels come from hds-lib `SPECIMEN_CODES` (en, fr, es), document
kinds and item names from the pack. Adding a language: add it to every entry of `CONVERSATION_TEXTS`, and to the
completeness tests (`tests/conversation.test.tsx`, `tests/docConversation.test.tsx`), which check French today.

**Fallbacks (R8, readers dispatch).**

| What arrives | What shows |
|---|---|
| a question code this version does not know, or `x-…` | "… asks a question this app cannot answer yet", no buttons |
| an option it cannot label | shown, not selectable |
| a `task-status` it does not know | "… is working…", "In progress" on the status line; with no newer one for 10 minutes, no news since |
| a notice code it does not know | "{name} sent a message this app cannot show yet." |
| an error code it does not know | "{name} could not finish this document." |
| a specimen code outside `SPECIMEN_CODES` (other than `other`) | the option shown, not selectable |

## 8. The contact's side: `viewer: 'contact'`

A contact's app (a doctor dashboard, a service's console, another AI's UI) shows the same conversation read-only, in its
own words (0.43.0). Pass `viewer='contact'` and her name (`personName`; "The person" without it):

- `ConversationAnswerBubble`: "Anna confirmed 5 values", "Anna set it aside", "Matched to Anna's profile", "Anna's note:
  fasting" (`contact.answer.*`, `contact.note`); the bubble sits on the other side (`bubbleIn`) and reads "From Anna" to
  a screen reader. `answerText(answer, conversation, locale, { viewer: 'contact', personName })` gives the same words
  alone.
- `TaskStatusLine`: its own work, "Not opened yet", "Reading started · no change for 12 min", "Waiting for Anna's answers · 5 values"; errors without naming itself
  ("This document could not be read yet; reading is tried again.").
- `DocumentConversationCard`: always read-only (`actions` is ignored); the state of the work as above, the questions and
  values as she was asked them.

Not offered to a contact yet: asking her a question or proposing a value from these components (`writeQuestion`,
`writeProposedValues` stay hds-lib calls); the contract has no labels for a third party's question yet (`x-` codes). To
change what a connected person shares, a contact sends `cmcScope.proposeDataSetUpdate` (she answers in her
conversation), never a second invite.

## 9. Testing your integration

- **Fixtures:** `src-test-app/src/ConversationPanel.tsx` builds her answers, statuses and notices as hds-lib's
  `parseConversationItems` gives them; copy them for your own component tests. The library's tests show each component
  per state under happy-dom: `tests/conversation.test.tsx`, `tests/docConversation.test.tsx`, `tests/oneByOne.test.tsx`,
  `tests/useStepChoices.test.tsx`.
- **A counterparty on test accounts:** a contact's side is hds-lib calls on her account through the relationship
  (`cmcConversation.writeQuestion`, `writeProposedValues`, `writeProposedDocument`, `postConversationAlert`). Script the
  scenarios you need (one day, undated with a unit question, duplicates, a proposed document, notices, `reading-failed`
  then a retry, an unknown code, a late proposal after `done`) on throwaway accounts, never on a real person's.
- **R9 in tests:** a proposal is confirmable only from a vouched engine; a scripted counterparty runs as that app, or
  the test passes `engines`. Never loosen the check in the host.

## 10. Versions and changes

Each [CHANGELOG](../CHANGELOG.md) entry states the hds-lib and data-model it needs (the table in § 1). Before 1.0 a minor
version may change an export; the CHANGELOG says so under **Changed** with what to use instead. Pin a tag, never a
branch, and read the entries between your pin and the new one before moving.
