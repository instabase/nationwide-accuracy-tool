import type { DocumentSplit, SplitComparison, FieldComparison, Confusion, TableCompareMode, RowMatchConfig, ListCompareMode } from './types'
import { compareTablesCell, compareTablesWhole, compareCell, compareTables } from './tableCompare'
import { normalizeTableFormat } from './tableFormatConverter'
import { compareMultilevelLists, isMultilevelList, flattenToPaths } from './listCompare'

/**
 * Check if a value is a plain nested dictionary (not an array, not a table, not a primitive)
 * Returns true for objects with nested structure that should be flattened to dot notation
 */
function isNestedDict(value: unknown): boolean {
  if (value === null || value === undefined) return false
  if (typeof value !== 'object') return false
  if (Array.isArray(value)) return false
  
  // Check if it has any keys
  const keys = Object.keys(value as object)
  if (keys.length === 0) return false
  
  // Check if any values are objects (nested)
  for (const key of keys) {
    const val = (value as Record<string, unknown>)[key]
    if (val !== null && typeof val === 'object') {
      return true // Has nested structure
    }
  }
  
  return false
}


/**
 * Convert page numbers array to a readable range string
 */
export function pageNumbersToRange(pageNumbers: number[]): string {
  if (pageNumbers.length === 0) return ''
  if (pageNumbers.length === 1) return String(pageNumbers[0])
  
  const sorted = [...pageNumbers].sort((a, b) => a - b)
  const ranges: string[] = []
  let start = sorted[0]
  let end = sorted[0]
  
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === end + 1) {
      end = sorted[i]
    } else {
      ranges.push(start === end ? String(start) : `${start}-${end}`)
      start = end = sorted[i]
    }
  }
  ranges.push(start === end ? String(start) : `${start}-${end}`)
  
  return ranges.join(', ')
}

/**
 * Check if two page ranges overlap
 */
export function pagesOverlap(range1: string, range2: string): boolean {
  const pages1 = parsePageRange(range1)
  const pages2 = parsePageRange(range2)
  
  return pages1.some(page => pages2.includes(page))
}

/**
 * Check if two page ranges are exactly the same
 */
export function exactPageMatch(range1: string, range2: string): boolean {
  const pages1 = parsePageRange(range1).sort((a, b) => a - b)
  const pages2 = parsePageRange(range2).sort((a, b) => a - b)
  
  if (pages1.length !== pages2.length) return false
  return pages1.every((page, i) => page === pages2[i])
}

/**
 * Parse a page range string into an array of page numbers
 */
function parsePageRange(range: string): number[] {
  const pages: number[] = []
  const parts = range.split(',').map(s => s.trim())
  
  for (const part of parts) {
    if (part.includes('-')) {
      const [start, end] = part.split('-').map(s => parseInt(s.trim()))
      if (!isNaN(start) && !isNaN(end)) {
        for (let i = start; i <= end; i++) {
          pages.push(i)
        }
      }
    } else {
      const page = parseInt(part)
      if (!isNaN(page)) {
        pages.push(page)
      }
    }
  }
  
  return pages
}

/**
 * Find the best matching split based on page overlap
 */
export function findBestOverlap(actualSplit: DocumentSplit, candidates: DocumentSplit[]): DocumentSplit {
  let bestMatch = candidates[0]
  let maxOverlap = 0
  
  for (const candidate of candidates) {
    const actualPages = parsePageRange(actualSplit.pageRange)
    const candidatePages = parsePageRange(candidate.pageRange)
    const overlap = actualPages.filter(page => candidatePages.includes(page)).length
    
    if (overlap > maxOverlap) {
      maxOverlap = overlap
      bestMatch = candidate
    }
  }
  
  return bestMatch
}

/**
 * Convert API/JSON response to DocumentSplit objects
 * 
 * Handles two formats:
 * 1. JSON/API: Uses original_file_name as base document key, splits based on page_numbers
 * 2. Excel (via RunResultFile): Uses input_file_path as base document key, splits based on record_id
 */
