import { useEffect, useMemo, useState } from 'react'
import type { FieldComparison, GoldenField, Confusion, DocumentSplit, SplitComparison, AccuracyMetrics, TableCompareMode, RowMatchConfig, ListCompareMode } from '@/lib/types'
import { convertApiToDocumentSplits, compareSplits, calculateAccuracyMetrics } from '@/lib/splits'
import { compareCell } from '@/lib/tableCompare'
import { normalizeTableFormat } from '@/lib/tableFormatConverter'

// In-memory state for document data (NOT persisted for security)
type SessionData = {
  runFiles?: any[]
  goldenRunFiles?: any[] // Golden data from run IDs
  goldens?: GoldenField[]
  docPreviews?: Record<string, string> // filename -> dataURL (in-memory only)
  selectedDoc?: string
  
  // Run fetch status
  runFetchStatus?: 'idle' | 'loading' | 'success' | 'error'
  runFetchError?: string
  runFetchProgress?: { current: number; total: number; currentRunId?: string }
  
  // Golden fetch status
  goldenFetchStatus?: 'idle' | 'loading' | 'success' | 'error'
  goldenFetchError?: string
  goldenFetchProgress?: { current: number; total: number; currentRunId?: string }
  
  docPaths?: Record<string, string> // filename -> relative path (in-memory only)
  
  // Case management data
  runCaseManagement?: Record<string, any | null> // runId -> case management result
  goldenCaseManagement?: any // Case management from Excel golden files
}

