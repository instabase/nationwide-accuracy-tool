import type { TableValue, TableValueRow } from './types'

/**
 * Detects the format of a table-like value and returns typed result
 */
export function detectTableFormat(value: unknown): 
  | { format: 'array-of-objects'; data: TableValue }
  | { format: 'array-of-arrays'; data: any[][] }
  | { format: 'unknown'; data: unknown } {
  if (value === null || value === undefined) {
    return { format: 'unknown', data: value }
  }

  let parsed = value
  if (typeof value === 'string') {
    const s = value.trim()
    if (!(s.startsWith('[') && s.endsWith(']'))) {
      return { format: 'unknown', data: value }
    }
    try {
      parsed = JSON.parse(s)
    } catch {
      return { format: 'unknown', data: value }
    }
  }

  if (!Array.isArray(parsed)) {
    return { format: 'unknown', data: value }
  }

  // Empty array is a valid empty table (array-of-objects format)
  if (parsed.length === 0) {
    return { format: 'array-of-objects', data: [] as TableValue }
  }

  // Check if it's array-of-objects format
  if (typeof parsed[0] === 'object' && parsed[0] !== null && !Array.isArray(parsed[0])) {
    // Verify all elements are objects (not arrays)
    if (parsed.every(item => item && typeof item === 'object' && !Array.isArray(item))) {
      return { format: 'array-of-objects', data: parsed as TableValue }
    }
  }

  // Check if it's array-of-arrays format
  if (Array.isArray(parsed[0])) {
    // Verify all elements are arrays
    if (parsed.every(item => Array.isArray(item))) {
      return { format: 'array-of-arrays', data: parsed as any[][] }
    }
  }

  return { format: 'unknown', data: value }
}

/**
 * Converts array-of-arrays format to array-of-objects format
 * First row is treated as headers, subsequent rows as data
 */
export function convertArrayOfArraysToTable(
  arr: any[][],
  options?: { 
    firstRowIsHeader?: boolean  // default: true
    strict?: boolean            // default: false (allow mismatched column counts)
  }
): TableValue | undefined {
  if (!Array.isArray(arr) || arr.length === 0) {
    return undefined
  }

  const firstRowIsHeader = options?.firstRowIsHeader !== false
  const strict = options?.strict === true

  if (!firstRowIsHeader) {
    // If first row is not header, we can't convert (need column names)
    return undefined
  }

  if (arr.length < 2) {
    // Need at least header row + 1 data row
    return []
  }

  const headers = arr[0] as string[]
  if (!headers || headers.length === 0) {
    return []
  }

  const rows: TableValueRow[] = []
  for (let i = 1; i < arr.length; i++) {
    const rowArray = arr[i]
    if (!Array.isArray(rowArray)) {
      if (strict) {
        // Skip invalid rows in strict mode
        continue
      } else {
        // Create row with undefined values
        const row: TableValueRow = {}
        headers.forEach((header) => {
          row[header] = undefined
        })
        rows.push(row)
        continue
      }
    }

    const row: TableValueRow = {}
    headers.forEach((header, colIdx) => {
      row[header] = colIdx < rowArray.length ? rowArray[colIdx] : undefined
    })
    rows.push(row)
  }

  return rows
}

/**
 * Normalizes any table-like value to array-of-objects format
 * Handles both array-of-arrays and array-of-objects formats
 */
export function normalizeTableFormat(value: unknown): TableValue | undefined {
  const detected = detectTableFormat(value)
  
  switch (detected.format) {
    case 'array-of-objects':
      return detected.data
    case 'array-of-arrays':
      return convertArrayOfArraysToTable(detected.data)
    default:
      return undefined
  }
}

/**
 * Checks if a value is a table (in any supported format)
 */
export function isTableLike(value: unknown): boolean {
  const detected = detectTableFormat(value)
  return detected.format === 'array-of-objects' || detected.format === 'array-of-arrays'
}

