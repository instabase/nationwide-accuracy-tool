import * as XLSX from 'xlsx'
import type { GoldenField, ValueType, FieldComparison, DocumentSplit, Confusion } from '@/lib/types'
import { compareCell } from './tableCompare'
import { normalizeTableFormat } from './tableFormatConverter'

/**
 * Parse golden data from Excel file
 * Supports two formats:
 * 1. Long format: documentKey, fieldName, valueType, expected columns (one row per field)
 * 2. Wide/Pivoted format: first column is document key, other columns are field names (one row per document)
 */
async function parseGoldensFromExcel(file: File): Promise<GoldenField[]> {
  const data = await file.arrayBuffer()
  const wb = XLSX.read(data, { type: 'array' })
  const ws = wb.Sheets[wb.SheetNames[0]]
  
  // Extract headers directly from the first row of the worksheet (row 0)
  // This includes empty columns that sheet_to_json would skip
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1')
  const headers: string[] = []
  for (let col = range.s.c; col <= range.e.c; col++) {
    const cellAddress = XLSX.utils.encode_cell({ r: 0, c: col })
    const cell = ws[cellAddress]
    // Get the formatted value (w) or raw value (v), fallback to empty string
    const header = cell ? (cell.w || String(cell.v || '')).trim() : ''
    headers.push(header)
  }
  // Parse rows (this may still skip empty columns, but we have the full header list)
  const rows = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { raw: false })
  
  if (rows.length === 0) return []
  
  // Detect format: Check if it looks like long format (has fieldName/field column AND expected/value column)
  const hasFieldNameCol = headers.some(h => 
    ['fieldname', 'field', 'name'].includes(h.toLowerCase())
  )
  const hasExpectedCol = headers.some(h => 
    ['expected', 'value'].includes(h.toLowerCase())
  )
  
  // If it has fieldName and expected columns, use long format parser
  if (hasFieldNameCol && hasExpectedCol) {
    return parseLongFormatExcel(rows)
  }
  
  // Otherwise, try wide/pivoted format
  return parseWideFormatExcel(rows, headers)
}

/**
 * Parse long format: documentKey, fieldName, valueType, expected (one row per field)
 */
function parseLongFormatExcel(rows: Record<string, any>[]): GoldenField[] {
  const out: GoldenField[] = []
  for (const r of rows) {
    const documentKey = r.documentKey ?? r.docKey ?? r.document_id ?? r.filename ?? r.record_id ?? r.file_and_record_id
    const fieldName = r.fieldName ?? r.field ?? r.name
    const valueType = (r.valueType ?? r.type ?? 'string') as ValueType
    const expectedRaw = r.expected ?? r.value
    if (!documentKey || !fieldName) continue
    const expected = coerceValue(expectedRaw, valueType)
    out.push({ documentKey: String(documentKey), fieldName: String(fieldName), valueType, expected })
  }
  return out
}

/**
 * Parse wide/pivoted format: first column is document key, other columns are field names (one row per document)
 */
function parseWideFormatExcel(rows: Record<string, any>[], headers: string[]): GoldenField[] {
  const out: GoldenField[] = []
  
  // Find the document key column (known names or first column)
  const docKeyColCandidates = ['record_id', 'file_and_record_id', 'documentkey', 'dockey', 'document_id', 'filename', 'file', 'document']
  let docKeyCol = headers.find(h => docKeyColCandidates.includes(h.toLowerCase()))
  
  // If no known doc key column, use the first column
  if (!docKeyCol) {
    docKeyCol = headers[0]
  }
  
  // All other columns are field names (except those without proper headers)
  // Skip columns with empty headers, auto-generated names like __EMPTY, or numeric-only names (index columns)
  const fieldColumns = headers.filter(h => 
    h !== docKeyCol && 
    h.trim() !== '' &&
    !h.startsWith('__EMPTY') &&
    !h.startsWith('__rowNum') &&
    !/^\d+$/.test(h) // Skip numeric-only column names (likely index)
  )
  
  for (const row of rows) {
    const documentKey = row[docKeyCol!]
    if (!documentKey) continue
    
    for (const fieldName of fieldColumns) {
      const rawValue = row[fieldName]
      
      // Skip empty/undefined values (but keep empty strings for explicit empty values)
      if (rawValue === undefined || rawValue === null) continue
      
      // Auto-detect value type
      const valueType = detectValueTypeFromRaw(rawValue)
      const expected = coerceValue(rawValue, valueType)
      
      out.push({
        documentKey: String(documentKey),
        fieldName: String(fieldName),
        valueType,
        expected
      })
    }
  }
  
  return out
}

/**
 * Auto-detect value type from raw cell value
 */
function detectValueTypeFromRaw(value: unknown): ValueType {
  console.log('value', value)
  if (value === null || value === undefined) return 'string'
  
  // Check if it's already a number
  if (typeof value === 'number') return 'number'
  
  if (typeof value === 'string') {
    const trimmed = value.trim()
    
    // Empty string is a string
    if (trimmed === '') return 'string'
    
    // Try parsing as JSON first (arrays and objects)
    if ((trimmed.startsWith('[') && trimmed.endsWith(']')) ||
        (trimmed.startsWith('{') && trimmed.endsWith('}'))) {
      try {
        const parsed = JSON.parse(trimmed)
        if (Array.isArray(parsed)) {
          // Check if array of objects (table) or simple array (list)
          if (parsed.every(item => Array.isArray(item))) {
            return 'table'
            console.log('table', parsed)
          }
          else if (parsed.length > 0 && typeof parsed[0] === 'object' && parsed[0] !== null && !Array.isArray(parsed[0])) {
            return 'table'
            console.log('table', parsed)
          }
          return 'list'
          console.log('list ', parsed)
        }
        // It's an object
        return 'json'
      } catch {
        // Not valid JSON, continue to other checks
      }
    }
    
    // Check if it's a number (but not a date string like 2024-01-15)
    // Also avoid treating things like phone numbers or IDs as numbers
    const num = Number(trimmed)
    if (!isNaN(num) && trimmed !== '' && 
        !/^\d{4}-\d{2}-\d{2}/.test(trimmed) && // Not a date
        !/^\d{3}-\d{3}-\d{4}/.test(trimmed) && // Not a phone number
        !/^[A-Z]{2,}/.test(trimmed) && // Not starting with letters (like policy numbers)
        trimmed.length < 15) { // Not too long (like IDs)
      return 'number'
    }
  }
  
  return 'string'
}

/**
 * Parse golden data from JSON file
 * Supports multiple formats:
 * 1. Array format: [{ documentKey, fieldName, valueType, expected }, ...]
 * 2. Nested format: { files: { "filename": { "field": value, ... } } }
 * 3. Simple nested: { "filename": { "field": value, ... } }
 */
async function parseGoldensFromJson(file: File): Promise<GoldenField[]> {
  const text = await file.text()
  let data: any
  try {
    data = JSON.parse(text)
  } catch (e) {
    throw new Error(`Failed to parse JSON file: ${e instanceof Error ? e.message : 'Invalid JSON'}`)
  }

  const out: GoldenField[] = []

  // Format 1: Array of golden field objects
  if (Array.isArray(data)) {
    for (const r of data) {
      if (!r || typeof r !== 'object') continue
      
      const documentKey = r.documentKey ?? r.docKey ?? r.document_id ?? r.filename
      const fieldName = r.fieldName ?? r.field ?? r.name
      const valueType = (r.valueType ?? r.type ?? 'string') as ValueType
      const expectedRaw = r.expected ?? r.value
      
      if (!documentKey || !fieldName) {
        // Skipping invalid JSON entry
        continue
      }
      
      const expected = coerceValue(expectedRaw, valueType)
      out.push({ documentKey: String(documentKey), fieldName: String(fieldName), valueType, expected })
    }
    return out
  }

  // Format 2 & 3: Nested object format
  if (data && typeof data === 'object') {
    // Check if there's a "files" property (Format 2)
    const filesObj = data.files ?? data
    
    // Check if it looks like a nested files structure
    if (typeof filesObj === 'object' && !Array.isArray(filesObj)) {
      // Iterate through each document
      for (const [documentKey, fields] of Object.entries(filesObj)) {
        if (!fields || typeof fields !== 'object') continue
        
        // Iterate through each field in the document
        for (const [fieldName, expectedValue] of Object.entries(fields as Record<string, any>)) {
          // Determine value type
          let valueType: ValueType = 'string'
          if (typeof expectedValue === 'number') {
            valueType = 'number'
          } else if (Array.isArray(expectedValue)) {
            // Check if it's a table (array of objects) or a list
            if (expectedValue.length > 0 && typeof expectedValue[0] === 'object' && !Array.isArray(expectedValue[0])) {
              valueType = 'table'
            } else {
              valueType = 'list'
            }
          } else if (expectedValue && typeof expectedValue === 'object') {
            valueType = 'json'
          }
          
          const expected = coerceValue(expectedValue, valueType)
          out.push({ 
            documentKey: String(documentKey), 
            fieldName: String(fieldName), 
            valueType, 
            expected 
          })
        }
      }
      return out
    }
    
    // Format with wrapped array (e.g., { "goldens": [...] })
    const arrayProp = Object.values(filesObj).find(v => Array.isArray(v))
    if (arrayProp) {
      for (const r of arrayProp as any[]) {
        if (!r || typeof r !== 'object') continue
        
        const documentKey = r.documentKey ?? r.docKey ?? r.document_id ?? r.filename
        const fieldName = r.fieldName ?? r.field ?? r.name
        const valueType = (r.valueType ?? r.type ?? 'string') as ValueType
        const expectedRaw = r.expected ?? r.value
        
        if (!documentKey || !fieldName) {
          // Skipping invalid JSON entry
          continue
        }
        
        const expected = coerceValue(expectedRaw, valueType)
        out.push({ documentKey: String(documentKey), fieldName: String(fieldName), valueType, expected })
      }
      return out
    }
  }

  throw new Error('JSON file format not recognized. Please use array format or nested files format.')
}