export function useResults(
  tableCompareMode: TableCompareMode = 'cell', 
  tableCompareConfig?: RowMatchConfig, 
  stringCompare?: import('@/lib/types').StringCompareConfig, 
  fieldRules?: import('@/lib/types').FieldRule[],
  tableMetricsGranularity: 'field' | 'auto' = 'auto',
  listCompareMode: ListCompareMode = 'element'
) {
  // All document data is in-memory only (not persisted) for security reasons
  const [data, setData] = useState<SessionData>({ runFetchStatus: 'idle', goldenFetchStatus: 'idle' })
  const [recomputeTick, setRecomputeTick] = useState(0)
  const [workerJobId, setWorkerJobId] = useState(0)
  const [workerComparisons, setWorkerComparisons] = useState<SplitComparison[] | null>(null)
  const [workerMetrics, setWorkerMetrics] = useState<AccuracyMetrics | null>(null)
  const [useWorker, setUseWorker] = useState<boolean>(() => true)

  // Stabilize table comparison config to avoid identity changes across renders
  const stableTableCompareConfig = useMemo<RowMatchConfig>(() => {
    return tableCompareConfig ?? { strategy: 'auto', similarityThreshold: 0.8 }
  }, [tableCompareConfig?.strategy, tableCompareConfig?.similarityThreshold])
  // Convert API data to document splits
  const actualSplits: DocumentSplit[] = useMemo(() => {
    const splits = convertApiToDocumentSplits(data.runFiles ?? [])
    
    // Debug: Log first few actual splits to verify recordId
    if (splits.length > 0) {
      console.log('🔍 First 3 actual splits (for debugging):', splits.slice(0, 3).map(s => ({
        documentKey: s.documentKey,
        recordId: s.recordId,
        className: s.className
      })))
    }
    
    return splits
  }, [data.runFiles])

  const expectedSplits: DocumentSplit[] = useMemo(() => {
    // If we have golden run files, convert them to splits
    if (data.goldenRunFiles && data.goldenRunFiles.length > 0) {
      return convertApiToDocumentSplits(data.goldenRunFiles)
    }
    // Otherwise, create splits from golden fields (Excel-based)
    // Use raw documentKey without any cleaning - exact matching only
    // 
    // For Excel files with file_and_record_id format:
    // - documentKey is the file_name portion
    // - splitId includes the record_id (from golden.splitId)
    // - recordId is stored separately for matching
    const splitMap = new Map<string, DocumentSplit>()
    
    // Debug: Log first few goldens to verify recordId and className
    if (data.goldens && data.goldens.length > 0) {
      console.log('📊 First 3 golden fields (for debugging):', data.goldens.slice(0, 3).map(g => ({
        documentKey: g.documentKey,
        splitId: g.splitId,
        className: g.className,
        fieldName: g.fieldName
      })))
    }
    
    for (const golden of data.goldens ?? []) {
      // Use the raw documentKey as-is without any cleaning or modification
      const documentKey = golden.documentKey
      
      // Get class name from golden (Excel sheet name) or default to 'Other'
      const className = golden.className || 'Other'
      
      // splitId from golden.splitId (which is the record_id for Excel files)
      // Include class name in splitId for proper grouping
      const recordId = golden.splitId
      const splitId = recordId 
        ? `${documentKey}_${recordId}_${className}`.replace(/[^a-zA-Z0-9_-]/g, '_')
        : `${documentKey}_${className}`.replace(/[^a-zA-Z0-9_-]/g, '_')
      
      if (!splitMap.has(splitId)) {
        splitMap.set(splitId, {
          splitId,
          documentKey,
          className: className, // Use class name from Excel sheet
          pageNumbers: [1], // Default page
          pageRange: '1',
          fields: {},
          validations: {},
          recordId: recordId // Store recordId for matching
        })
      }
      const split = splitMap.get(splitId)!
      split.fields[golden.fieldName] = golden.expected
    }
    
    const result = Array.from(splitMap.values())
    
    // Debug: Log expected splits with recordIds
    if (result.length > 0) {
      console.log('📋 First 3 expected splits (for debugging):', result.slice(0, 3).map(s => ({
        documentKey: s.documentKey,
        recordId: s.recordId,
        className: s.className
      })))
    }
    
    return result
  }, [data.goldens, data.goldenRunFiles])

  // Calculate intersection of document keys between actual and expected splits
  // EXACT MATCHING ONLY - no cleaning or normalization of document keys
  const intersectionInfo = useMemo(() => {
    const actualDocKeys = new Set(actualSplits.map(split => split.documentKey))
    const expectedDocKeys = new Set(expectedSplits.map(split => split.documentKey))
    
    // Debug: Check if golden data is missing
    if (expectedDocKeys.size === 0) {
      console.warn('⚠️ NO GOLDEN DATA FOUND - Please configure golden run IDs or upload Excel/JSON golden file')
    }
    
    const intersectionKeys = new Set<string>() // keys that exist in both actual and expected
    
    // EXACT KEY MATCHING: Document keys must match exactly (no cleaning/normalization)
    for (const actualKey of actualDocKeys) {
      if (expectedDocKeys.has(actualKey)) {
        intersectionKeys.add(actualKey)
      }
    }
    
    // Calculate skip counts - files that don't have a matching counterpart
    const skippedFromActualKeys = Array.from(actualDocKeys).filter(k => !intersectionKeys.has(k))
    const skippedFromActual = skippedFromActualKeys.length
    const skippedFromGoldenKeys = Array.from(expectedDocKeys).filter(k => !intersectionKeys.has(k))
    const skippedFromGolden = skippedFromGoldenKeys.length
    
    return {
      intersectionKeys,
      skippedFromActual,
      skippedFromGolden,
      totalActual: actualDocKeys.size,
      totalGolden: expectedDocKeys.size,
      skippedFromActualFiles: skippedFromActualKeys,
      skippedFromGoldenFiles: skippedFromGoldenKeys
    }
  }, [actualSplits, expectedSplits])

  // Filter splits to only include intersection documents
  const filteredActualSplits = useMemo(() => {
    return actualSplits.filter(split => intersectionInfo.intersectionKeys.has(split.documentKey))
  }, [actualSplits, intersectionInfo.intersectionKeys])

  const filteredExpectedSplits = useMemo(() => {
    // EXACT KEY MATCHING ONLY - no cleaning or normalization
    return expectedSplits.filter(split => intersectionInfo.intersectionKeys.has(split.documentKey))
  }, [expectedSplits, intersectionInfo.intersectionKeys])

  // Compare splits - prefer Web Worker to avoid main thread blocking
  const splitComparisons: SplitComparison[] = useMemo(() => {
    if (useWorker && workerComparisons) return workerComparisons
    if (filteredActualSplits.length === 0 && filteredExpectedSplits.length === 0) return []
    return compareSplits(
      filteredActualSplits,
      filteredExpectedSplits,
      tableCompareMode,
      stableTableCompareConfig,
      stringCompare,
      fieldRules,
      tableMetricsGranularity,
      listCompareMode
    )
  }, [
    useWorker,
    workerComparisons,
    filteredActualSplits,
    filteredExpectedSplits,
    tableCompareMode,
    stableTableCompareConfig,
    stringCompare,
    fieldRules,
    tableMetricsGranularity,
    listCompareMode,
    recomputeTick
  ])

  // Calculate metrics
  const metrics: AccuracyMetrics = useMemo(() => {
    if (useWorker && workerMetrics) return workerMetrics
    return calculateAccuracyMetrics(splitComparisons)
  }, [useWorker, workerMetrics, splitComparisons, recomputeTick, tableMetricsGranularity])

  // Kick off/refresh worker job when inputs change
  useEffect(() => {
    if (!useWorker) return
    // Only run when we actually have content to compare
    if (filteredActualSplits.length === 0 && filteredExpectedSplits.length === 0) {
      // Avoid repeatedly setting state with new [] / object instances
      const alreadyZeroed = Array.isArray(workerComparisons) && workerComparisons.length === 0 &&
        !!workerMetrics && workerMetrics.totalClasses === 0
      if (!alreadyZeroed) {
        setWorkerComparisons([])
        setWorkerMetrics({ classAccuracy: 0, totalClasses: 0 })
      }
      return
    }
    let cancelled = false
    let worker: Worker | null = null
    try {
      // Use module worker with Vite
      worker = new Worker(new URL('../workers/compareWorker.ts', import.meta.url), { type: 'module' })
      const id = workerJobId + 1
      setWorkerJobId(id)
      worker.onmessage = (ev: MessageEvent<any>) => {
        if (cancelled) return
        const msg = ev.data
        if (!msg || msg.id !== id || msg.error) return
        setWorkerComparisons(msg.splitComparisons || [])
        setWorkerMetrics(msg.metrics)
      }
      worker.postMessage({
        id,
        actualSplits: filteredActualSplits,
        expectedSplits: filteredExpectedSplits,
        tableCompareMode,
        tableCompareConfig: stableTableCompareConfig,
        stringCompare,
        fieldRules,
        tableMetricsGranularity,
        listCompareMode
      })
    } catch (e) {
      // Fallback to main-thread compare if worker fails
      setUseWorker(false)
    }
    return () => {
      cancelled = true
      try { worker?.terminate() } catch {}
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    filteredActualSplits,
    filteredExpectedSplits,
    tableCompareMode,
    stableTableCompareConfig,
    stringCompare,
    fieldRules,
    tableMetricsGranularity,
    listCompareMode,
    recomputeTick,
    useWorker
  ])

  // Flatten split comparisons to field comparisons for backward compatibility
  const rows: FieldComparison[] = useMemo(() => {
    
    const out: FieldComparison[] = []
    
    // Helper to detect value type
    const detectValueType = (value: unknown): import('@/lib/types').ValueType => {
      if (value === null || value === undefined) return 'string'
      if (typeof value === 'number') return 'number'
      
      // Try to parse JSON strings to detect table-like structures
      if (typeof value === 'string') {
        const s = value.trim()
        if (s.startsWith('[') && s.endsWith(']')) {
          try {
            const parsed = JSON.parse(s)
            if (Array.isArray(parsed) && parsed.length > 0 && 
                parsed.every(item => item && typeof item === 'object' && !Array.isArray(item))) {
              return 'table' // JSON string representing a table
            }
          } catch {}
        }
      }
      
      if (Array.isArray(value)) {
        // Check if it's a table (array of objects)
        if (value.length > 0 && value.every(item => item && typeof item === 'object' && !Array.isArray(item))) {
          return 'table'
        }
        return 'list'
      }
      if (typeof value === 'object') return 'json'
      return 'string'
    }
    
    // FALLBACK: If split comparisons are empty but we have filtered actual splits, create rows directly
    if (splitComparisons.length === 0 && filteredActualSplits.length > 0) {
      for (const split of filteredActualSplits) {
        for (const [fieldName, fieldValue] of Object.entries(split.fields)) {
          out.push({
            documentKey: split.documentKey,
            splitId: split.splitId,
            fieldName,
            valueType: detectValueType(fieldValue),
            status: 'extra', // No golden data to compare with
            actual: fieldValue,
            splitStatus: 'correct',
            classStatus: 'correct'
          })
        }
      }
    } else {
      // Normal processing through split comparisons
      for (const splitComp of splitComparisons) {
        
        // Add actual field comparisons from the split comparison
        if (splitComp.fieldComparisons.length > 0) {
          out.push(...splitComp.fieldComparisons)
        } else {
          // If no field comparisons exist, create field rows from the actual split data
          if (splitComp.actualSplit) {
            const split = splitComp.actualSplit
            
            for (const [fieldName, fieldValue] of Object.entries(split.fields)) {
              const expectedValue = splitComp.expectedSplit?.fields[fieldName]
              
              // Normalize table formats (handles both array-of-objects and array-of-arrays)
              // If it's a table, convert to normalized format; otherwise return as-is
              const normalizeIfTable = (v: unknown) => {
                const normalized = normalizeTableFormat(v)
                return normalized !== undefined ? normalized : v
              }
              
              const actualForCompare = normalizeIfTable(fieldValue)
              const expectedForCompare = normalizeIfTable(expectedValue)
              
              const cell = expectedValue !== undefined 
                ? compareCell(actualForCompare, expectedForCompare, fieldName, undefined, stringCompare, fieldRules)
                : undefined
              out.push({
                documentKey: split.documentKey,
                splitId: split.splitId,
                fieldName,
                valueType: detectValueType(fieldValue),
                status: expectedValue !== undefined 
                  ? (cell === 'match' ? 'match' : cell === 'missing' ? 'missing' : 'mismatch')
                  : 'extra',
                actual: actualForCompare, // Use parsed value
                expected: expectedForCompare, // Use parsed value
                splitStatus: splitComp.splitStatus,
                classStatus: splitComp.classStatus
              })
            }
          }
          
          // Add missing fields from expected split
          if (splitComp.expectedSplit && !splitComp.actualSplit) {
            const split = splitComp.expectedSplit
            
            for (const [fieldName, fieldValue] of Object.entries(split.fields)) {
              out.push({
                documentKey: split.documentKey,
                splitId: split.splitId,
                fieldName,
                valueType: detectValueType(fieldValue),
                status: 'missing',
                expected: fieldValue,
                splitStatus: splitComp.splitStatus,
                classStatus: splitComp.classStatus
              })
            }
          }
        }
      }
    }
    
    return out
  }, [splitComparisons, actualSplits, expectedSplits, stringCompare, fieldRules, recomputeTick])

  const documentKeys = useMemo(() => Array.from(new Set(rows.map((r) => r.documentKey))).sort(), [rows])
  const fieldNames = useMemo(() => Array.from(new Set(rows.map((r) => r.fieldName))).sort(), [rows])
  const availableClasses = useMemo(() => {
    const classes = new Set<string>()
    // Get class names from the filtered data (intersection only)
    for (const split of filteredActualSplits) {
      classes.add(split.className)
    }
    for (const split of filteredExpectedSplits) {
      classes.add(split.className)
    }
    return Array.from(classes).sort()
  }, [filteredActualSplits, filteredExpectedSplits])

  function classify(r: FieldComparison): Confusion {
    // Get validation status from the actual split
    const actualSplit = filteredActualSplits.find(s => s.splitId === r.splitId)
    const tableValidation = actualSplit?.validations?.[r.fieldName]

    // If this is a table field and we have diff data, classify using majority of rows/cells
    if (r.valueType === 'table' && r.diff && typeof r.diff === 'object') {
      const d: any = r.diff
      let outputCorrectMajority: boolean | undefined
      if (d.mode === 'row' && typeof d.totalRows === 'number') {
        const matched = d.matchedRows || 0
        const total = d.totalRows || 0
        outputCorrectMajority = matched > (total - matched)
      } else if (d.mode === 'cell' && typeof d.totalCells === 'number') {
        const matched = d.matchingCells || 0
        const total = d.totalCells || 0
        outputCorrectMajority = matched > (total - matched)
      } else if (d.mode === 'whole') {
        outputCorrectMajority = !!d.isMatch
      }

      if (outputCorrectMajority !== undefined) {
        // Treat undefined validation for tables as passed (true)
        const validationPassed = tableValidation !== false
        if (validationPassed === true) return outputCorrectMajority ? 'TP' : 'FP'
        if (validationPassed === false) return outputCorrectMajority ? 'FN' : 'TN'
      }
    }

    const validationPassed = tableValidation
    const outputCorrect = r.status === 'match'
    
    // Apply proper TP/FP/TN/FN logic based on validations:
    // TP: Validation passes AND output is correct
    // FP: Validation passes BUT output is incorrect
    // TN: Validation fails AND output is incorrect  
    // FN: Validation fails BUT output is correct
    let result: Confusion
    
    if (validationPassed === true) {
      result = outputCorrect ? 'TP' : 'FP'
    } else if (validationPassed === false) {
      result = outputCorrect ? 'FN' : 'TN'
    } else {
      // No validation data available - fall back to old logic
      const expectedExists = r.expected !== undefined && r.expected !== null
      result = r.status === 'match' ? (expectedExists ? 'TP' : 'TN') : (r.status === 'missing' ? 'FN' : 'FP')
    }
    
    // Removed verbose FP debug logging
    
    return result
  }


  function setGoldens(gs: GoldenField[]) {
    setData((d) => ({ ...d, goldens: gs }))
  }

  async function importDocFiles(files: FileList | null) {
    if (!files) return
    const previews: Record<string, string> = {}
    const paths: Record<string, string> = {}
    for (const f of Array.from(files)) {
      const dataUrl = await fileToDataURL(f)
      const filename = f.webkitRelativePath?.split('/').pop() || f.name
      const rel = f.webkitRelativePath || f.name
      previews[filename] = dataUrl
      paths[filename] = rel
    }
    const firstDoc = Object.keys({ ...(data.docPreviews ?? {}), ...previews })[0]
    setData((d) => ({ ...d, docPreviews: { ...(d.docPreviews ?? {}), ...previews }, docPaths: { ...(d.docPaths ?? {}), ...paths }, selectedDoc: d.selectedDoc || firstDoc }))
  }

  function setSelectedDoc(name: string | undefined) {
    setData((d) => ({ ...d, selectedDoc: name }))
  }

  // Run fetch status functions
  function setRunFetching(progress?: { current: number; total: number; currentRunId?: string }) {
    setData((d) => ({ ...d, runFetchStatus: 'loading', runFetchError: undefined, runFetchProgress: progress }))
  }

  function setRunFetchError(error: string) {
    setData((d) => ({ ...d, runFetchStatus: 'error', runFetchError: error, runFetchProgress: undefined }))
  }

  function setRunFetchSuccess() {
    setData((d) => ({ ...d, runFetchStatus: 'success', runFetchError: undefined, runFetchProgress: undefined }))
  }

  // Golden fetch status functions
  function setGoldenFetching(progress?: { current: number; total: number; currentRunId?: string }) {
    setData((d) => ({ ...d, goldenFetchStatus: 'loading', goldenFetchError: undefined, goldenFetchProgress: progress }))
  }

  function setGoldenFetchError(error: string) {
    setData((d) => ({ ...d, goldenFetchStatus: 'error', goldenFetchError: error, goldenFetchProgress: undefined }))
  }

  function setGoldenFetchSuccess() {
    setData((d) => ({ ...d, goldenFetchStatus: 'success', goldenFetchError: undefined, goldenFetchProgress: undefined }))
  }

  async function importDirectory(dirHandle: any) {
    const previews: Record<string, string> = {}
    const paths: Record<string, string> = {}
    
    try {
      // Read all files from directory (no persistence - in-memory only)
      for await (const [name, entry] of dirHandle.entries()) {
        if (entry.kind === 'file') {
          try {
            const file = await entry.getFile()
            if (file.type.startsWith('image/') || file.type === 'application/pdf') {
              const dataUrl = await fileToDataURL(file)
              previews[name] = dataUrl
              paths[name] = name
            }
          } catch (e) {
            // Failed to import file (silent for performance)
          }
        }
      }
    } catch (e) {
      console.error('Failed to import directory:', e)
    }
    
    if (Object.keys(previews).length > 0) {
      const first = Object.keys(previews)[0]
      setData((d) => ({ 
        ...d, 
        docPreviews: { ...(d.docPreviews ?? {}), ...previews }, 
        docPaths: { ...(d.docPaths ?? {}), ...paths }, 
        selectedDoc: d.selectedDoc || first 
      }))
    }
  }

  // Check if we need to fetch run results (no caching - always fetch if config is valid)
  const shouldFetchRun = useMemo(() => (config: any) => {
    if (!config.runIds || !config.baseUrl || !config.token || config.runIds.length === 0) return false
    if (data.runFetchStatus === 'loading') return false
    // Always fetch if we don't have data yet (no persistence across page loads)
    if (!data.runFiles || data.runFiles.length === 0) return true
    return false
  }, [data.runFetchStatus, data.runFiles])

  // Check if we need to fetch golden results (no caching - always fetch if config is valid)
  const shouldFetchGolden = useMemo(() => (config: any) => {
    if (!config.goldenRunIds || !config.baseUrl || !config.token || config.goldenRunIds.length === 0) return false
    if (data.goldenFetchStatus === 'loading') return false
    // Always fetch if we don't have data yet (no persistence across page loads)
    if (!data.goldenRunFiles || data.goldenRunFiles.length === 0) return true
    return false
  }, [data.goldenFetchStatus, data.goldenRunFiles])

  function setRunFiles(files: any[], _options?: any) {
    setData((d) => ({ 
      ...d, 
      runFiles: files, 
      runFetchStatus: 'success'
    }))
  }

  function setGoldenRunFiles(files: any[], _options?: any) {
    setData((d) => ({ 
      ...d, 
      goldenRunFiles: files,
      goldenFetchStatus: 'success'
    }))
  }

  function setRunCaseManagement(runId: string, caseInfo: any | null) {
    setData((d) => ({
      ...d,
      runCaseManagement: {
        ...(d.runCaseManagement || {}),
        [runId]: caseInfo
      }
    }))
  }

  function setGoldenCaseManagement(caseInfo: any | undefined) {
    setData((d) => ({
      ...d,
      goldenCaseManagement: caseInfo
    }))
  }

  function clearRunData() {
    setData((d) => ({
      ...d,
      runFiles: undefined,
      runFetchStatus: 'idle',
      runFetchError: undefined,
      runFetchProgress: undefined,
      runCaseManagement: undefined
    }))
  }

  function clearGoldenData() {
    setData((d) => ({
      ...d,
      goldenRunFiles: undefined,
      goldenFetchStatus: 'idle',
      goldenFetchError: undefined,
      goldenFetchProgress: undefined
    }))
  }

  return { 
    data, 
    rows, 
    documentKeys, 
    fieldNames,
    availableClasses,
    classify, 
    actualSplits: filteredActualSplits, // Return filtered splits
    expectedSplits: filteredExpectedSplits, // Return filtered splits
    allActualSplits: actualSplits, // Return all unfiltered splits for class coverage
    allExpectedSplits: expectedSplits, // Return all unfiltered splits for class coverage
    splitComparisons,
    metrics,
    intersectionInfo, // Export intersection information
    recompute: () => setRecomputeTick((x) => x + 1),
    setRunFiles, 
    setGoldens, 
    setGoldenRunFiles,
    setRunCaseManagement,
    setGoldenCaseManagement,
    importDocFiles, 
    importDirectory, 
    setSelectedDoc, 
    setRunFetching,
    setRunFetchError,
    setRunFetchSuccess,
    setGoldenFetching,
    setGoldenFetchError,
    setGoldenFetchSuccess,
    shouldFetchRun,
    shouldFetchGolden,
    clearRunData,
    clearGoldenData
  }
}

// Legacy functions kept for potential future use
// function key(a: string, b: string) {
//   return `${a}::${b}`
// }

// function shallowStatus(a: unknown, b: unknown): FieldComparison['status'] {
//   if (a === undefined || a === null) return b === undefined || b === null ? 'match' : 'missing'
//   if (typeof a === 'number' || typeof b === 'number') {
//     const na = Number(a)
//     const nb = Number(b)
//     return Math.abs(na - nb) < 1e-6 ? 'match' : 'mismatch'
//   }
//   return String(a) === String(b) ? 'match' : 'mismatch'
// }

// Legacy function removed - now handled in splits.ts

function fileToDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}