export function convertApiToDocumentSplits(files: any[]): DocumentSplit[] {
  const splits: DocumentSplit[] = []
  
  for (const file of files) {
    // Determine the base document key:
    // - For JSON/API: Prefer original_file_name
    // - For Excel: Use input_file_path (which is already the file_name part from file_and_record_id)
    let baseDocumentKey: string
    
    if (file.original_file_name) {
      // JSON/API format: Use original_file_name directly
      baseDocumentKey = file.original_file_name
    } else if (typeof file.input_file_path === 'string') {
      // Extract just the filename from path (handles Unix and Windows paths)
      const pathParts = file.input_file_path.split(/[/\\]/)
      baseDocumentKey = pathParts[pathParts.length - 1] || file.input_file_path
    } else {
      baseDocumentKey = 'document'
    }
    
    for (const doc of file.documents ?? []) {
      const className = doc.class_name || 'Other'
      const pageNumbers = doc.page_numbers || [1]
      const pageRange = pageNumbersToRange(pageNumbers)
      
      // Determine split identifier:
      // - If record_id is present (from Excel file_and_record_id format), use that
      // - Otherwise, use page range (for JSON/API format)
      let documentKey: string
      let splitId: string
      
      if (doc.record_id !== undefined && doc.record_id !== null && doc.record_id !== '') {
        // Excel format with record_id: documentKey is just the file name
        // splitId includes the record_id for matching
        documentKey = baseDocumentKey
        splitId = `${baseDocumentKey}_${doc.record_id}_${className}`.replace(/[^a-zA-Z0-9_-]/g, '_')
      } else {
        // JSON/API format: use original_file_name as documentKey for exact matching
        // splitId includes page range for tracking
        documentKey = baseDocumentKey
        splitId = `${baseDocumentKey}_${pageRange}_${className}`.replace(/[^a-zA-Z0-9_-]/g, '_')
      }
      
      const fields: Record<string, unknown> = {}
      const validations: Record<string, boolean> = {}
      
      for (const field of doc.fields ?? []) {
        const fieldName = field.field_name || field.name
        if (fieldName) {
          fields[fieldName] = field.value
          
          // Extract validation from field if available
          if (field.validations?.valid !== undefined) {
            validations[fieldName] = field.validations.valid
          }
        }
      }
      
      splits.push({
        splitId,
        documentKey,
        className,
        pageNumbers,
        pageRange,
        fields,
        validations: Object.keys(validations).length > 0 ? validations : undefined,
        // Store record_id if present for matching purposes
        recordId: doc.record_id
      })
    }
  }
  
  return splits
}

/**
 * Find the best matching expected split for an actual split.
 * Matching strategy:
 * 1. If both have recordId, match by recordId
 * 2. Otherwise, match by page range overlap
 * 3. Fall back to first available if no better match found
 */
function findBestMatchingSplit(
  actualSplit: DocumentSplit, 
  candidates: DocumentSplit[], 
  processedExpected: Set<string>
): DocumentSplit | null {
  const available = candidates.filter(exp => !processedExpected.has(exp.splitId))
  if (available.length === 0) return null
  
  // If actual has recordId, try to find matching recordId first
  if (actualSplit.recordId) {
    const recordMatch = available.find(exp => exp.recordId === actualSplit.recordId)
    if (recordMatch) return recordMatch
  }
  
  // Try to find exact page range match
  const exactMatch = available.find(exp => 
    exactPageMatch(actualSplit.pageRange, exp.pageRange)
  )
  if (exactMatch) return exactMatch
  
  // Try to find overlapping page range
  const overlappingCandidates = available.filter(exp => 
    pagesOverlap(actualSplit.pageRange, exp.pageRange)
  )
  if (overlappingCandidates.length > 0) {
    return findBestOverlap(actualSplit, overlappingCandidates)
  }
  
  // Fall back to first available
  return available[0]
}

/**
 * Compare document splits and generate comparison results
 * 
 * Matching strategy:
 * - For Excel with file_and_record_id: Match by documentKey (file_name) and recordId
 * - For JSON/API: Match by documentKey (original_file_name) and page range
 */