/**
 * Unified function to parse golden data from Excel or JSON file
 * Automatically detects file type based on extension
 */
export async function parseGoldensFromFile(file: File): Promise<GoldenField[]> {
  const extension = file.name.toLowerCase().split('.').pop()
  
  if (extension === 'json') {
    return parseGoldensFromJson(file)
  } else if (extension === 'xlsx' || extension === 'xls') {
    return parseGoldensFromExcel(file)
  } else {
    throw new Error(`Unsupported file type: ${extension}. Please upload a .xlsx, .xls, or .json file.`)
  }
}

/**
 * Parse goldens from multiple files and combine them into a single dataset
 * Duplicate document+field combinations are overwritten (later files take precedence)
 * Returns combined goldens and a summary of what was processed
 */
export async function parseGoldensFromMultipleFiles(files: File[]): Promise<{
  goldens: GoldenField[]
  summary: { fileName: string; fieldCount: number; error?: string }[]
}> {
  const summary: { fileName: string; fieldCount: number; error?: string }[] = []
  const allGoldens: GoldenField[] = []
  
  for (const file of files) {
    try {
      const goldens = await parseGoldensFromFile(file)
      allGoldens.push(...goldens)
      summary.push({ fileName: file.name, fieldCount: goldens.length })
    } catch (error) {
      summary.push({ 
        fileName: file.name, 
        fieldCount: 0, 
        error: error instanceof Error ? error.message : 'Unknown error' 
      })
    }
  }
  
  // Deduplicate by documentKey + fieldName (later entries override earlier ones)
  const uniqueMap = new Map<string, GoldenField>()
  for (const g of allGoldens) {
    const key = `${g.documentKey}::${g.fieldName}`
    uniqueMap.set(key, g)
  }
  
  return {
    goldens: Array.from(uniqueMap.values()),
    summary
  }
}

/**
 * Run result file format that matches the API response structure
 */
type RunResultFile = {
  input_file_path: string
  documents: {
    class_name: string
    page_numbers: number[]
    fields: {
      field_name: string
      value: unknown
    }[]
  }[]
}

/**
 * Parse run results from Excel file
 * Supports two formats:
 * 1. Long format: documentKey, fieldName, valueType, actual columns (one row per field)
 * 2. Wide/Pivoted format: first column is document key, other columns are field names (one row per document)
 */
async function parseRunResultsFromExcel(file: File): Promise<RunResultFile[]> {
  const data = await file.arrayBuffer()
  const wb = XLSX.read(data, { type: 'array' })
  const ws = wb.Sheets[wb.SheetNames[0]]
  const rows = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { raw: false })
  
  if (rows.length === 0) return []
  
  const firstRow = rows[0]
  const headers = Object.keys(firstRow)
  
  // Detect format: Check if it looks like long format (has fieldName/field column AND actual/expected/value column)
  // This matches the same logic used for goldens to ensure compatibility
  const hasFieldNameCol = headers.some(h => 
    ['fieldname', 'field', 'name'].includes(h.toLowerCase())
  )
  const hasValueCol = headers.some(h => 
    ['actual', 'expected', 'value'].includes(h.toLowerCase())
  )
  
  // If it has fieldName and value columns, use long format parser
  if (hasFieldNameCol && hasValueCol) {
    return parseLongFormatRunResults(rows)
  }
  
  // Otherwise, try wide/pivoted format
  return parseWideFormatRunResults(rows, headers)
}

/**
 * Parse long format run results: documentKey, fieldName, valueType, actual/expected/value (one row per field)
 * Accepts same columns as goldens parser for compatibility
 */
function parseLongFormatRunResults(rows: Record<string, any>[]): RunResultFile[] {
  // Group fields by documentKey
  const docMap = new Map<string, { className: string; pageNumbers: number[]; fields: { field_name: string; value: unknown }[] }>()
  
  for (const r of rows) {
    const documentKey = r.documentKey ?? r.docKey ?? r.document_id ?? r.filename ?? r.record_id ?? r.file_and_record_id
    const fieldName = r.fieldName ?? r.field ?? r.name
    const valueType = (r.valueType ?? r.type ?? 'string') as ValueType
    // Accept 'actual', 'expected', or 'value' columns for compatibility with goldens format
    const actualRaw = r.actual ?? r.expected ?? r.value
    const className = r.className ?? r.class_name ?? r.class ?? 'Other'
    const pageNumbers = r.pageNumbers ?? r.page_numbers ?? [1]
    
    if (!documentKey || !fieldName) continue
    
    const docKey = String(documentKey)
    if (!docMap.has(docKey)) {
      docMap.set(docKey, {
        className: String(className),
        pageNumbers: Array.isArray(pageNumbers) ? pageNumbers : [1],
        fields: []
      })
    }
    
    const actual = coerceValue(actualRaw, valueType)
    docMap.get(docKey)!.fields.push({ field_name: String(fieldName), value: actual })
  }
  
  // Convert to RunResultFile format
  const results: RunResultFile[] = []
  for (const [docKey, data] of docMap) {
    results.push({
      input_file_path: docKey,
      documents: [{
        class_name: data.className,
        page_numbers: data.pageNumbers,
        fields: data.fields
      }]
    })
  }
  
  return results
}

/**
 * Parse wide/pivoted format run results: first column is document key, other columns are field names
 */
function parseWideFormatRunResults(rows: Record<string, any>[], headers: string[]): RunResultFile[] {
  // Find the document key column (known names or first column)
  const docKeyColCandidates = ['record_id', 'file_and_record_id', 'documentkey', 'dockey', 'document_id', 'filename', 'file', 'document']
  let docKeyCol = headers.find(h => docKeyColCandidates.includes(h.toLowerCase()))
  
  // If no known doc key column, use the first column
  if (!docKeyCol) {
    docKeyCol = headers[0]
  }
  
  // Find class_name column if it exists
  const classNameCol = headers.find(h => ['classname', 'class_name', 'class'].includes(h.toLowerCase()))
  
  // All other columns are field names (except those without proper headers)
  // Skip columns with empty headers, auto-generated names like __EMPTY, or numeric-only names (index columns)
  const specialCols = new Set([docKeyCol, classNameCol].filter(Boolean) as string[])
  const fieldColumns = headers.filter(h => 
    !specialCols.has(h) &&
    h.trim() !== '' &&
    !h.startsWith('__EMPTY') &&
    !h.startsWith('__rowNum') &&
    !/^\d+$/.test(h) // Skip numeric-only column names (likely index)
  )
  
  const results: RunResultFile[] = []
  
  for (const row of rows) {
    const documentKey = row[docKeyCol!]
    if (!documentKey) continue
    
    const className = classNameCol ? row[classNameCol] || 'Other' : 'Other'
    const fields: { field_name: string; value: unknown }[] = []
    
    for (const fieldName of fieldColumns) {
      const rawValue = row[fieldName]
      
      // Skip empty/undefined values (but keep empty strings for explicit empty values)
      if (rawValue === undefined || rawValue === null) continue
      
      // Auto-detect value type and coerce
      const valueType = detectValueTypeFromRaw(rawValue)
      const value = coerceValue(rawValue, valueType)
      
      fields.push({ field_name: String(fieldName), value })
    }
    
    results.push({
      input_file_path: String(documentKey),
      documents: [{
        class_name: String(className),
        page_numbers: [1],
        fields
      }]
    })
  }
  
  return results
}

/**
 * Parse run results from JSON file
 * Supports multiple formats similar to goldens JSON parsing
 */
