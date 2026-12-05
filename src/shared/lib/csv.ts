const FORMULA_START = /^[=+\-@\t\r]/

/** Prefixes formula-like values with ' so spreadsheets show them as text, then applies RFC 4180 quoting. */
export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value)
  const safe = FORMULA_START.test(text) ? `'${text}` : text
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

export function toCsv(rows: readonly (readonly Parameters<typeof escapeCsvCell>[0][])[]): string {
  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')
}

export function downloadText(fileName: string, text: string, type = 'text/csv;charset=utf-8') {
  // The BOM makes Excel read Bangla text as UTF-8.
  const url = URL.createObjectURL(new Blob(['\uFEFF', text], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}
