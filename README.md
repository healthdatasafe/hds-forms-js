# hds-forms

React component library for rendering forms from HDS item definitions. Converts HDS ItemDefs to form fields using Tailwind CSS styling, and handles bidirectional data conversion between form values and Pryv events.

## Theming

hds-forms is theme-agnostic — it depends on no design-system package. It needs exactly two things from the host app, both provided by a single import:

```css
@import "tailwindcss";
@import "hds-forms-js/css/tokens.css";
```

| What | Why |
|------|-----|
| A `primary` color scale (`--color-primary-50` … `--color-primary-950`) | components render buttons, focus rings and active states with `bg-primary-500`, `text-primary-700`, … |
| A **class-based** `dark` variant | components emit `dark:` utilities throughout; Tailwind v4 otherwise defaults to `prefers-color-scheme`, so toggling `.dark` on `<html>` would silently do nothing |

`tokens.css` is self-defaulting, so importing it is enough. **Rebrand the entire library with one variable:**

```css
:root { --hds-primary: #7C3AED; }
```

The full scale is derived from it via `color-mix()`. Override individual steps (`--color-primary-600`, …) if you need exact control. Everything else the components use is stock Tailwind (`gray-*`, spacing, typography) — no other tokens required.

> Using the HDS design system? Import `hds-style/css/theme.css` as usual; it defines the same scale from the same `--hds-primary`, so the active HDS palette keeps driving the colors and `tokens.css` becomes redundant (harmless if both are imported).

## Components

### `<HDSFormField>`

Renders a single form field based on an HDS item data definition.

```tsx
import { HDSFormField } from 'hds-forms';

<HDSFormField
  itemData={itemDef.data}
  value={value}
  onChange={(v) => setValue(v)}
/>
```

Supported field types: `checkbox`, `date`, `text`, `number`, `select`, `composite`, `datasource-search`.

#### Number steps

A `number` field steps by the decimals its value is written with (36.52 → `step="0.01"`), so the
arrows move the digits that change from one day to the next, and a typed value is never a
`stepMismatch`. A `step` declared by the item wins. Otherwise the least granularity is the
`precision` prop (display decimals, e.g. `2` for a basal temperature), defaulting to the item's
`number.display.precision`. With nothing declared and no decimals in the value, the input keeps
`step="any"`.

```tsx
<HDSFormField itemData={itemDef.data} value={value} onChange={setValue} precision={2} />
```

#### Pre-filled values and touched fields