async function parseRunResultsFromJson(file: File): Promise<RunResultFile[]> {
  const text = await file.text()
  let data: any
  try {
    data = JSON.parse(text)
  } catch (e) {
    throw new Error(`Failed to parse JSON file: ${e instanceof Error ? e.message : 'Invalid JSON'}`)
  }

  // Format 1: Array of run result file objects (API format)
  if (Array.isArray(data)) {
    // Check if it's already in RunResultFile format
    if (data.length > 0 && data[0].documents) {
      return data as RunResultFile[]
    }
    
    // Otherwise, treat as long format field list
    const docMap = new Map<string, { className: string; pageNumbers: number[]; fields: { field_name: string; value: unknown }[] }>()
    
    for (const r of data) {
      if (!r || typeof r !== 'object') continue
      
      const documentKey = r.documentKey ?? r.docKey ?? r.document_id ?? r.filename
      const fieldName = r.fieldName ?? r.field ?? r.name
      const valueType = (r.valueType ?? r.type ?? 'string') as ValueType
      const actualRaw = r.actual ?? r.value
      const className = r.className ?? r.class_name ?? 'Other'
      
      if (!documentKey || !fieldName) continue
      
      const docKey = String(documentKey)
      if (!docMap.has(docKey)) {
        docMap.set(docKey, { className: String(className), pageNumbers: [1], fields: [] })
      }
      
      const actual = coerceValue(actualRaw, valueType)
      docMap.get(docKey)!.fields.push({ field_name: String(fieldName), value: actual })
    }
    
    const results: RunResultFile[] = []
    for (const [docKey, docData] of docMap) {
      results.push({
        input_file_path: docKey,
        documents: [{
          class_name: docData.className,
          page_numbers: docData.pageNumbers,
          fields: docData.fields
        }]
      })
    }
    return results
  }

  // Format 2 & 3: Nested object format
  if (data && typeof data === 'object') {
    const filesObj = data.files ?? data
    
    if (typeof filesObj === 'object' && !Array.isArray(filesObj)) {
      const results: RunResultFile[] = []
      
      for (const [documentKey, docFields] of Object.entries(filesObj)) {
        if (!docFields || typeof docFields !== 'object') continue
        // Skip metadata keys
        if (documentKey === 'metadata') continue
        
        const fields: { field_name: string; value: unknown }[] = []
        
        for (const [fieldName, fieldValue] of Object.entries(docFields as Record<string, unknown>)) {
          const valueType = detectValueTypeFromRaw(fieldValue)
          const value = coerceValue(fieldValue, valueType)
          fields.push({ field_name: fieldName, value })
        }
        
        results.push({
          input_file_path: documentKey,
          documents: [{
            class_name: 'Other',
            page_numbers: [1],
            fields
          }]
        })
      }
      
      return results
    }
  }

  throw new Error('JSON file format not recognized for run results.')
}

/**
 * Unified function to parse run results from Excel or JSON file
 * Automatically detects file type based on extension
 */
export async function parseRunResultsFromFile(file: File): Promise<RunResultFile[]> {
  const extension = file.name.toLowerCase().split('.').pop()
  
  if (extension === 'json') {
    return parseRunResultsFromJson(file)
  } else if (extension === 'xlsx' || extension === 'xls') {
    return parseRunResultsFromExcel(file)
  } else {
    throw new Error(`Unsupported file type: ${extension}. Please upload a .xlsx, .xls, or .json file.`)
  }
}

/**
 * Parse run results from multiple files and combine them into a single dataset
 * Files with the same input_file_path are merged (later files take precedence for duplicate fields)
 * Returns combined run results and a summary of what was processed
 */
export async function parseRunResultsFromMultipleFiles(files: File[]): Promise<{
  results: RunResultFile[]
  summary: { fileName: string; documentCount: number; error?: string }[]
}> {
  const summary: { fileName: string; documentCount: number; error?: string }[] = []
  const allResults: RunResultFile[] = []
  
  for (const file of files) {
    try {
      const results = await parseRunResultsFromFile(file)
      allResults.push(...results)
      summary.push({ fileName: file.name, documentCount: results.length })
    } catch (error) {
      summary.push({ 
        fileName: file.name, 
        documentCount: 0, 
        error: error instanceof Error ? error.message : 'Unknown error' 
      })
    }
  }
  
  // Merge documents with the same input_file_path
  // For duplicate documents, merge their fields (later files override earlier ones for same field)
  const mergedMap = new Map<string, RunResultFile>()
  
  for (const result of allResults) {
    const key = result.input_file_path
    const existing = mergedMap.get(key)
    
    if (!existing) {
      // First occurrence - deep clone to avoid mutation issues
      mergedMap.set(key, {
        input_file_path: result.input_file_path,
        documents: result.documents.map(doc => ({
          class_name: doc.class_name,
          page_numbers: [...doc.page_numbers],
          fields: doc.fields.map(f => ({ ...f }))
        }))
      })
    } else {
      // Merge documents - for simplicity, merge fields from first document in each
      // More complex merging could be added if needed
      for (const newDoc of result.documents) {
        // Find matching document by class_name and page_numbers
        const existingDoc = existing.documents.find(d => 
          d.class_name === newDoc.class_name && 
          JSON.stringify(d.page_numbers.sort()) === JSON.stringify([...newDoc.page_numbers].sort())
        )
        
        if (existingDoc) {
          // Merge fields - later values override
          const fieldMap = new Map<string, { field_name: string; value: unknown }>()
          for (const field of existingDoc.fields) {
            fieldMap.set(field.field_name, field)
          }
          for (const field of newDoc.fields) {
            fieldMap.set(field.field_name, field)
          }
          existingDoc.fields = Array.from(fieldMap.values())
        } else {
          // New document - add it
          existing.documents.push({
            class_name: newDoc.class_name,
            page_numbers: [...newDoc.page_numbers],
            fields: newDoc.fields.map(f => ({ ...f }))
          })
        }
      }
    }
  }
  
  return {
    results: Array.from(mergedMap.values()),
    summary
  }
}

function coerceValue(v: unknown, t: ValueType): unknown {
  try {
    if (t === 'number') return Number(v)
    if (t === 'list') return typeof v === 'string' ? safeJson(v) ?? v.toString().split(/\s*,\s*/) : v
    if (t === 'json' || t === 'table') { 
      const parsed = typeof v === 'string' ? safeJson(v) ?? v : v
      if (t === 'table') {
        const normalized = normalizeTableFormat(parsed)
        return normalized !== undefined ? normalized : parsed
      }
      return parsed
    }
    return typeof v === 'string' ? v : JSON.stringify(v)
  } catch {
    return v
  }
}

function safeJson(s: string) {
  try {
    return JSON.parse(s)
  } catch {
    return null
  }
}

export function exportMetricsToExcel(
  fieldComparisons: FieldComparison[], 
  splits: DocumentSplit[], 
  classify: (r: FieldComparison) => Confusion,
  columnsAsFields: boolean = false,
  avgByField: boolean = false,
  preCalculatedMetrics?: {
    perField: Array<{ name: string; total: number; tp: number; fp: number; fn: number; tn: number; rawAccuracy: number; validatedAccuracy: number; automationRate: number; recallRate: number; recallTotal: number; recallCorrect: number }>
    totals: { tp: number; fp: number; fn: number; tn: number; total: number; rawAccuracy: number; validatedAccuracy: number; automationRate: number; recallRate: number; recallTotal: number; recallCorrect: number; documentBypassRate: number; docBypassCount: number; docTotal: number }
  }
) {
  // Get global config for consistent comparison logic
  const globalConfig = (typeof window !== 'undefined') ? (window as any).accuracyToolConfig : undefined
  const stringConfig = globalConfig?.stringCompare
  const fieldRules = globalConfig?.fieldRules || []

  // Use pre-calculated metrics from UI if available, otherwise recalculate
  let fieldMetrics: Array<Record<string, any>>
  let summaryMetrics: Array<Record<string, any>>
  
  if (preCalculatedMetrics) {
    // Convert UI metrics format to export format
    fieldMetrics = preCalculatedMetrics.perField.map(f => ({
      'Field Name': f.name,
      'Automation Rate': (f.automationRate * 100).toFixed(1) + '%',
      'Validated Accuracy': (f.validatedAccuracy * 100).toFixed(1) + '%',
      'Raw Accuracy': (f.rawAccuracy * 100).toFixed(1) + '%',
      'TP': f.tp,
      'FP': f.fp,
      'FN': f.fn,
      'TN': f.tn,
      'Total': f.total
    }))
    
    // Compute summary from pre-calculated totals
    const t = preCalculatedMetrics.totals
    const fieldCount = preCalculatedMetrics.perField.length
    const autoRate = avgByField && fieldCount > 0 
      ? preCalculatedMetrics.perField.reduce((sum, f) => sum + f.automationRate, 0) / fieldCount
      : t.automationRate
    const validatedAcc = avgByField && fieldCount > 0
      ? preCalculatedMetrics.perField.reduce((sum, f) => sum + f.validatedAccuracy, 0) / fieldCount
      : t.validatedAccuracy
    const rawAcc = avgByField && fieldCount > 0
      ? preCalculatedMetrics.perField.reduce((sum, f) => sum + f.rawAccuracy, 0) / fieldCount
      : t.rawAccuracy
    
    // Calculate validation failures from totals for automation rate calculation display
    // Automation rate = 1 - (failures / total), so failures = total * (1 - automationRate)
    const validationFailures = Math.round(t.total * (1 - t.automationRate))
    
    summaryMetrics = [{
      'Metric': 'Automation Rate',
      'Value': (autoRate * 100).toFixed(1) + '%',
      'Calculation': avgByField && !columnsAsFields ? `avg of ${fieldCount} fields` : `${t.tp + t.fp} / ${t.total}`,
      'TP': t.tp,
      'FP': t.fp,
      'Total': t.total
    }, {
      'Metric': 'Validated Accuracy',
      'Value': (validatedAcc * 100).toFixed(1) + '%',
      'Calculation': avgByField ? `avg of ${fieldCount} fields` : `${t.tp} / ${t.tp + t.fp}`,
      'TP': t.tp,
      'FP': t.fp,
      'Total': t.tp + t.fp
    }, {
      'Metric': 'Raw Accuracy',
      'Value': (rawAcc * 100).toFixed(1) + '%',
      'Calculation': avgByField ? `avg of ${fieldCount} fields` : `${t.tp + t.fn} / ${t.total}`,
      'TP': t.tp,
      'FN': t.fn,
      'Total': t.total
    }, {
      'Metric': 'Bypass Rate',
      'Value': t.docTotal > 0 ? ((t.documentBypassRate * 100).toFixed(1) + '%') : '0%',
      'Calculation': `${t.docBypassCount} / ${t.docTotal}`,
      'Bypassed Documents': t.docBypassCount,
      'Total Documents': t.docTotal
    }]
  } else {
    // Fallback: recalculate metrics (for backward compatibility)
    fieldMetrics = computeFieldMetrics(fieldComparisons, splits, classify, columnsAsFields)
    summaryMetrics = computeSummaryMetrics(fieldComparisons, splits, classify, columnsAsFields, avgByField, fieldMetrics)
  }
  
  // Compute document-level metrics (for bypass rate)
  const docMetrics = computeDocumentMetrics(fieldComparisons, splits, classify)
  
  // Prepare values data with proper comparison logic
  const valuesData = prepareValuesData(fieldComparisons, classify, stringConfig, fieldRules)
  
  // Create workbook
  const wb = XLSX.utils.book_new()
  
  // Add summary sheet first
  const summaryWs = XLSX.utils.json_to_sheet(summaryMetrics)
  XLSX.utils.book_append_sheet(wb, summaryWs, 'Summary')
  
  // Add field metrics sheet
  const fieldWs = XLSX.utils.json_to_sheet(fieldMetrics)
  XLSX.utils.book_append_sheet(wb, fieldWs, 'Field Metrics')
  
  // Add document metrics sheet
  const docWs = XLSX.utils.json_to_sheet(docMetrics)
  XLSX.utils.book_append_sheet(wb, docWs, 'Document Metrics')
  
  // Add values sheet
  const valuesWs = XLSX.utils.json_to_sheet(valuesData)
  XLSX.utils.book_append_sheet(wb, valuesWs, 'Values')
  
  // Generate filename with timestamp
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5)
  const filename = `accuracy-metrics-${timestamp}.xlsx`
  
  // Download the file
  XLSX.writeFile(wb, filename)
}