export function compareSplits(
  actualSplits: DocumentSplit[], 
  expectedSplits: DocumentSplit[], 
  tableCompareMode: TableCompareMode = 'cell',
  tableCompareConfig: RowMatchConfig = { strategy: 'auto', similarityThreshold: 0.8 },
  stringCompare?: import('./types').StringCompareConfig,
  fieldRules?: import('./types').FieldRule[],
  _tableMetricsGranularity: 'field' | 'auto' = 'auto',
  listCompareMode: ListCompareMode = 'element'
): SplitComparison[] {
  const comparisons: SplitComparison[] = []
  const processedExpected = new Set<string>()
  
  // Pre-compute map of expected splits by documentKey (file name / original_file_name)
  const expectedKeyMap = new Map<string, DocumentSplit[]>()
  for (const exp of expectedSplits) {
    const key = exp.documentKey
    if (!expectedKeyMap.has(key)) {
      expectedKeyMap.set(key, [])
    }
    expectedKeyMap.get(key)!.push(exp)
  }
  
  // Process actual splits
  for (const actualSplit of actualSplits) {
    // Match by documentKey (file name)
    const candidates = expectedKeyMap.get(actualSplit.documentKey) || []
    const bestMatch = findBestMatchingSplit(actualSplit, candidates, processedExpected)
    
    if (!bestMatch) {
      // Extra split - no matching expected split
      comparisons.push({
        documentKey: actualSplit.documentKey,
        actualSplit,
        splitValidation: false,
        classValidation: false,
        fieldValidations: {},
        splitStatus: 'extra',
        classStatus: 'extra',
        overallStatus: 'FP',
        fieldComparisons: []
      })
    } else {
      // Found a matching expected split
      processedExpected.add(bestMatch.splitId)
      
      // Validate split accuracy - check if recordId or page range matches
      let splitCorrect = true
      
      // For Excel format with recordId, check recordId match
      // Convert to string for comparison to handle type mismatches (e.g., "0" vs 0)
      const actualRecordId = actualSplit.recordId !== undefined && actualSplit.recordId !== null 
        ? String(actualSplit.recordId).trim() 
        : ''
      const expectedRecordId = bestMatch.recordId !== undefined && bestMatch.recordId !== null 
        ? String(bestMatch.recordId).trim() 
        : ''
      
      // Determine matching strategy:
      // 1. If both have recordId, they must match
      // 2. If only expected has recordId (API actual vs Excel golden), consider correct if documentKey matched
      //    (since we already matched by documentKey to get here, the split is correct)
      // 3. If neither has recordId, check page range
      if (actualRecordId && expectedRecordId) {
        // Both have recordId - must match exactly
        splitCorrect = actualRecordId === expectedRecordId
      } else if (!actualRecordId && expectedRecordId) {
        // Actual from API (no recordId) vs Expected from Excel (has recordId)
        // Since we already matched by documentKey, consider the split correct
        // This handles the case where run results come from API and goldens from Excel
        splitCorrect = true
      } else if (actualRecordId && !expectedRecordId) {
        // Actual from Excel (has recordId) vs Expected from API (no recordId)
        // Same logic - documentKey match is sufficient
        splitCorrect = true
      } else {
        // Neither has recordId - check page range for JSON/API format
        splitCorrect = exactPageMatch(actualSplit.pageRange, bestMatch.pageRange)
      }
      
      // Validate class (only if split correct)
      // Use case-insensitive string matching on raw class names (Excel sheet names)
      const actualClassName = (actualSplit.className || '').trim().toLowerCase()
      const expectedClassName = (bestMatch.className || '').trim().toLowerCase()
      const classCorrect = splitCorrect && (actualClassName === expectedClassName)
      
      // Field validations (only if both split + class correct)
      const fieldValidations: Record<string, boolean> = {}
      const fieldComparisons: FieldComparison[] = []
      
      if (splitCorrect && classCorrect) {
        // Compare fields
        const allFieldNames = new Set([
          ...Object.keys(actualSplit.fields),
          ...Object.keys(bestMatch.fields)
        ])
        
        for (const fieldName of allFieldNames) {
          let actual = actualSplit.fields[fieldName]
          let expected = bestMatch.fields[fieldName]

          // Table-aware comparison (auto-detect table-like JSON strings, supports both formats)
          // normalizeTableFormat handles both array-of-objects and array-of-arrays formats
          const aTable = normalizeTableFormat(actual)
          const eTable = normalizeTableFormat(expected)
          

          // Check if this is a multilevel list (not a table)
          const actualIsList = isMultilevelList(actual)
          const expectedIsList = isMultilevelList(expected)
          
          // If either side is a table (but not a multilevel list), treat as table comparison
          if ((aTable || eTable) && !actualIsList && !expectedIsList) {
            const safeActual = aTable || []
            const safeExpected = eTable || []
            let cmpAccuracy = 0
            let diffData: any
            
            // Use central compareTables for rich diff in row/cell modes
            if (tableCompareMode === 'row' || tableCompareMode === 'cell') {
              const res = compareTables(safeActual, safeExpected, tableCompareMode, tableCompareConfig, { fieldName, stringCfg: stringCompare, fieldRules })
              const cellsTotal = res.summary.cellsTotal || 0
              const cellsCorrect = res.summary.cellsCorrect || 0
              cmpAccuracy = cellsTotal > 0 ? cellsCorrect / cellsTotal : 1
              if (tableCompareMode === 'row') {
                diffData = {
                  mode: 'row',
                  accuracy: cmpAccuracy,
                  matchedRows: res.summary.rowsMatched,
                  totalRows: res.summary.rowsTotal,
                  rowPairs: res.rowPairs,
                  unmatchedActual: res.unmatchedActual,
                  unmatchedExpected: res.unmatchedExpected,
                  columns: res.columns,
                  strategy: tableCompareConfig?.strategy,
                  threshold: tableCompareConfig?.similarityThreshold ?? 0.8
                }
              } else {
                diffData = {
                  mode: 'cell',
                  accuracy: cmpAccuracy,
                  matchingCells: cellsCorrect,
                  totalCells: cellsTotal,
                  fp: res.summary.cellsFp || 0,
                  fn: res.summary.cellsFn || 0,
                  rowPairs: res.rowPairs,
                  unmatchedActual: res.unmatchedActual,
                  unmatchedExpected: res.unmatchedExpected,
                  columns: res.columns,
                  strategy: tableCompareConfig?.strategy,
                  threshold: tableCompareConfig?.similarityThreshold ?? 0.8,
                  columnMetrics: res.columnMetrics
                }
              }
            } else if (tableCompareMode === 'whole') {
              const result = compareTablesWhole(safeActual, safeExpected)
              cmpAccuracy = result.accuracy
              diffData = { mode: 'whole', accuracy: result.accuracy, isMatch: result.isMatch }
            } else {
              // Fallback (should not hit)
              const result = compareTablesCell(safeActual, safeExpected, tableCompareConfig, { fieldName, stringCfg: stringCompare, fieldRules })
              cmpAccuracy = result.accuracy
              const totalFp = result.columnMetrics.reduce((sum, cm) => sum + cm.fp, 0)
              const totalFn = result.columnMetrics.reduce((sum, cm) => sum + cm.fn, 0)
              diffData = { 
                mode: 'cell', 
                accuracy: result.accuracy, 
                matchingCells: result.matchingCells, 
                totalCells: result.totalCells,
                fp: totalFp,
                fn: totalFn
              }
            }
            
            // Use a more reasonable threshold when field rules are present
            // If rules are defined, use 80% threshold, otherwise require 100%
            const threshold = fieldRules && fieldRules.length > 0 ? 0.8 : 1.0
            const fieldMatch = cmpAccuracy >= threshold
            
            // Debug logging for table comparison
            // Note: removed verbose logging for performance
            
            fieldValidations[fieldName] = fieldMatch

            // Always push a single comparison row per table field for UI rendering.
            // Detailed cell/row information is preserved in `diff` for behind-the-scenes metrics.
            fieldComparisons.push({
              documentKey: actualSplit.documentKey,
              splitId: actualSplit.splitId,
              fieldName,
              valueType: 'table',
              status: fieldMatch ? 'match' : 'mismatch',
              actual: safeActual,
              expected: safeExpected,
              diff: diffData,
              splitStatus: 'correct',
              classStatus: 'correct'
            })
          } else if ((actualIsList || expectedIsList) && listCompareMode === 'element') {
            // Multilevel list comparison with dot notation
            const listResult = compareMultilevelLists(actual, expected, fieldName, stringCompare, fieldRules)
            
            const diffData = {
              mode: 'list',
              accuracy: listResult.accuracy,
              totalItems: listResult.totalItems,
              matchingItems: listResult.matchingItems,
              itemPairs: listResult.itemPairs,
              missingPaths: listResult.missingPaths,
              extraPaths: listResult.extraPaths,
              pathMetrics: listResult.pathMetrics
            }
            
            // Use a more reasonable threshold when field rules are present
            const threshold = fieldRules && fieldRules.length > 0 ? 0.8 : 1.0
            const fieldMatch = listResult.accuracy >= threshold
            
            fieldValidations[fieldName] = fieldMatch
            
            // Push the main field comparison with summary
            fieldComparisons.push({
              documentKey: actualSplit.documentKey,
              splitId: actualSplit.splitId,
              fieldName,
              valueType: 'list',
              status: fieldMatch ? 'match' : 'mismatch',
              actual,
              expected,
              diff: diffData,
              splitStatus: 'correct',
              classStatus: 'correct'
            })
            
            // Also push individual element comparisons with dot notation paths
            for (const itemPair of listResult.itemPairs) {
              const elementFieldName = `${fieldName}.${itemPair.path}`
              
              fieldComparisons.push({
                documentKey: actualSplit.documentKey,
                splitId: actualSplit.splitId,
                fieldName: elementFieldName,
                valueType: 'string', // Individual elements are treated as scalar values
                status: itemPair.status,
                actual: itemPair.actual,
                expected: itemPair.expected,
                splitStatus: 'correct',
                classStatus: 'correct'
              })
            }
          } else if (isNestedDict(actual) || isNestedDict(expected)) {
            // Nested dictionary comparison with dot notation (like reporter.name.first_name)
            // Flatten both actual and expected to dot-notation paths
            const actualFlattened = flattenToPaths(actual)
            const expectedFlattened = flattenToPaths(expected)
            
            // Create maps for quick lookup
            const actualMap = new Map<string, unknown>()
            const expectedMap = new Map<string, unknown>()
            
            for (const item of actualFlattened) {
              actualMap.set(item.path, item.value)
            }
            for (const item of expectedFlattened) {
              expectedMap.set(item.path, item.value)
            }
            
            // Get all unique paths
            const allPaths = new Set([...actualMap.keys(), ...expectedMap.keys()])
            
            let totalItems = 0
            let matchingItems = 0
            const itemPairs: Array<{ path: string; actual?: unknown; expected?: unknown; status: import('./types').CellStatus }> = []
            const pathMetrics: Record<string, { total: number; correct: number; fp: number; fn: number }> = {}
            
            // Helper to update path metrics
            const updatePathMetric = (path: string, status: import('./types').CellStatus) => {
              const lastDot = path.lastIndexOf('.')
              const parentPath = lastDot > 0 ? path.substring(0, lastDot) : '(root)'
              
              if (!pathMetrics[parentPath]) {
                pathMetrics[parentPath] = { total: 0, correct: 0, fp: 0, fn: 0 }
              }
              
              pathMetrics[parentPath].total++
              
              if (status === 'match') {
                pathMetrics[parentPath].correct++
              } else if (status === 'missing') {
                pathMetrics[parentPath].fn++
              } else {
                pathMetrics[parentPath].fp++
              }
            }
            
            // Compare each path
            for (const path of allPaths) {
              const actualValue = actualMap.get(path)
              const expectedValue = expectedMap.get(path)
              
              const fullPath = `${fieldName}.${path}`
              let status: import('./types').CellStatus
              
              if (actualMap.has(path) && expectedMap.has(path)) {
                status = compareCell(actualValue, expectedValue, fullPath, undefined, stringCompare, fieldRules)
              } else if (!actualMap.has(path)) {
                status = 'missing'
              } else {
                status = 'extra'
              }
              
              itemPairs.push({ path, actual: actualValue, expected: expectedValue, status })
              totalItems++
              if (status === 'match') matchingItems++
              updatePathMetric(path, status)
            }
            
            // Sort item pairs by path
            itemPairs.sort((a, b) => a.path.localeCompare(b.path))
            
            const accuracy = totalItems > 0 ? matchingItems / totalItems : 1
            const threshold = fieldRules && fieldRules.length > 0 ? 0.8 : 1.0
            const fieldMatch = accuracy >= threshold
            
            const diffData = {
              mode: 'dict',
              accuracy,
              totalItems,
              matchingItems,
              itemPairs,
              pathMetrics
            }
            
            fieldValidations[fieldName] = fieldMatch
            
            // Push the main field comparison with summary
            fieldComparisons.push({
              documentKey: actualSplit.documentKey,
              splitId: actualSplit.splitId,
              fieldName,
              valueType: 'json',
              status: fieldMatch ? 'match' : 'mismatch',
              actual,
              expected,
              diff: diffData,
              splitStatus: 'correct',
              classStatus: 'correct'
            })
            
            // Also push individual path comparisons with dot notation
            for (const itemPair of itemPairs) {
              const elementFieldName = `${fieldName}.${itemPair.path}`
              
              fieldComparisons.push({
                documentKey: actualSplit.documentKey,
                splitId: actualSplit.splitId,
                fieldName: elementFieldName,
                valueType: 'string',
                status: itemPair.status,
                actual: itemPair.actual,
                expected: itemPair.expected,
                splitStatus: 'correct',
                classStatus: 'correct'
              })
            }
          } else {
            // Apply per-field rules before comparing, including nested JSON keys via "field.key" patterns
            const nameKey = fieldName
            let forced: boolean | undefined
          if (fieldRules && fieldRules.length > 0) {
              const stringCfg = stringCompare || { mode: 'exact', trim: true, normalizeWhitespace: true, caseInsensitive: false, ignoreLeadingZeros: false }
              const normalize = (s: unknown): string => {
                if (s === undefined || s === null) return ''
                let out = String(s)
                if (stringCfg.trim) out = out.trim()
                if (stringCfg.normalizeWhitespace) out = out.replace(/\s+/g, ' ')
                if (stringCfg.caseInsensitive) out = out.toLowerCase()
                if (stringCfg.ignoreLeadingZeros && /^\d+(?:\.\d+)?$/.test(out)) {
                  out = out.replace(/^0+(?=\d)/, '')
                  if (out === '') out = '0'
                }
                if ((stringCfg as any)?.ignoreChars && (stringCfg as any).ignoreChars.length > 0) {
                  const chars = (stringCfg as any).ignoreChars as string
                  const escape = (ch: string) => ch.replace(/[\\\]\[\-^]/g, (m) => `\\${m}`)
                  const charClass = `[${Array.from(new Set(chars.split(''))).map(escape).join('')}]`
                  out = out.replace(new RegExp(charClass, 'g'), '')
                }
                return out
              }

              // Build candidate names to test rules against: fieldName and fieldName.key for object-like values
              const candidateMap: Array<{ key: string; a: unknown; e: unknown }> = [{ key: nameKey, a: actual, e: expected }]
              const aObj = actual && typeof actual === 'object' && !Array.isArray(actual) ? (actual as any) : undefined
              const eObj = expected && typeof expected === 'object' && !Array.isArray(expected) ? (expected as any) : undefined
              if (aObj || eObj) {
                const subKeys = new Set<string>([...Object.keys(aObj || {}), ...Object.keys(eObj || {})])
                for (const k of subKeys) {
                  candidateMap.push({ key: `${nameKey}.${k}`, a: aObj?.[k], e: eObj?.[k] })
                }
              }

              const evalRule = (rule: import('./types').FieldRule, av: unknown, ev: unknown): boolean => {
                let actNorm = normalize(av)
                let expNorm = normalize(ev)
                const actStr = actNorm === '' ? 'empty' : actNorm
                const expStr = expNorm === '' ? 'empty' : expNorm
                // Special comparator: contains (uses both sides)
                if (rule.comparator === 'contains') {
                  const direction = rule.containsDirection || 'either'
                  if (rule.removeChars && rule.removeChars.length > 0) {
                    const escape = (ch: string) => ch.replace(/[\\\]\[\-^]/g, (m) => `\\${m}`)
                    const charClass = `[${Array.from(new Set(rule.removeChars.split(''))).map(escape).join('')}]`
                    const rx = new RegExp(charClass, 'g')
                    actNorm = actNorm.replace(rx, '')
                    expNorm = expNorm.replace(rx, '')
                  }
                  const aInB = expNorm.includes(actNorm)
                  const bInA = actNorm.includes(expNorm)
                  const ok = direction === 'actualInExpected' ? aInB : direction === 'expectedInActual' ? bInA : (aInB || bInA)
                  return ok
                }
                // Special comparator: levenshtein dynamic (no custom targets -> compare A vs E)
                if (rule.comparator === 'levenshtein' && !rule.actualCustom && !rule.expectedCustom && (!rule.whenActual || rule.whenActual === 'any') && (!rule.andExpected || rule.andExpected === 'any')) {
                  const thr = rule.threshold ?? (stringCompare?.threshold ?? 0.8)
                  const sim = (() => {
                    let a = actNorm, b = expNorm
                    if (rule.removeChars && rule.removeChars.length > 0) {
                      const escape = (ch: string) => ch.replace(/[\\\]\[\-^]/g, (m) => `\\${m}`)
                      const charClass = `[${Array.from(new Set(rule.removeChars.split(''))).map(escape).join('')}]`
                      const rx = new RegExp(charClass, 'g')
                      a = a.replace(rx, '')
                      b = b.replace(rx, '')
                    }
                    const m = a.length, n = b.length
                    if (m === 0 && n === 0) return 1
                    const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0))
                    for (let i = 0; i <= m; i++) dp[i][0] = i
                    for (let j = 0; j <= n; j++) dp[0][j] = j
                    for (let i = 1; i <= m; i++) {
                      for (let j = 1; j <= n; j++) {
                        const cost = a[i - 1] === b[j - 1] ? 0 : 1
                        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost)
                      }
                    }
                    const dist = dp[m][n]
                    const maxLen = Math.max(1, m, n)
                    return 1 - dist / maxLen
                  })()
                  return sim >= thr
                }
                const condA = !rule.whenActual ||
                  (rule.whenActual === 'any') ||
                  (rule.whenActual === 'empty' && (actStr === 'empty')) ||
                  (rule.whenActual === 'null' && (av === null)) ||
                  (rule.whenActual === 'false' && (actStr === 'false' || actStr === '0')) ||
                  (rule.whenActual === 'true' && (actStr === 'true' || actStr === '1')) ||
                  (rule.whenActual === 'custom' && (() => {
                    const comparator = rule.comparator || 'equals'
                    const target = (rule.actualCustom ?? '').toString()
                    if (comparator === 'regex') {
                      try { return new RegExp(target).test(actNorm) } catch { return false }
                    }
                    if (comparator === 'levenshtein') {
                      const thr = rule.threshold ?? (stringCompare?.threshold ?? 0.8)
                      // simple levenshtein similarity
                      const sim = (() => {
                        const a = actNorm, b = target
                        const m = a.length, n = b.length
                        if (m === 0 && n === 0) return 1
                        const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0))
                        for (let i = 0; i <= m; i++) dp[i][0] = i
                        for (let j = 0; j <= n; j++) dp[0][j] = j
                        for (let i = 1; i <= m; i++) {
                          for (let j = 1; j <= n; j++) {
                            const cost = a[i - 1] === b[j - 1] ? 0 : 1
                            dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost)
                          }
                        }
                        const dist = dp[m][n]
                        const maxLen = Math.max(1, m, n)
                        return 1 - dist / maxLen
                      })()
                      return sim >= thr
                    }
                    // equals
                    return actNorm === target
                  })())
                const condE = !rule.andExpected ||
                  (rule.andExpected === 'any') ||
                  (rule.andExpected === 'empty' && (expStr === 'empty')) ||
                  (rule.andExpected === 'null' && (ev === null)) ||
                  (rule.andExpected === 'false' && (expStr === 'false' || expStr === '0')) ||
                  (rule.andExpected === 'true' && (expStr === 'true' || expStr === '1')) ||
                  (rule.andExpected === 'custom' && (() => {
                    const comparator = rule.comparator || 'equals'
                    const target = (rule.expectedCustom ?? '').toString()
                    if (comparator === 'regex') {
                      try { return new RegExp(target).test(expNorm) } catch { return false }
                    }
                    if (comparator === 'levenshtein') {
                      const thr = rule.threshold ?? (stringCompare?.threshold ?? 0.8)
                      const sim = (() => {
                        const a = expNorm, b = target
                        const m = a.length, n = b.length
                        if (m === 0 && n === 0) return 1
                        const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0))
                        for (let i = 0; i <= m; i++) dp[i][0] = i
                        for (let j = 0; j <= n; j++) dp[0][j] = j
                        for (let i = 1; i <= m; i++) {
                          for (let j = 1; j <= n; j++) {
                            const cost = a[i - 1] === b[j - 1] ? 0 : 1
                            dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost)
                          }
                        }
                        const dist = dp[m][n]
                        const maxLen = Math.max(1, m, n)
                        return 1 - dist / maxLen
                      })()
                      return sim >= thr
                    }
                    // equals
                    return expNorm === target
                  })())
                return condA && condE
              }

              // Evaluate rules against candidates
              for (const rule of fieldRules) {
                let re: RegExp | undefined
                try { re = new RegExp(rule.pattern) } catch { re = undefined }
                for (const c of candidateMap) {
                  if (re && re.test(c.key)) {
                    if (evalRule(rule, c.a, c.e)) {
                      forced = rule.treatAs === 'match'
                      if (typeof window !== 'undefined') {
                        // Removed verbose log
                      }
                      break
                    }
                  }
                }
                if (forced !== undefined) break
              }
            }

            // Use compareCell for consistent comparison logic across all value types
            let fieldMatch: boolean
            if (forced !== undefined) {
              fieldMatch = forced
            } else {
              const cellStatus = compareCell(actual, expected, fieldName, undefined, stringCompare, fieldRules)
              fieldMatch = cellStatus === 'match'
            }
            fieldValidations[fieldName] = fieldMatch
            fieldComparisons.push({
              documentKey: actualSplit.documentKey,
              splitId: actualSplit.splitId,
              fieldName,
              valueType: 'string', // Default
              status: fieldMatch ? 'match' : 'mismatch',
              actual,
              expected,
              splitStatus: 'correct',
              classStatus: 'correct'
            })
          }
        }
      }
      
      // Determine overall status
      let overallStatus: Confusion
      if (splitCorrect && classCorrect) {
        // Check if any field validations exist and if they pass
        const hasValidFields = Object.values(fieldValidations).some(v => v)
        const hasInvalidFields = Object.values(fieldValidations).some(v => !v)
        
        if (hasValidFields && !hasInvalidFields) {
          overallStatus = 'TP' // All fields correct
        } else if (hasValidFields && hasInvalidFields) {
          overallStatus = 'FP' // Mixed results, consider as FP
        } else {
          overallStatus = 'FP' // No valid fields
        }
      } else {
        overallStatus = 'FP' // Split or class incorrect
      }
      
      comparisons.push({
        documentKey: actualSplit.documentKey,
        actualSplit,
        expectedSplit: bestMatch,
        splitValidation: splitCorrect,
        classValidation: classCorrect,
        fieldValidations,
        splitStatus: splitCorrect ? 'correct' : 'incorrect',
        classStatus: classCorrect ? 'correct' : 'incorrect',
        overallStatus,
        fieldComparisons
      })
    }
  }
  
  // Process missing expected splits (FN)
  for (const expectedSplit of expectedSplits) {
    if (!processedExpected.has(expectedSplit.splitId)) {
      comparisons.push({
        documentKey: expectedSplit.documentKey,
        expectedSplit,
        splitValidation: false,
        classValidation: false,
        fieldValidations: {},
        splitStatus: 'missing',
        classStatus: 'missing',
        overallStatus: 'FN',
        fieldComparisons: []
      })
    }
  }
  
  return comparisons
}