A host that pre-fills a field (from the person's last entry, say) passes `prefilled`. Until the
field is focused, clicked or changed, its wrapper carries `data-hds-prefilled="true"`, which the
host styles; `onFieldTouched(itemKey)` is called once on that first touch. Pass `false` rather
than `undefined` when the flag may turn on later (the wrapper is only rendered when one of the two
props is set). Without either prop the DOM is unchanged.

```tsx
<HDSFormField itemData={itemDef.data} itemKey={key} value={value} onChange={setValue}
  prefilled={fromLastEntry} onFieldTouched={(k) => markChecked(k)} />
```

```css
[data-hds-prefilled] :is(input, select, textarea) { background: var(--prefill-tint); }
```

#### Convertible items (charting methods)

A `convertible` field opens in the person's method: the HDSSettings key
`preferred-input-<itemKey>` (for cervical fluid hds-lib's `CERVICAL_FLUID_METHOD_KEY`), then the
legacy converter-model key `preferred-input-<models>` (`CERVICAL_FLUID_METHOD_LEGACY_KEY`). A value
recorded in another method keeps her method: the stored observation is highlighted in her
method's words (closest match) and the recorded one is shown as "Recorded as …". An untouched
field keeps the stored value as recorded. Pass `itemKey` so the item's own key is read first.

#### Method notation picker (several items as one record)

When her method's definition carries a `notation` block (Creighton today), the observation is picked on rows
(sticker, number, letters, frequency) instead of a list: choices that can no longer lead to a valid record disappear,
a tap on a selected choice deselects it. `Convertible` uses it for mucus alone. A host entering mucus and bleeding
together uses the two exports directly:

```tsx
import { useMethodNotation, MethodNotationPicker, type NotationState } from 'hds-forms';

const notation = useMethodNotation(['body-vulva-mucus-inspect', 'body-vulva-bleeding']);
// notation.status: 'loading' | 'none' (render HDSFormField for each item) | 'ready'
// notation.covers: the items the picker enters; notation.writes: every item key it may emit
// A professional typing the chart of a person they follow, in that chart's method (not the signed-in person's own):
// useMethodNotation(itemKeys, { methodId: 'creighton' })

{notation.status === 'ready' && (
  <MethodNotationPicker notation={notation} values={values}
    onChange={(patch, state: NotationState) => { setValues(v => ({ ...v, ...patch })); setCanSave(state.empty || state.valid); }} />
)}
```

- `patch` has one entry per key of `notation.writes`, in the shapes `formDataToActions` takes. While the picks are
  incomplete every entry is `undefined`, so a host that saves only non-null values never saves a partial record.
- `state` is `{ empty, valid, text }` (`text` is the record as written, e.g. `"L 6C X2"`): disable Save while
  `!state.empty && !state.valid`.
- `values` only seeds the picks (edit, prefill); the picker keeps the partial picks itself.
- Include the items of `notation.writes` in what the host saves (hds-lib's `ensureExistsForItems`,
  `formDataToActions`): the picker may write items the host did not list (e.g. `body-vulva-bleeding-browndark`).

#### Date / time / duration companions

When an item declares a `dateTime` or `duration` block, `<HDSFormField>` renders the corresponding companion input next to the value field — the companions write to the surrounding Pryv event's `event.time` / `event.duration` (Pryv-native), not to the payload schema. Companions can be exposed individually:

```tsx
import { EventTimeInput, EventDurationInput } from 'hds-forms';

<EventTimeInput value={time} onChange={setTime} mandatory={false} />
<EventDurationInput value={duration} onChange={setDuration} maxSeconds={315360000} />
```

`EventDurationInput` has four modes — **No** (point-in-time), **Ongoing** (open-ended), **Length** (numeric + unit), **End time** (computed) — and respects `mandatory` / `allowNull` / `maxSeconds` from the item definition.

### `<HDSFormSection>`

Renders a full form section (multiple fields + submit button). Resolves item keys via `getHDSModel()`.

```tsx
import { HDSFormSection } from 'hds-forms';

// Permanent section (default) — one-time profile data
<HDSFormSection
  section={{ type: 'permanent', itemKeys: ['bloodType', 'allergies'] }}
  onSubmit={(formData) => console.log(formData)}
/>

// Recurring section — repeated entries with date picker
<HDSFormSection
  section={{ type: 'recurring', label: { en: 'Daily tracking' }, itemKeys: ['temperature', 'notes'] }}
  onSubmit={(formData) => console.log(formData)}
  entries={previousEntries}
  onEditEntry={(index) => handleEdit(index)}
  onDeleteEntry={(index) => handleDelete(index)}
/>
```

Recurring sections render a date picker (defaults to today), an "Add entry" button, and a list of previously submitted entries with edit/delete actions.

#### Custom fields (Plan 45)

Sections accept optional `customFieldKeys: string[]` + `customFields: CustomFieldDeclaration[]`. Each custom-field key is rendered alongside canonical items via the existing `<HDSFormField>`. Form values for custom fields live under `__cf::{templateId}::{key}` so they can't collide with canonical itemKeys.

```tsx
<HDSFormSection
  section={{
    type: 'recurring',
    itemKeys: ['fertility-cycles-start'],
    customFieldKeys: ['dcom'],
    customFields: appTemplate.customFields // from hds-lib's loadTemplate()
  }}
  onSubmit={...}
/>
```

For the submit / prefill round-trip, use `buildCustomFieldEntries(customFieldKeys, customFields)` to produce `{ key, itemDef }[]` entries that plug straight into `formDataToActions()` and `prefillFromEvents()` alongside canonical entries. See `hds-lib`'s [`CUSTOM-FIELDS-AND-SYSTEM.md`](https://github.com/healthdatasafe/hds-lib-js/blob/main/ts/appTemplates/CUSTOM-FIELDS-AND-SYSTEM.md) for the full design reference.

#### Item context (Plan 46 — D3 mechanic)

Sections can pin an item to a descendant stream via `itemCustomizations[itemKey].context`:

```tsx
<HDSFormSection
  section={{
    type: 'recurring',
    itemKeys: ['procedure-coded'],
    itemCustomizations: {
      'procedure-coded': { context: 'procedure-fertility' }
    }
  }}
  onSubmit={...}
/>
```

The resulting event uses the descendant streamId (`procedure-fertility`) instead of the item's default parent (`procedure`). `forEvent()` walks back up to resolve the original itemDef. Cross-subtree contexts are rejected. See data-model `documentation/TREATMENT-PROCEDURE.md` for the design rationale.

#### Pinned datasource concepts

A `datasource-search` item normally asks the respondent to find the concept themselves. For an intake question the concept is already known and only the companion fields are being asked for — "how many IVF cycles have you had?" is one number, not a search. `itemCustomizations[itemKey].pin` fixes the concept:

```tsx
<HDSFormSection
  section={{
    type: 'permanent',
    itemKeys: ['treatment-coded'],
    itemCustomizations: {
      'treatment-coded': {
        context: 'treatment-fertility',
        pin: {
          datasource: 'treatment',
          value: {            // the datasource's valueFields, as a selection would have produced
            label: { en: 'In vitro fertilization' },
            codes: [{
              code: '52637005',
              system: 'SNOMED-CT',
              source: { key: 'SNOMED-CT-STORMM' },
              hdsId: 'S:SNOMED-CT/k:SNOMED-CT-STORMM/C:52637005'
            }],
            hdsId: 'S:SNOMED-CT/k:SNOMED-CT-STORMM/C:52637005'
          }
        }
      }
    }
  }}
  onSubmit={...}
/>
```

The search box is replaced by the concept as static text, companion fields render as usual, and any companion sub-key the concept pre-fills is locked — the respondent did not choose it. A pinned field emits its value on mount, so an untouched question still submits the concept.

`pin.datasource` must equal the item's own datasource; a mismatch renders a visible error rather than falling back to the search box, since a silent fallback is indistinguishable from a missing pin.

The pin stores the resolved concept rather than an id because datasets-service has no lookup-by-id route, and because storing it makes a pinned answer byte-identical to a searched-for one. The concept id travels inside the snapshot (`hdsId` is a `valueField` on every datasource). See `src/schema/itemPin.ts`.

### `<DatasetSearch>`

Renders a typeahead search field bound to a remote dataset endpoint (e.g. `datasets-service`'s `/medication`, `/treatment`, `/procedure`). On selection, populates the host item's payload (`drug` / `regimen` / `procedure`) and any companion fields (`intake.{doseValue, doseUnit, route}`, procedure `findings[]`, free-text `notes`). Companion fields render inline.

On the coded medication types it does not ask for a dose's `status` / `skipReason`, a `stopReason`, a
prescription's `status` / `statusChanged`, or the regimen's `timeOfDay`, `when` and `bounds` (data-model 3.46.0): the
host writes those from its own screens, and an edit keeps them unchanged. `getCompanionSchema()` lists the hidden
top-level keys in `hidden`.

Optional props:

- `recentEntries`: the person's own entries of the item (stored shape, newest first). Their
  concepts are listed first ("Your entries"): on focus before anything is typed, then the ones
  matching the query above the search results, deduped by `hdsId` / code / label. Picking one
  selects its concept only.
- `onFreeText(text)`: when a search finds nothing, the list offers "Use “text”" and calls it. The
  field's value is not changed, since a typed name is not a coded concept: the host routes it
  (e.g. to the item's `-basic` twin). Without it the list says "Nothing found".
- `showSourceFilter` (default `true`): when the dataset lists more than one code-system source
  (`<endpoint>/sources`, e.g. ATC / RxNorm / SNOMED-CT), one checkbox per source is drawn under the
  search box, in a row with the class `hds-dataset-source-filter`. `false` hides it, skips the
  `/sources` fetch and searches every source. `HDSFormField` takes the same prop; in a form
  template set it per item with `itemCustomizations[itemKey].showSourceFilter: false`
  (`HDSFormSection` reads it):

  ```tsx
  <HDSFormSection
    section={{ type: 'recurring', itemKeys: ['medication-coded'], itemCustomizations: { 'medication-coded': { showSourceFilter: false } } }}
    onSubmit={...}
  />
  ```

### `<ItemSearchPicker>`

Searchable, grouped item list. `searchLabel` names the search box for assistive technology
(default `Search items`; a placeholder is not a label).

### `<ConsentPanel>`

The one consent body for "this app wants these permissions, allow?". Pure presentational: no
fetch, no router, no global state. Wrap it in your own frame (a modal, a card in an auth flow) and
wire the side effects on `onAccept` / `onRefuse`.

```tsx
import { ConsentPanel } from 'hds-forms-js';

<ConsentPanel
  app={{ name: app.name, icon: <img src={app.iconUrl} alt='' className='h-8 w-8 rounded-md' /> }}
  title={`${app.name} would like to connect`}   // optional: defaults to app.name; `{app}` labels keep the plain name
  consentText={app.consentMessage?.en}
  permissions={[{ streamId: 'body-weight', level: 'read', name: 'Weight' }, { streamId: '*', level: 'manage' }]}
  expireAfterSeconds={3600}          // optional: renders the expiry notice
  mismatchWarning                    // optional: `true` for the default text, or a string
  busy={submitting && 'accepting'}   // disables both buttons, swaps the label
  onAccept={accept}
  onRefuse={refuse}
  labels={{ requesting: t('consent.requesting'), accept: t('common.accept'), refuse: t('common.reject') }}
>
  {error && <p className='text-red-600'>{error}</p>}   {/* optional content above the buttons */}
</ConsentPanel>
```

Permissions follow Pryv's shape (`streamId`, `level`, optional `name` / `defaultName`); the wildcard
`'*'` renders as `labels.streamAll`. Every label has an English default (`DEFAULT_CONSENT_LABELS`);
`{app}` and `{seconds}` placeholders are substituted. Set `eyebrow` or `footnote` to `''` to hide them.

A long list can be shown as collapsible groups: `groups={[{ id: 'blood', label: 'Blood', permissionIds: [...] }]}`
renders each group as a closed `<details>` titled with its count ("Blood (62)"), in the order given; ids are
`permissionId(p)` (the `streamId`), a permission in no group is listed first, before the groups, and a group with no
requested permission is dropped. Each summary's accessible name is `labels.groupSummary` ("{group}, {count} permissions"). The consumer computes the groups (from the data model, say). Without `groups` the list is flat,
as before.

### `<EntryList>`

Displays a compact table of recurring entries. Used internally by `HDSFormSection` but also exported for custom layouts.

### `hds-forms/conversation` — the standard conversation

Every item of the standard conversation between a person and a contact (data-model `CONVERSATION.md`: questions,
proposed values with confirm / correct, her answers, the contact's status, notices and working indicator, the zoomed
document) is a component here, for any HDS app on either side of a conversation. What each renders, the kind and fields
it maps to, props, texts and examples: **[docs/CONVERSATION-COMPONENTS.md](docs/CONVERSATION-COMPONENTS.md)**.
A paper chart read as a dated grid is reviewed as a chart, day by day, with `<ChartReview>` (the host imports
`hds-feminine-cycle-ui/cycle-chart.css`).

#### `<AnchoredDocumentView>`

The person's own document, zoomed onto where a value is printed and highlighted, for "can you confirm this value?"
(HDS Reader). Zoom out to the whole page and back to the value with one button; pinch, drag, + / −.

```tsx
import { AnchoredDocumentView, readSourceAnchor } from 'hds-forms-js/conversation';

const anchor = readSourceAnchor(valueEvent.clientData); // { attachmentId, page, bbox? } or null
<AnchoredDocumentView source={{ url: fileUrl, kind: 'pdf' }} anchor={anchor} label='Haemoglobin 138 g/L'>
  <ConfirmButtons />
</AnchoredDocumentView>
```

`bbox` is `[x, y, width, height]` in percent of the page, origin top left (data-model `clientData.hdsSourceAnchor`);
without one the page is shown with no highlight. PDFs are drawn by pdf.js (`pdfjs-dist`, loaded only when a PDF is
shown); a host that already loads pdf.js passes `loadPdfJs` and `pdfOptions` (its fonts and decoders).

## Schema Utilities

```ts
import { schemaFor, jsonFormForItemDef } from 'hds-forms';

// Generate JSON Schema from item data
const schema = schemaFor(itemDef.data);

// Full conversion pipeline: schema + event data converter
const { schema, eventDataForFormData } = jsonFormForItemDef(itemDef);
const eventData = eventDataForFormData(formValues);
```

## Event Data Conversion

```ts
import { prefillFromEvents, formDataToEventBatch } from 'hds-forms';

// Pre-fill form from existing Pryv events
const values = prefillFromEvents(itemDefs, events);

// Convert form submission to Pryv event batch
const batch = formDataToEventBatch(itemDefs, formData, timestamp);
```

## Test App

An interactive test application is included in `src-test-app/`. It provides a UI to exercise all components and field types with the real HDS model.

```bash
npm run test-app:setup   # install test app dependencies (one-time)
npm run test-app         # launch dev server
npm run build:app        # build test app into dist/ for gh-pages
```

## Prerequisites

- Node.js >= 24
- npm
- Peer dependencies, installed by the host app (the library uses the host's copy):
  `hds-lib` ≥ 2.70.0 (the HDS model must be initialized before using components), `hds-feminine-cycle-ui` ≥ 0.18.0,
  `pdfjs-dist` ^6.4.299, `react` / `react-dom` ≥ 19:

  ```json
  "hds-forms-js": "github:healthdatasafe/hds-forms-js#0.53.0",
  "hds-lib": "github:healthdatasafe/hds-lib-js#2.70.0",
  "hds-feminine-cycle-ui": "github:healthdatasafe/hds-feminine-cycle-ui#0.18.0",
  "pdfjs-dist": "6.4.299"
  ```

  Each CHANGELOG entry states the hds-lib and data-model it needs. npm does not refuse an older `hds-lib` tag pinned
  by the host: it installs the minimum in its place, so keep the host's pin at or above it.

## Setup

```bash
npm run setup
```

## Development

```bash
npm run dev        # library watch mode
npm run build      # library build (outputs to js/)
npm run test       # run unit tests
npm run test:watch # run tests in watch mode
npm run lint       # check linting
npm run typecheck  # check types
```

## HTTPS for local development

The dev server runs over HTTPS on a `*.backloop.dev` hostname, which resolves to `127.0.0.1`.
Certificates come from the [`backloop.dev`](https://github.com/perki/backloop.dev-node) package,
installed directly from GitHub rather than npm.

**You need nothing to get started.** With no configuration the package downloads a shared,
self-signed certificate. Install it once per machine by following
<https://backloop.dev/public/>, and the browser warning goes away.

Two things worth knowing:

- **Firefox will not accept it**, because it ignores the system trust store. Use a Chromium-based
  browser, or supply your own certificate.
- **Bring your own certificate** from mkcert, Caddy, a company CA or openssl: point
  `BACKLOOP_DEV_CERT` and `BACKLOOP_DEV_KEY` at the PEM files and nothing is downloaded.

If you are updating an existing checkout, delete the stale copy first. npm does not replace a
package that moved from the registry to a git URL: it leaves the old directory in place while
`npm ls` reports the new version.

```sh
rm -rf node_modules/backloop.dev node_modules/vite-plugin-backloop.dev && npm install
```

## License

[BSD-3-Clause](LICENSE)