function computeFieldMetrics(
  rows: FieldComparison[], 
  splits: DocumentSplit[], 
  classify: (r: FieldComparison) => Confusion,
  columnsAsFields: boolean = false
) {
  // Build validation lookup for automation rate calculation
  const validationByKey = new Map<string, boolean | undefined>()
  for (const s of splits) {
    const validations = s.validations || {}
    for (const [fname, valid] of Object.entries(validations)) {
      validationByKey.set(`${s.splitId}::${fname}`, Boolean(valid))
    }
  }

  const byField = new Map<string, { 
    total: number; 
    tp: number; 
    fp: number; 
    fn: number; 
    tn: number; 
    failures: number; 
    automatedAndCorrect: number 
  }>()

  if (columnsAsFields) {
    // When columns as fields is enabled, treat each table column or nested dict key as a separate field
    for (const r of rows) {
      const baseName = r.fieldName
      
      if (r.valueType === 'table') {
        const actualTable = Array.isArray(r.actual) ? r.actual : []
        const expectedTable = Array.isArray(r.expected) ? r.expected : []
        
        // Get all unique column names
        const columns = new Set<string>()
        for (const row of actualTable) {
          if (row && typeof row === 'object') {
            Object.keys(row).forEach(col => columns.add(col))
          }
        }
        for (const row of expectedTable) {
          if (row && typeof row === 'object') {
            Object.keys(row).forEach(col => columns.add(col))
          }
        }
        
        // Process each column as separate field
        for (const col of columns) {
          const name = `${baseName}.${col}`
          const rec = byField.get(name) || { total: 0, tp: 0, fp: 0, fn: 0, tn: 0, failures: 0, automatedAndCorrect: 0 }
          
          const maxRows = Math.max(actualTable.length, expectedTable.length)
          for (let i = 0; i < maxRows; i++) {
            rec.total++
            const actualValue = actualTable[i]?.[col]
            const expectedValue = expectedTable[i]?.[col]
            
            // Create synthetic comparison for this cell
            const cellComparison: FieldComparison = {
              documentKey: r.documentKey,
              splitId: r.splitId,
              fieldName: baseName,
              valueType: 'string',
              status: String(actualValue ?? '') === String(expectedValue ?? '') ? 'match' : 'mismatch',
              actual: actualValue,
              expected: expectedValue
            }
            
            const vKey = r.splitId ? `${r.splitId}::${baseName}` : undefined
            const v = vKey ? validationByKey.get(vKey) : undefined
            if (v === false) rec.failures++
            const isAutomated = v === undefined || v === true
            if (isAutomated && cellComparison.status === 'match') rec.automatedAndCorrect++

            const confusion = classify(cellComparison)
            switch (confusion) {
              case 'TP': rec.tp++; break
              case 'FP': rec.fp++; break
              case 'FN': rec.fn++; break
              case 'TN': rec.tn++; break
            }
          }
          
          byField.set(name, rec)
        }
      } else if (r.valueType === 'json') {
        // Handle nested dictionary/JSON fields by flattening to dot notation paths
        const actualFlat = flattenObject(r.actual, '', 10)
        const expectedFlat = flattenObject(r.expected, '', 10)
        
        // Get all unique paths from both actual and expected
        const allPaths = new Set<string>([...Object.keys(actualFlat), ...Object.keys(expectedFlat)])
        
        if (allPaths.size === 0) {
          // Empty object - treat as single field
          const name = baseName
          const rec = byField.get(name) || { total: 0, tp: 0, fp: 0, fn: 0, tn: 0, failures: 0, automatedAndCorrect: 0 }
          rec.total++

          const vKey = r.splitId ? `${r.splitId}::${r.fieldName}` : undefined
          const v = vKey ? validationByKey.get(vKey) : undefined
          if (v === false) rec.failures++
          const isAutomated = v === undefined || v === true
          if (isAutomated && r.status === 'match') rec.automatedAndCorrect++

          const confusion = classify(r)
          switch (confusion) {
            case 'TP': rec.tp++; break
            case 'FP': rec.fp++; break
            case 'FN': rec.fn++; break
            case 'TN': rec.tn++; break
          }

          byField.set(name, rec)
        } else {
          // Process each nested path as separate field
          for (const path of allPaths) {
            const name = `${baseName}.${path}`
            const rec = byField.get(name) || { total: 0, tp: 0, fp: 0, fn: 0, tn: 0, failures: 0, automatedAndCorrect: 0 }
            rec.total++
            
            const actualValue = actualFlat[path]
            const expectedValue = expectedFlat[path]
            
            // Create synthetic comparison for this path
            const pathComparison: FieldComparison = {
              documentKey: r.documentKey,
              splitId: r.splitId,
              fieldName: baseName,
              valueType: 'string',
              status: String(actualValue ?? '') === String(expectedValue ?? '') ? 'match' : 'mismatch',
              actual: actualValue,
              expected: expectedValue
            }
            
            const vKey = r.splitId ? `${r.splitId}::${baseName}` : undefined
            const v = vKey ? validationByKey.get(vKey) : undefined
            if (v === false) rec.failures++
            const isAutomated = v === undefined || v === true
            if (isAutomated && pathComparison.status === 'match') rec.automatedAndCorrect++

            const confusion = classify(pathComparison)
            switch (confusion) {
              case 'TP': rec.tp++; break
              case 'FP': rec.fp++; break
              case 'FN': rec.fn++; break
              case 'TN': rec.tn++; break
            }
            
            byField.set(name, rec)
          }
        }
      } else {
        // Handle non-table, non-json fields normally
        const name = baseName
        const rec = byField.get(name) || { total: 0, tp: 0, fp: 0, fn: 0, tn: 0, failures: 0, automatedAndCorrect: 0 }
        rec.total++

        const vKey = r.splitId ? `${r.splitId}::${r.fieldName}` : undefined
        const v = vKey ? validationByKey.get(vKey) : undefined
        if (v === false) rec.failures++
        const isAutomated = v === undefined || v === true
        if (isAutomated && r.status === 'match') rec.automatedAndCorrect++

        const confusion = classify(r)
        switch (confusion) {
          case 'TP': rec.tp++; break
          case 'FP': rec.fp++; break
          case 'FN': rec.fn++; break
          case 'TN': rec.tn++; break
        }

        byField.set(name, rec)
      }
    }
  } else {
    // Standard field-level aggregation
    for (const r of rows) {
      const name = r.fieldName
      const rec = byField.get(name) || { total: 0, tp: 0, fp: 0, fn: 0, tn: 0, failures: 0, automatedAndCorrect: 0 }

      // Granularity-aware counting for tables and lists (same as UI logic)
      if ((r.valueType === 'table' || r.valueType === 'list') && r.diff && typeof r.diff === 'object') {
        const diff = r.diff as any
        // Validation lookup (undefined/null => treated as passed) - matches UI logic
        const vKey = r.splitId ? `${r.splitId}::${r.fieldName}` : undefined
        const v = vKey ? validationByKey.get(vKey) : undefined
        const validationPassed = v !== false
        
        if (diff.mode === 'row' && typeof diff.totalRows === 'number') {
          // Row mode: count rows
          const totalRows = diff.totalRows || 0
          const matchedRows = diff.matchedRows || 0
          const mismatchedRows = Math.max(0, totalRows - matchedRows)
          rec.total += totalRows
          if (validationPassed) {
            rec.tp += matchedRows
            rec.fp += mismatchedRows
            if (matchedRows > 0) rec.automatedAndCorrect += matchedRows
          } else {
            rec.fn += matchedRows
            rec.tn += mismatchedRows
            rec.failures += totalRows
          }
        } else if (diff.mode === 'cell' && typeof diff.totalCells === 'number') {
          // Cell mode: count cells
          const totalCells = diff.totalCells || 0
          const matchingCells = diff.matchingCells || 0
          // Use FP/FN from diff if available, otherwise fallback to old calculation
          const fp = typeof diff.fp === 'number' ? diff.fp : Math.max(0, totalCells - matchingCells)
          const fn = typeof diff.fn === 'number' ? diff.fn : 0
          rec.total += totalCells
          if (validationPassed) {
            rec.tp += matchingCells
            rec.fp += fp
            rec.fn += fn
            rec.tn += Math.max(0, totalCells - matchingCells - fp - fn) // TN remainder when validation passes
            if (matchingCells > 0) rec.automatedAndCorrect += matchingCells
          } else {
            // When validation fails:
            // - Matching cells (TP) become FN (correctly predicted but validation rejected)
            // - Missing/wrong cells (FP/FN) become TN (correctly identified as wrong/problematic)
            rec.fn += matchingCells // TP that were rejected
            rec.tn += fp + fn + Math.max(0, totalCells - matchingCells - fp - fn) // All wrong/missing cells are correctly identified
            rec.fp += 0 // No false positives when validation correctly identifies issues
            rec.failures += totalCells
          }
        } else if (diff.mode === 'whole' && typeof diff.isMatch === 'boolean') {
          // Whole mode: treat entire table as single unit
          rec.total++
          const tableMatch = diff.isMatch
          if (validationPassed) {
            if (tableMatch) {
              rec.tp++
              rec.automatedAndCorrect++
            } else {
              rec.fp++
            }
          } else {
            if (tableMatch) {
              rec.fn++
            } else {
              rec.tn++
            }
            rec.failures++
          }
        } else if (diff.mode === 'list' && typeof diff.totalItems === 'number') {
          // List mode: count individual list elements
          const totalItems = diff.totalItems || 0
          const matchingItems = diff.matchingItems || 0
          rec.total += totalItems
          
          // Calculate FP/FN from itemPairs if available
          let listFp = 0, listFn = 0
          if (diff.itemPairs && Array.isArray(diff.itemPairs)) {
            for (const pair of diff.itemPairs as Array<{status: string}>) {
              if (pair.status === 'missing') listFn++
              else if (pair.status === 'extra' || pair.status === 'mismatch') listFp++
            }
          } else {
            listFp = Math.max(0, totalItems - matchingItems)
          }
          
          if (validationPassed) {
            rec.tp += matchingItems
            rec.fp += listFp
            rec.fn += listFn
            rec.tn += Math.max(0, totalItems - matchingItems - listFp - listFn)
            if (matchingItems > 0) rec.automatedAndCorrect += matchingItems
          } else {
            // When validation fails
            rec.fn += matchingItems
            rec.tn += listFp + listFn + Math.max(0, totalItems - matchingItems - listFp - listFn)
            rec.failures += totalItems
          }
        } else if (diff.mode === 'dict' && typeof diff.totalItems === 'number') {
          // Dict mode: count individual nested dictionary paths
          const totalItems = diff.totalItems || 0
          const matchingItems = diff.matchingItems || 0
          rec.total += totalItems
          
          // Calculate FP/FN from itemPairs if available
          let dictFp = 0, dictFn = 0
          if (diff.itemPairs && Array.isArray(diff.itemPairs)) {
            for (const pair of diff.itemPairs as Array<{status: string}>) {
              if (pair.status === 'missing') dictFn++
              else if (pair.status === 'extra' || pair.status === 'mismatch') dictFp++
            }
          } else {
            dictFp = Math.max(0, totalItems - matchingItems)
          }
          
          if (validationPassed) {
            rec.tp += matchingItems
            rec.fp += dictFp
            rec.fn += dictFn
            rec.tn += Math.max(0, totalItems - matchingItems - dictFp - dictFn)
            if (matchingItems > 0) rec.automatedAndCorrect += matchingItems
          } else {
            // When validation fails
            rec.fn += matchingItems
            rec.tn += dictFp + dictFn + Math.max(0, totalItems - matchingItems - dictFp - dictFn)
            rec.failures += totalItems
          }
        } else {
          // Fallback for unknown diff format - treat as single unit (matches UI logic exactly)
          rec.total++
          const vKey = r.splitId ? `${r.splitId}::${r.fieldName}` : undefined
          const v = vKey ? validationByKey.get(vKey) : undefined
          if (v === false) rec.failures++
          const isAutomated = v === undefined || v === true
          if (isAutomated && r.status === 'match') rec.automatedAndCorrect++
          // Inline classification (same logic as UI)
          const outputCorrect = r.status === 'match'
          let confusion: Confusion
          if (v === true) confusion = outputCorrect ? 'TP' : 'FP'
          else if (v === false) confusion = outputCorrect ? 'FN' : 'TN'
          else {
            const expectedExists = r.expected !== undefined && r.expected !== null
            confusion = r.status === 'match' ? (expectedExists ? 'TP' : 'TN') : (r.status === 'missing' ? 'FN' : 'FP')
          }
          switch (confusion) {
            case 'TP': rec.tp++; break
            case 'FP': rec.fp++; break
            case 'FN': rec.fn++; break
            case 'TN': rec.tn++; break
          }
        }
      } else {
        // Standard non-table field - count as single unit (matches UI logic exactly)
        rec.total++
        const vKey = r.splitId ? `${r.splitId}::${r.fieldName}` : undefined
        const v = vKey ? validationByKey.get(vKey) : undefined
        if (v === false) rec.failures++
        const isAutomated = v === undefined || v === true
        if (isAutomated && r.status === 'match') rec.automatedAndCorrect++

        // Inline classification (same logic as UI)
        const outputCorrect = r.status === 'match'
        let confusion: Confusion
        if (v === true) confusion = outputCorrect ? 'TP' : 'FP'
        else if (v === false) confusion = outputCorrect ? 'FN' : 'TN'
        else {
          const expectedExists = r.expected !== undefined && r.expected !== null
          confusion = r.status === 'match' ? (expectedExists ? 'TP' : 'TN') : (r.status === 'missing' ? 'FN' : 'FP')
        }
        switch (confusion) {
          case 'TP': rec.tp++; break
          case 'FP': rec.fp++; break
          case 'FN': rec.fn++; break
          case 'TN': rec.tn++; break
        }
      }

      byField.set(name, rec)
    }
  }

  return Array.from(byField.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, r]) => {
      // Safety check: if total is 0, this field wasn't counted properly
      // This should never happen, but if it does, log it and treat as single unit
      if (r.total === 0) {
        console.warn(`[computeFieldMetrics] Field "${name}" has total=0, this indicates a counting bug`)
        // Don't modify the record, just log - the 0% will show in export
      }
      return {
        'Field Name': name,
        'Automation Rate': r.total > 0 ? ((1 - r.failures / r.total) * 100).toFixed(1) + '%' : '0%',
        'Validated Accuracy': (r.tp + r.fp) > 0 ? ((r.tp / (r.tp + r.fp)) * 100).toFixed(1) + '%' : '0%',
        'Raw Accuracy': r.total > 0 ? (((r.tp + r.fn) / r.total) * 100).toFixed(1) + '%' : '0%',
        'TP': r.tp,
        'FP': r.fp,
        'FN': r.fn,
        'TN': r.tn,
        'Total': r.total
      }
    })
}

