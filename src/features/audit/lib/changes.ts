export interface FieldChange {
  field: string
  before?: string
  after?: string
}

const text = (v: unknown): string | undefined =>
  v === undefined || v === null ? undefined : typeof v === 'string' ? v : JSON.stringify(v)

const fields = (v: unknown): Record<string, unknown> =>
  v === undefined || v === null
    ? {}
    : typeof v === 'object' && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : { value: v }

/** The API stores before and after as free JSON. Only fields that differ are worth showing. */
export function fieldChanges(before: unknown, after: unknown): FieldChange[] {
  const a = fields(before)
  const b = fields(after)
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((field) => {
    const change = { field, before: text(a[field]), after: text(b[field]) }
    return change.before === change.after ? [] : [change]
  })
}
