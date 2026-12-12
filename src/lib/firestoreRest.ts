/**
 * Firestore REST value → plain JS, shared by the marketing-route
 * readers (site config, articles). Public docs are plain JSON by
 * construction (console saves are setDoc patches of JSON shapes), so
 * the scalar/map/array cases are the whole story; timestampValue maps
 * to its ISO string (the SDK would hand back a Timestamp object, but
 * no public field stores one — if that ever changes, this converter
 * must grow a marker type rather than silently changing shape).
 */
export function restValue(v: Record<string, unknown>): unknown {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) {
    const values = (v.arrayValue as { values?: Record<string, unknown>[] }).values ?? [];
    return values.map(restValue);
  }
  if ('mapValue' in v) {
    const fields = (v.mapValue as { fields?: Record<string, Record<string, unknown>> }).fields ?? {};
    return restFields(fields);
  }
  return undefined;
}

export function restFields(
  fields: Record<string, Record<string, unknown>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) out[key] = restValue(value);
  return out;
}

/** One REST document ({ name, fields }) → plain object with `id` from the name tail. */
export function restDocument(doc: {
  name?: string;
  fields?: Record<string, Record<string, unknown>>;
}): Record<string, unknown> {
  const id = doc.name ? doc.name.split('/').pop() ?? '' : '';
  return { ...restFields(doc.fields ?? {}), id };
}