function computeSummaryMetrics(
  rows: FieldComparison[],
  splits: DocumentSplit[],
  classify: (r: FieldComparison) => Confusion,
  columnsAsFields: boolean,
  avgByField: boolean,
  fieldMetricsArray: Array<Record<string, any>>
) {
  // Build validation lookup for automation rate calculation
  const validationByKey = new Map<string, boolean | undefined>()
  for (const s of splits) {
    const validations = s.validations || {}
    for (const [fname, valid] of Object.entries(validations)) {
      validationByKey.set(`${s.splitId}::${fname}`, Boolean(valid))
    }
  }

  let total = 0, tp = 0, fp = 0, fn = 0, tn = 0, validationFailures = 0
  const docHasFailure = new Map<string, boolean>()

  // Compute weighted totals
  for (const r of rows) {
    total++
    const confusion = classify(r)
    const vKey = r.splitId ? `${r.splitId}::${r.fieldName}` : undefined
    const v = vKey ? validationByKey.get(vKey) : undefined

    switch (confusion) {
      case 'TP': tp++; break
      case 'FP': fp++; break
      case 'FN': fn++; break
      case 'TN': tn++; break
    }

    if (v === false) validationFailures++
    if (confusion === 'TN' || confusion === 'FN') {
      docHasFailure.set(r.documentKey, true)
    }
  }

  const docTotal = new Set(rows.map(r => r.documentKey)).size
  const docBypassCount = docHasFailure.size

  // Compute field averages if avgByField is enabled
  let autoRate = total > 0 ? 1 - validationFailures / total : 0
  let validatedAcc = (tp + fp) > 0 ? tp / (tp + fp) : 0
  let rawAcc = total > 0 ? (tp + fn) / total : 0

  if (avgByField && fieldMetricsArray.length > 0) {
    // Compute unweighted averages across fields
    let autoSum = 0, validatedSum = 0, rawSum = 0
    for (const fm of fieldMetricsArray) {
      const autoStr = fm['Automation Rate']?.replace('%', '') || '0'
      const validatedStr = fm['Validated Accuracy']?.replace('%', '') || '0'
      const rawStr = fm['Raw Accuracy']?.replace('%', '') || '0'
      autoSum += parseFloat(autoStr) || 0
      validatedSum += parseFloat(validatedStr) || 0
      rawSum += parseFloat(rawStr) || 0
    }
    const n = fieldMetricsArray.length
    autoRate = (autoSum / n) / 100
    validatedAcc = (validatedSum / n) / 100
    rawAcc = (rawSum / n) / 100
  }

  return [{
    'Metric': 'Automation Rate',
    'Value': (autoRate * 100).toFixed(1) + '%',
    'Calculation': avgByField && !columnsAsFields ? `avg of ${fieldMetricsArray.length} fields` : `${tp + fp} / ${total}`,
    'TP': tp,
    'FP': fp,
    'Total': total
  }, {
    'Metric': 'Validated Accuracy',
    'Value': (validatedAcc * 100).toFixed(1) + '%',
    'Calculation': avgByField ? `avg of ${fieldMetricsArray.length} fields` : `${tp} / ${tp + fp}`,
    'TP': tp,
    'FP': fp,
    'Total': tp + fp
  }, {
    'Metric': 'Raw Accuracy',
    'Value': (rawAcc * 100).toFixed(1) + '%',
    'Calculation': avgByField ? `avg of ${fieldMetricsArray.length} fields` : `${tp + fn} / ${total}`,
    'TP': tp,
    'FN': fn,
    'Total': total
  }, {
    'Metric': 'Bypass Rate',
    'Value': docTotal > 0 ? ((docBypassCount / docTotal) * 100).toFixed(1) + '%' : '0%',
    'Calculation': `${docBypassCount} / ${docTotal}`,
    'Bypassed Documents': docBypassCount,
    'Total Documents': docTotal
  }]
}

