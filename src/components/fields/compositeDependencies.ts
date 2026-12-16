import type { ItemData } from '../../schema/schemas';

// What a composite reads from its eventType's JSON schema `dependencies` (data-model 4.92.0 `nutrition/regimen-v1`):
// - the schema form, `dependencies.<key>: { properties: { <other>: { enum } } }`: the field is shown only once every
//   named field holds one of those values (`diets` only on `kind: diet`), and its value is dropped when they change;
// - the array form, `dependencies.<key>: [<other>...]`: the fields go together (`dailyEnergyValue` and
//   `dailyEnergyUnit`): setting one fills a paired field that has a single possible value, clearing one drops a paired
//   field that has a single possible value (it carries nothing of its own).
// Generic, so any eventType that declares them gets the same behaviour.

type Draft = Record<string, unknown>;

function dependenciesOf (objectSchema: any): Record<string, unknown> {
  const deps = objectSchema?.dependencies;
  return deps != null && typeof deps === 'object' ? deps : {};
}

/** The only value a field can take (a one-option select, or a one-value enum in the schema), else undefined */
function singleValueOf (key: string, composite: Record<string, ItemData>, objectSchema: any): unknown {
  const options = (composite[key] as { options?: Array<{ value: unknown }> } | undefined)?.options;
  if (Array.isArray(options)) return options.length === 1 ? options[0].value : undefined;
  const values = objectSchema?.properties?.[key]?.enum;
  return Array.isArray(values) && values.length === 1 ? values[0] : undefined;
}

/** Whether a field is shown for the current draft: its schema-form dependency, if any, holds */
export function fieldShown (key: string, draft: Draft | null | undefined, objectSchema: any): boolean {
  const dep = dependenciesOf(objectSchema)[key] as { properties?: Record<string, { enum?: unknown[] }> } | undefined;
  if (dep == null || Array.isArray(dep) || typeof dep !== 'object' || dep.properties == null) return true;
  return Object.entries(dep.properties).every(([other, rule]) => {
    if (!Array.isArray(rule?.enum)) return true;
    return draft?.[other] != null && rule.enum.includes(draft[other]);
  });
}

/**
 * The draft after `changed` was set or cleared: paired fields filled or dropped (array form), and the values of fields
 * no longer shown dropped (schema form)
 */
export function applyDependencies (draft: Draft, changed: string, composite: Record<string, ItemData>, objectSchema: any): Draft {
  const deps = dependenciesOf(objectSchema);
  const out: Draft = { ...draft };
  const isSet = out[changed] != null;
  if (isSet) {
    const pairs = deps[changed];
    for (const other of Array.isArray(pairs) ? pairs : []) {
      if (out[other] != null) continue;
      const only = singleValueOf(other, composite, objectSchema);
      if (only !== undefined) out[other] = only;
    }
  } else {
    for (const [other, pairs] of Object.entries(deps)) {
      if (!Array.isArray(pairs) || !pairs.includes(changed) || out[other] == null) continue;
      if (singleValueOf(other, composite, objectSchema) !== undefined) delete out[other];
    }
  }
  for (const key of Object.keys(out)) {
    if (key in composite && !fieldShown(key, out, objectSchema)) delete out[key];
  }
  return out;
}