/**
 * Calculate accuracy metrics from split comparisons
 */
export function calculateAccuracyMetrics(comparisons: SplitComparison[]) {
  let correctClasses = 0
  let totalClasses = 0
  
  for (const comp of comparisons) {
    if (comp.splitValidation) {
      totalClasses++
      
      if (comp.classValidation) {
        correctClasses++
      }
    }
  }
  
  return {
    classAccuracy: totalClasses > 0 ? correctClasses / totalClasses : 0,
    totalClasses
  }
}

/**
 * Calculate per-class classification accuracy metrics
 * Returns accuracy metrics broken down by document class
 * 
 * Classification accuracy measures: Of all documents that SHOULD be classified as class X,
 * how many were actually correctly classified as class X?
 * 
 * - total: Count of expected splits for each class (ground truth)
 * - correct: Count of correctly classified documents (matched with correct class)
 * - accuracy: correct / total
 * 
 * Groups by raw className (not normalized) to show all distinct classes
 */
export function calculatePerClassAccuracy(
  comparisons: SplitComparison[],
  actualSplits?: DocumentSplit[],
  expectedSplits?: DocumentSplit[]
): Array<{
  className: string
  total: number
  correct: number
  accuracy: number
}> {
  const classMetrics = new Map<string, {
    className: string
    total: number
    correct: number
  }>()

  // Helper to create a normalized key from className (for grouping, but keep original for display)
  const getClassKey = (className: string): string => {
    return className.trim().toLowerCase()
  }
  
  // Helper to get or create a class metric entry
  const getOrCreateMetric = (className: string) => {
    const key = getClassKey(className)
    if (!classMetrics.has(key)) {
      classMetrics.set(key, {
        className: className.trim(),
        total: 0,
        correct: 0
      })
    }
    return classMetrics.get(key)!
  }

  // Step 1: Count TOTAL from expected splits (ground truth)
  // This is the denominator: how many documents SHOULD be in each class
  if (expectedSplits && expectedSplits.length > 0) {
    for (const split of expectedSplits) {
      const metrics = getOrCreateMetric(split.className)
      metrics.total++
      
      // Prefer proper capitalization for display name
      const key = getClassKey(split.className)
      const existing = classMetrics.get(key)!
      if (split.className.trim() !== existing.className && 
          /[A-Z]/.test(split.className.trim()) && 
          !/[A-Z]/.test(existing.className)) {
        existing.className = split.className.trim()
      }
    }
  }
  
  // Also collect classes from actual splits (for cases where actual has classes not in expected)
  if (actualSplits && actualSplits.length > 0) {
    for (const split of actualSplits) {
      const key = getClassKey(split.className)
      if (!classMetrics.has(key)) {
        // Only add if not already present from expected
        classMetrics.set(key, {
          className: split.className.trim(),
          total: 0, // 0 expected documents for this class
          correct: 0
        })
      } else {
        // Prefer proper capitalization for display name
        const existing = classMetrics.get(key)!
        if (split.className.trim() !== existing.className && 
            /[A-Z]/.test(split.className.trim()) && 
            !/[A-Z]/.test(existing.className)) {
          existing.className = split.className.trim()
        }
      }
    }
  }

  // Step 2: Count CORRECT from comparisons where:
  // - Document was matched (splitValidation = true)
  // - Class was correctly predicted (classValidation = true)
  // 
  // We count based on the EXPECTED class (what class the document should be)
  for (const comp of comparisons) {
    // Only count comparisons that have an expected split (ground truth)
    if (!comp.expectedSplit) continue
    
    const expectedClassName = comp.expectedSplit.className
    const key = getClassKey(expectedClassName)
    
    // Get metrics for the expected class
    const metrics = classMetrics.get(key)
    if (!metrics) continue
    
    // A document is correctly classified if:
    // 1. The split was successfully matched (splitValidation = true)
    // 2. The class was correctly predicted (classValidation = true)
    if (comp.splitValidation && comp.classValidation) {
      metrics.correct++
    }
  }

  // Return all classes, even if they have 0 splits
  const result = Array.from(classMetrics.values())
    .map(m => ({
      ...m,
      accuracy: m.total > 0 ? m.correct / m.total : 0
    }))
    .sort((a, b) => a.className.localeCompare(b.className))
  
  return result
}

// Helpers
// Note: asTableValue is kept for backward compatibility but now uses normalizeTableFormat internally
// All table detection should use normalizeTableFormat directly for consistency