function computeDocumentMetrics(
  rows: FieldComparison[], 
  splits: DocumentSplit[], 
  classify: (r: FieldComparison) => Confusion
) {
  // Build validation lookup
  const validationByKey = new Map<string, boolean | undefined>()
  for (const s of splits) {
    const validations = s.validations || {}
    for (const [fname, valid] of Object.entries(validations)) {
      validationByKey.set(`${s.splitId}::${fname}`, Boolean(valid))
    }
  }

  const byDoc = new Map<string, { 
    total: number; 
    tp: number; 
    fp: number; 
    fn: number; 
    tn: number; 
    failures: number; 
    automatedAndCorrect: number 
  }>()

  for (const r of rows) {
    const docKey = r.documentKey
    const rec = byDoc.get(docKey) || { total: 0, tp: 0, fp: 0, fn: 0, tn: 0, failures: 0, automatedAndCorrect: 0 }
    rec.total++

    const vKey = r.splitId ? `${r.splitId}::${r.fieldName}` : undefined
    const v = vKey ? validationByKey.get(vKey) : undefined
    if (v === false) rec.failures++
    const isAutomated = v === undefined || v === true
    if (isAutomated && r.status === 'match') rec.automatedAndCorrect++

    const confusion = classify(r)
    switch (confusion) {
      case 'TP': rec.tp++; break
      case 'FP': rec.fp++; break
      case 'FN': rec.fn++; break
      case 'TN': rec.tn++; break
    }

    byDoc.set(docKey, rec)
  }

  return Array.from(byDoc.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([docKey, r]) => ({
      'Document Name': docKey,
      'Automation Rate': r.total > 0 ? ((1 - r.failures / r.total) * 100).toFixed(1) + '%' : '0%',
      'Validated Accuracy': (r.tp + r.fp) > 0 ? ((r.tp / (r.tp + r.fp)) * 100).toFixed(1) + '%' : '0%',
      'Raw Accuracy': r.total > 0 ? (((r.tp + r.fn) / r.total) * 100).toFixed(1) + '%' : '0%',
      'TP': r.tp,
      'FP': r.fp,
      'FN': r.fn,
      'TN': r.tn,
      'Total': r.total
    }))
}

// Excel cell text length limit (conservative under 32,767 to account for metadata)
const EXCEL_MAX_TEXT = 32760

/**
 * Flatten a nested object/dictionary into dot-notation paths
 * e.g., { reporter: { name: { firstName: "John" } } } -> { "reporter.name.firstName": "John" }
 */
function flattenObject(obj: unknown, prefix = '', maxDepth = 10): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  
  if (maxDepth <= 0 || obj === null || obj === undefined) {
    if (prefix) {
      result[prefix] = obj
    }
    return result
  }
  
  if (typeof obj !== 'object') {
    if (prefix) {
      result[prefix] = obj
    }
    return result
  }
  
  // Handle arrays specially - don't flatten into indices, keep as-is
  if (Array.isArray(obj)) {
    if (prefix) {
      result[prefix] = obj
    }
    return result
  }
  
  // Handle plain objects by recursively flattening
  const entries = Object.entries(obj as Record<string, unknown>)
  if (entries.length === 0 && prefix) {
    result[prefix] = obj
    return result
  }
  
  for (const [key, value] of entries) {
    const newKey = prefix ? `${prefix}.${key}` : key
    
    // If value is an object (but not array), recurse
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(result, flattenObject(value, newKey, maxDepth - 1))
    } else {
      result[newKey] = value
    }
  }
  
  return result
}


function truncateForExcel(text: string): string {
  if (text.length <= EXCEL_MAX_TEXT) return text
  const omitted = text.length - EXCEL_MAX_TEXT
  // Keep tail note so users know it was truncated
  const suffix = ` … [truncated ${omitted} chars]`
  // Ensure final length still within limit
  const head = EXCEL_MAX_TEXT - suffix.length
  return text.slice(0, Math.max(0, head)) + suffix
}

function formatValueForExcel(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return truncateForExcel(value)
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  // For objects/arrays, compact-stringify them and truncate
  try {
    const s = JSON.stringify(value)
    return truncateForExcel(s)
  } catch {
    return truncateForExcel(String(value))
  }
}

// Detect table from unknown value (stringified or object), supports both formats
function asTable(value: unknown): Array<Record<string, any>> | undefined {
  // Use centralized converter that handles both array-of-objects and array-of-arrays formats
  return normalizeTableFormat(value)
}

/**
 * Export summary metrics to Excel in the format matching Property_Accuracy summary
 * Includes: Field, Accuracy (No Blanks), Accuracy (With Blanks), Attempts, Required Field, etc.
 * Nested dictionary fields are expanded to dot notation (e.g., name.firstName, name.lastName)
 */
