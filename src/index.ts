// Components
export { HDSFormField } from './components/HDSFormField';
export type { FieldLabelOverrides } from './components/HDSFormField';
export { HDSFormSection } from './components/HDSFormSection';
export type { ItemCustomization } from './components/HDSFormSection';
export { HDSQuestionnaireForm } from './components/HDSQuestionnaireForm';
export { DEFAULT_QUESTIONNAIRE_LABELS, QUESTIONNAIRE_FORM_TEXTS, questionnaireFormLabels } from './components/questionnaireLabels';
export type { QuestionnaireFormLabels } from './components/questionnaireLabels';
export { QuestionnaireBuilder } from './components/QuestionnaireBuilder';
export type { QuestionnaireBuilderProps, QuestionnaireBuilderLabels } from './components/QuestionnaireBuilder';
export {
  prefillQuestionnaire,
  fetchCandidatesForQuestion,
  resolveQuestionEventType,
  resolveQuestionStreamId,
  scopeToQueryParams
} from './questionnaire/prefill';
export type {
  PrefillOptions,
  PryvConnectionLike,
  PryvEvent,
  MatchEventFn,
  ResolveEventTypeFn,
  ResolveStreamIdFn
} from './questionnaire/prefill';
export { buildAnswerBatch, submitAnswerBatch } from './questionnaire/submit';
export type {
  NewTypedEvent,
  AnswerEventToWrite,
  BuildAnswerBatchOptions,
  AnswerBatchResult,
  BatchSubmitConnection
} from './questionnaire/submit';
export { EntryList } from './components/EntryList';
export { ConsentPanel } from './components/ConsentPanel';
export { DEFAULT_CONSENT_LABELS, CONSENT_TEXTS, consentLabels } from './components/consentLabels';
export type { ConsentPanelProps, ConsentPanelLabels, ConsentPermission, ConsentPermissionGroup, ConsentPermissionLevel } from './components/ConsentPanel';
export { ReminderEditor } from './components/ReminderEditor';
export type { ReminderEditorConfig } from './components/ReminderEditor';
export { DatasetSearch } from './components/fields/DatasetSearch';
export { MultiSelect } from './components/fields/MultiSelect';
export { ItemSearchPicker } from './components/ItemSearchPicker';
export type { ItemSearchPickerProps } from './components/ItemSearchPicker';
export { EventTimeInput } from './components/EventTimeInput';
export type { EventTimeInputProps } from './components/EventTimeInput';
export { EventDurationInput } from './components/EventDurationInput';
export type { EventDurationInputProps, EventDuration, DurationMode } from './components/EventDurationInput';
export { default as FormBuilder } from './components/FormBuilder';
export type { FormBuilderProps, FormBuilderLabels } from './components/FormBuilder';
export { REPEATABLE_LABELS, REPEATABLE_OPTIONS, repeatableLabel, getItemGroup } from './formBuilderUtils';

// Charting-method notation picker (plan 134): several items entered as one record (Creighton: sticker, number, letters)
export { useMethodNotation } from './components/useMethodNotation';
export type { MethodNotation, MethodNotationOptions } from './components/useMethodNotation';
export { MethodNotationPicker } from './components/MethodNotationPicker';
export type { MethodNotationPickerProps, NotationState } from './components/MethodNotationPicker';

// Schema utilities
export { schemaFor } from './schema/schemas';
export { jsonFormForItemDef } from './schema/itemDefToSchema';
export { missingRequiredParts } from './schema/requiredParts';

// Event data conversion
export { prefillFromEvents, matchEventsToItemDefs, formDataToActions, formDataToEventBatch } from './schema/eventData';

// Plan 45 — custom-field bridge (CustomFieldDeclaration → form-engine entries)
export {
  CUSTOM_FIELD_KEY_PREFIX,
  customFieldFormKey,
  isCustomFieldKey,
  buildCustomFieldEntries
} from './schema/customFields';

// Plausibility warnings and same-day duplicates (B-2026-11-05-6)
export { plausibilityWarnings, plausibilityText, ageInYears, isOncePerDayItem, sameDayEntries, isDateOnlyPrecision } from './schema/plausibility';
export type { PlausibilityWarning, PlausibilityOptions, SameDayEntry } from './schema/plausibility';

// Companion field utilities (datasource-search)
export { getCompanionSchema, extractCompanionDefaults, getEnumLabel, keyToLabel } from './schema/companionFields';

// Pinned datasource concepts (itemCustomizations[itemKey].pin)
export { asItemPin, pinDisplayLabel, buildPinnedValue } from './schema/itemPin';

// Types
export type { ItemData, JSONSchema } from './schema/schemas';
export type { ItemDef, ItemDefData, JsonFormForItemDefResult } from './schema/itemDefToSchema';
export type { FieldProps, SectionEntry } from './types';
export type { CompanionSchema, CompanionProperty } from './schema/companionFields';
export type { ItemPin } from './schema/itemPin';