export function exportSummaryToExcel(
  fieldComparisons: FieldComparison[],
  splits: DocumentSplit[],
  classify: (r: FieldComparison) => Confusion
) {
  // Build validation lookup
  const validationByKey = new Map<string, boolean | undefined>()
  for (const s of splits) {
    const validations = s.validations || {}
    for (const [fname, valid] of Object.entries(validations)) {
      validationByKey.set(`${s.splitId}::${fname}`, Boolean(valid))
    }
  }

  // Compute per-field metrics with recall tracking
  // For nested dictionaries, each dot-notation path becomes a separate field
  const byField = new Map<string, { 
    total: number
    correct: number  // matches
    tp: number
    fp: number
    fn: number
    tn: number
    recallTotal: number  // non-empty expected values
    recallCorrect: number  // matches among non-empty expected
  }>()

  // Helper to check if a value is empty for recall calculation
  // Consistent with isGoldenValueEmpty in Metrics.tsx - uses recursive check for arrays/objects
  const isValueEmpty = (value: unknown): boolean => {
    // Handle null and undefined
    if (value === null || value === undefined) return true
    
    // Handle boolean false
    if (value === false) return true
    
    // Handle strings
    if (typeof value === 'string') {
      const trimmed = value.trim()
      if (trimmed === '') return true
      if (trimmed.toLowerCase() === 'no value found') return true
      if (trimmed.toLowerCase() === 'false') return true
      return false
    }
    
    // Handle arrays (including tables) - recursively check if ALL elements are empty
    if (Array.isArray(value)) {
      if (value.length === 0) return true
      return value.every(item => isValueEmpty(item))
    }
    
    // Handle objects (nested dictionaries) - recursively check if ALL values are empty
    if (typeof value === 'object') {
      const entries = Object.entries(value as Record<string, unknown>)
      if (entries.length === 0) return true
      return entries.every(([_, v]) => isValueEmpty(v))
    }
    
    // Numbers, booleans (except false which is handled above), etc. are not empty
    return false
  }

  // Helper to update metrics for a field/path
  const updateMetrics = (name: string, actualValue: unknown, expectedValue: unknown, confusion: Confusion) => {
    const rec = byField.get(name) || { 
      total: 0, correct: 0, tp: 0, fp: 0, fn: 0, tn: 0, 
      recallTotal: 0, recallCorrect: 0 
    }

    rec.total++
    const isMatch = String(actualValue ?? '') === String(expectedValue ?? '')
    if (isMatch) rec.correct++

    // Classification
    switch (confusion) {
      case 'TP': rec.tp++; break
      case 'FP': rec.fp++; break
      case 'FN': rec.fn++; break
      case 'TN': rec.tn++; break
    }

    // Recall tracking: only count if expected is non-empty
    if (!isValueEmpty(expectedValue)) {
      rec.recallTotal++
      if (isMatch) rec.recallCorrect++
    }

    byField.set(name, rec)
  }

  for (const r of fieldComparisons) {
    const baseName = r.fieldName
    const confusion = classify(r)

    // Check if this is a JSON/nested dictionary field that should be expanded
    if (r.valueType === 'json') {
      // Flatten both actual and expected to dot notation paths
      const actualFlat = flattenObject(r.actual, '', 10)
      const expectedFlat = flattenObject(r.expected, '', 10)
      
      // Get all unique paths from both actual and expected
      const allPaths = new Set<string>([...Object.keys(actualFlat), ...Object.keys(expectedFlat)])
      
      if (allPaths.size === 0) {
        // Empty object - treat as single field
        updateMetrics(baseName, r.actual, r.expected, confusion)
      } else {
        // Process each nested path as a separate field
        for (const path of allPaths) {
          const name = `${baseName}.${path}`
          const actualValue = actualFlat[path]
          const expectedValue = expectedFlat[path]
          
          // Determine confusion for this specific path
          const pathMatch = String(actualValue ?? '') === String(expectedValue ?? '')
          const actualEmpty = isValueEmpty(actualValue)
          const expectedEmpty = isValueEmpty(expectedValue)
          
          let pathConfusion: Confusion
          if (pathMatch) {
            pathConfusion = actualEmpty && expectedEmpty ? 'TN' : 'TP'
          } else {
            pathConfusion = expectedEmpty ? 'FP' : (actualEmpty ? 'FN' : 'FP')
          }
          
          updateMetrics(name, actualValue, expectedValue, pathConfusion)
        }
      }
    } else if (r.valueType === 'table') {
      // Handle table fields - expand columns
      const actualTable = Array.isArray(r.actual) ? r.actual : []
      const expectedTable = Array.isArray(r.expected) ? r.expected : []
      
      // Get all unique column names
      const columns = new Set<string>()
      for (const row of actualTable) {
        if (row && typeof row === 'object') {
          Object.keys(row).forEach(col => columns.add(col))
        }
      }
      for (const row of expectedTable) {
        if (row && typeof row === 'object') {
          Object.keys(row).forEach(col => columns.add(col))
        }
      }
      
      if (columns.size === 0) {
        // Empty table - treat as single field
        updateMetrics(baseName, r.actual, r.expected, confusion)
      } else {
        // Process each column as separate field
        for (const col of columns) {
          const name = `${baseName}.${col}`
          const maxRows = Math.max(actualTable.length, expectedTable.length)
          
          for (let i = 0; i < maxRows; i++) {
            const actualValue = actualTable[i]?.[col]
            const expectedValue = expectedTable[i]?.[col]
            
            // Determine confusion for this specific cell
            const cellMatch = String(actualValue ?? '') === String(expectedValue ?? '')
            const actualEmpty = isValueEmpty(actualValue)
            const expectedEmpty = isValueEmpty(expectedValue)
            
            let cellConfusion: Confusion
            if (cellMatch) {
              cellConfusion = actualEmpty && expectedEmpty ? 'TN' : 'TP'
            } else {
              cellConfusion = expectedEmpty ? 'FP' : (actualEmpty ? 'FN' : 'FP')
            }
            
            updateMetrics(name, actualValue, expectedValue, cellConfusion)
          }
        }
      }
    } else {
      // Standard non-json, non-table field
      updateMetrics(baseName, r.actual, r.expected, confusion)
    }
  }

  // Convert to summary format
  const summaryRows: Array<Record<string, any>> = []
  let totalAccuracyNoBlanks = 0
  let totalAccuracyWithBlanks = 0
  let fieldCount = 0

  // Sort fields alphabetically
  const sortedFields = Array.from(byField.entries()).sort((a, b) => a[0].localeCompare(b[0]))

  for (const [name, metrics] of sortedFields) {
    // Accuracy (No Blanks) = recallCorrect / recallTotal (matches / non-empty expected)
    const accuracyNoBlanks = metrics.recallTotal > 0 
      ? metrics.recallCorrect / metrics.recallTotal 
      : 0

    // Accuracy (With Blanks) = correct / total (raw accuracy)
    const accuracyWithBlanks = metrics.total > 0 
      ? metrics.correct / metrics.total 
      : 0

    summaryRows.push({
      'Field': name,
      'Accuracy (No Blanks)': (accuracyNoBlanks * 100).toFixed(2) + '%',
      'Accuracy (With Blanks)': (accuracyWithBlanks * 100).toFixed(2) + '%',
      'Attempts (No Blanks)': metrics.recallTotal,
      'Attempts (With Blanks)': metrics.total,
      'Required Field': '',  // User fills in
      'Accuracy Required': '', // User fills in
      'Criteria Met': '',  // User fills in
      'Difficulty': '',  // User fills in
      'Owner': '',  // User fills in
      'Field Type': ''  // User fills in
    })

    totalAccuracyNoBlanks += accuracyNoBlanks
    totalAccuracyWithBlanks += accuracyWithBlanks
    fieldCount++
  }

  // Add empty rows for spacing
  summaryRows.push({
    'Field': '', 'Accuracy (No Blanks)': '', 'Accuracy (With Blanks)': '',
    'Attempts (No Blanks)': '', 'Attempts (With Blanks)': '',
    'Required Field': '', 'Accuracy Required': '', 'Criteria Met': '',
    'Difficulty': '', 'Owner': '', 'Field Type': ''
  })
  summaryRows.push({
    'Field': '', 'Accuracy (No Blanks)': '', 'Accuracy (With Blanks)': '',
    'Attempts (No Blanks)': '', 'Attempts (With Blanks)': '',
    'Required Field': '', 'Accuracy Required': '', 'Criteria Met': '',
    'Difficulty': '', 'Owner': '', 'Field Type': ''
  })

  // Add summary statistics
  const avgNoBlanks = fieldCount > 0 ? totalAccuracyNoBlanks / fieldCount : 0
  const avgWithBlanks = fieldCount > 0 ? totalAccuracyWithBlanks / fieldCount : 0

  summaryRows.push({
    'Field': 'AVERAGE TOTAL FIELDS ACCURACY',
    'Accuracy (No Blanks)': (avgNoBlanks * 100).toFixed(2) + '%',
    'Accuracy (With Blanks)': (avgWithBlanks * 100).toFixed(2) + '%',
    'Attempts (No Blanks)': '',
    'Attempts (With Blanks)': 'All Fields',
    'Required Field': '', 'Accuracy Required': '', 'Criteria Met': '',
    'Difficulty': '', 'Owner': '', 'Field Type': ''
  })

  // Calculate percentage of fields below 60%
  let fieldsBelow60NoBlanks = 0
  let fieldsBelow60WithBlanks = 0
  for (const [_, metrics] of sortedFields) {
    const accNoBlanks = metrics.recallTotal > 0 ? metrics.recallCorrect / metrics.recallTotal : 0
    const accWithBlanks = metrics.total > 0 ? metrics.correct / metrics.total : 0
    if (accNoBlanks < 0.6) fieldsBelow60NoBlanks++
    if (accWithBlanks < 0.6) fieldsBelow60WithBlanks++
  }

  summaryRows.push({
    'Field': '', 'Accuracy (No Blanks)': '', 'Accuracy (With Blanks)': '',
    'Attempts (No Blanks)': '', 'Attempts (With Blanks)': '',
    'Required Field': '', 'Accuracy Required': '', 'Criteria Met': '',
    'Difficulty': '', 'Owner': '', 'Field Type': ''
  })

  summaryRows.push({
    'Field': '% TOTAL FIELDS BELOW 60%',
    'Accuracy (No Blanks)': fieldCount > 0 ? ((fieldsBelow60NoBlanks / fieldCount) * 100).toFixed(2) + '%' : '0%',
    'Accuracy (With Blanks)': fieldCount > 0 ? ((fieldsBelow60WithBlanks / fieldCount) * 100).toFixed(2) + '%' : '0%',
    'Attempts (No Blanks)': '',
    'Attempts (With Blanks)': 'All Fields',
    'Required Field': '', 'Accuracy Required': '', 'Criteria Met': '',
    'Difficulty': '', 'Owner': '', 'Field Type': ''
  })

  // Create workbook
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.json_to_sheet(summaryRows)

  // Set column widths
  ws['!cols'] = [
    { wch: 40 },  // Field
    { wch: 18 },  // Accuracy (No Blanks)
    { wch: 20 },  // Accuracy (With Blanks)
    { wch: 18 },  // Attempts (No Blanks)
    { wch: 20 },  // Attempts (With Blanks)
    { wch: 14 },  // Required Field
    { wch: 16 },  // Accuracy Required
    { wch: 12 },  // Criteria Met
    { wch: 10 },  // Difficulty
    { wch: 10 },  // Owner
    { wch: 15 }   // Field Type
  ]

  XLSX.utils.book_append_sheet(wb, ws, 'Summary')

  // Generate filename with timestamp
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5)
  const filename = `accuracy-summary-${timestamp}.xlsx`

  // Download the file
  XLSX.writeFile(wb, filename)
}

function prepareValuesData(
  rows: FieldComparison[],
  classify: (r: FieldComparison) => Confusion,
  stringConfig?: any,
  fieldRules?: any[]
) {
  const valuesData: Array<{
    'Document Name': string;
    'Field': string;
    'Subcolumn Name': string;
    'Row': number | string;
    'Actual Value': string;
    'Expected Value': string;
    'Mismatch': boolean;
    'Status': string;
  }> = []

  for (const r of rows) {
    const confusion = classify(r)

    // Handle table-like fields with subcolumns (detect dynamically)
    const actualTableDetected = asTable(r.actual)
    const expectedTableDetected = asTable(r.expected)
    if (actualTableDetected || expectedTableDetected) {
      let actualTable = actualTableDetected || []
      let expectedTable = expectedTableDetected || []

      // Apply ignored columns from global config
      try {
        const cfg: any = (typeof window !== 'undefined') ? (window as any).accuracyToolConfig : undefined
        const ignored: string[] | undefined = cfg?.ignoredTableColumns?.[r.fieldName]
        if (ignored && ignored.length > 0) {
          const prune = (tbl: Array<Record<string, any>>) => tbl.map(row => {
            const copy: any = { ...row }
            for (const col of ignored) delete copy[col]
            return copy
          })
          actualTable = prune(actualTable)
          expectedTable = prune(expectedTable)
        }
      } catch {}
      
      // Get all unique column names
      const columns = new Set<string>()
      for (const row of actualTable) {
        if (row && typeof row === 'object') {
          Object.keys(row).forEach(col => columns.add(col))
        }
      }
      for (const row of expectedTable) {
        if (row && typeof row === 'object') {
          Object.keys(row).forEach(col => columns.add(col))
        }
      }
      
      // Helper to parse JSON strings
      const tryParseJson = (v: unknown): unknown => {
        if (typeof v !== 'string') return v
        const trimmed = v.trim()
        if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return v
        try {
          return JSON.parse(trimmed)
        } catch {
          return v
        }
      }
      
      // Process each column
      for (const col of columns) {
        const maxRows = Math.max(actualTable.length, expectedTable.length)
        
        for (let i = 0; i < maxRows; i++) {
          const actualValue = actualTable[i]?.[col]
          const expectedValue = expectedTable[i]?.[col]
          
          // Check if this cell contains a JSON string that should be expanded
          const actualParsed = tryParseJson(actualValue)
          const expectedParsed = tryParseJson(expectedValue)
          const actualIsNestedJson = actualParsed !== actualValue && typeof actualParsed === 'object' && actualParsed !== null && !Array.isArray(actualParsed)
          const expectedIsNestedJson = expectedParsed !== expectedValue && typeof expectedParsed === 'object' && expectedParsed !== null && !Array.isArray(expectedParsed)
          
          if (actualIsNestedJson || expectedIsNestedJson) {
            // Expand JSON string to nested paths
            const actualFlat = actualIsNestedJson ? flattenObject(actualParsed, '', 10) : {}
            const expectedFlat = expectedIsNestedJson ? flattenObject(expectedParsed, '', 10) : {}
            const allPaths = new Set<string>([...Object.keys(actualFlat), ...Object.keys(expectedFlat)])
            
            for (const path of allPaths) {
              const av = actualFlat[path]
              const ev = expectedFlat[path]
              const pathStatus = compareCell(av, ev, r.fieldName, `${col}.${path}`, stringConfig, fieldRules)
              const pathMismatch = pathStatus !== 'match'
              
              valuesData.push({
                'Document Name': r.documentKey,
                'Field': r.fieldName,
                'Subcolumn Name': `${col}.${path}`, // Full nested path like name.firstName
                'Row': i + 1,
                'Actual Value': formatValueForExcel(av),
                'Expected Value': formatValueForExcel(ev),
                'Mismatch': pathMismatch,
                'Status': confusion
              })
            }
          } else {
            // Regular cell - no nested JSON
            const cellStatus = compareCell(actualValue, expectedValue, r.fieldName, col, stringConfig, fieldRules)
            const cellMismatch = cellStatus !== 'match'
            
            valuesData.push({
              'Document Name': r.documentKey,
              'Field': r.fieldName,
              'Subcolumn Name': col,
              'Row': i + 1,
              'Actual Value': formatValueForExcel(actualValue),
              'Expected Value': formatValueForExcel(expectedValue),
              'Mismatch': cellMismatch,
              'Status': confusion
            })
          }
        }
      }
    } else if (r.valueType === 'list' && r.diff && typeof r.diff === 'object' && (r.diff as any).mode === 'list') {
      // Handle list fields with element-level diff data
      const diff = r.diff as any
      if (diff.itemPairs && Array.isArray(diff.itemPairs)) {
        for (const pair of diff.itemPairs) {
          const cellMismatch = pair.status !== 'match'
          valuesData.push({
            'Document Name': r.documentKey,
            'Field': r.fieldName,
            'Subcolumn Name': pair.path || '', // Use path as subcolumn (dot notation)
            'Row': '', // List elements use path instead of row number
            'Actual Value': formatValueForExcel(pair.actual),
            'Expected Value': formatValueForExcel(pair.expected),
            'Mismatch': cellMismatch,
            'Status': confusion
          })
        }
      } else {
        // Fallback if itemPairs not available
        const cellStatus = compareCell(r.actual, r.expected, r.fieldName, undefined, stringConfig, fieldRules)
        const fieldMismatch = cellStatus !== 'match'
        
        valuesData.push({
          'Document Name': r.documentKey,
          'Field': r.fieldName,
          'Subcolumn Name': '', // Empty for fields without element details
          'Row': '',
          'Actual Value': formatValueForExcel(r.actual),
          'Expected Value': formatValueForExcel(r.expected),
          'Mismatch': fieldMismatch,
          'Status': confusion
        })
      }
    } else if (r.diff && typeof r.diff === 'object' && (r.diff as any).mode === 'dict') {
      // Handle nested dictionary fields with element-level diff data (dot notation paths)
      const diff = r.diff as any
      if (diff.itemPairs && Array.isArray(diff.itemPairs)) {
        for (const pair of diff.itemPairs) {
          const cellMismatch = pair.status !== 'match'
          valuesData.push({
            'Document Name': r.documentKey,
            'Field': r.fieldName,
            'Subcolumn Name': pair.path || '', // Use path as subcolumn (full dot notation like name.first)
            'Row': '', // Dict elements use path instead of row number
            'Actual Value': formatValueForExcel(pair.actual),
            'Expected Value': formatValueForExcel(pair.expected),
            'Mismatch': cellMismatch,
            'Status': confusion
          })
        }
      } else {
        // Fallback to flattenObject if itemPairs not available
        const actualFlat = flattenObject(r.actual, '', 10)
        const expectedFlat = flattenObject(r.expected, '', 10)
        const allPaths = new Set<string>([...Object.keys(actualFlat), ...Object.keys(expectedFlat)])
        
        for (const path of allPaths) {
          const actualValue = actualFlat[path]
          const expectedValue = expectedFlat[path]
          const cellStatus = compareCell(actualValue, expectedValue, r.fieldName, path, stringConfig, fieldRules)
          const cellMismatch = cellStatus !== 'match'
          
          valuesData.push({
            'Document Name': r.documentKey,
            'Field': r.fieldName,
            'Subcolumn Name': path,
            'Row': '',
            'Actual Value': formatValueForExcel(actualValue),
            'Expected Value': formatValueForExcel(expectedValue),
            'Mismatch': cellMismatch,
            'Status': confusion
          })
        }
      }
    } else if (r.valueType === 'json') {
      // Handle nested dictionary/JSON fields by flattening to dot notation paths
      const actualFlat = flattenObject(r.actual, '', 10)
      const expectedFlat = flattenObject(r.expected, '', 10)
      
      // Get all unique paths from both actual and expected
      const allPaths = new Set<string>([...Object.keys(actualFlat), ...Object.keys(expectedFlat)])
      
      if (allPaths.size === 0) {
        // Empty object - output single row
        const cellStatus = compareCell(r.actual, r.expected, r.fieldName, undefined, stringConfig, fieldRules)
        const fieldMismatch = cellStatus !== 'match'
        
        valuesData.push({
          'Document Name': r.documentKey,
          'Field': r.fieldName,
          'Subcolumn Name': '',
          'Row': '',
          'Actual Value': formatValueForExcel(r.actual),
          'Expected Value': formatValueForExcel(r.expected),
          'Mismatch': fieldMismatch,
          'Status': confusion
        })
      } else {
        // Output a row for each nested path
        for (const path of allPaths) {
          const actualValue = actualFlat[path]
          const expectedValue = expectedFlat[path]
          
          // Compare the values at this path
          const cellStatus = compareCell(actualValue, expectedValue, r.fieldName, path, stringConfig, fieldRules)
          const cellMismatch = cellStatus !== 'match'
          
          valuesData.push({
            'Document Name': r.documentKey,
            'Field': r.fieldName,
            'Subcolumn Name': path, // Use the nested path as subcolumn
            'Row': '',
            'Actual Value': formatValueForExcel(actualValue),
            'Expected Value': formatValueForExcel(expectedValue),
            'Mismatch': cellMismatch,
            'Status': confusion
          })
        }
      }
    } else {
      // Handle non-table, non-list fields (scalar values)
      const cellStatus = compareCell(r.actual, r.expected, r.fieldName, undefined, stringConfig, fieldRules)
      const fieldMismatch = cellStatus !== 'match'
      
      valuesData.push({
        'Document Name': r.documentKey,
        'Field': r.fieldName,
        'Subcolumn Name': '', // Empty for scalar fields
        'Row': '', // Empty for scalar fields
        'Actual Value': formatValueForExcel(r.actual),
        'Expected Value': formatValueForExcel(r.expected),
        'Mismatch': fieldMismatch,
        'Status': confusion
      })
    }
  }

  return valuesData
}

