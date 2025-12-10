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
  
  // Track which config was used to fetch current data (for change detection)
  lastRunConfig?: { runIds: string[]; baseUrl?: string; token?: string }
  lastGoldenConfig?: { goldenRunIds: string[]; baseUrl?: string; token?: string }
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
    return convertApiToDocumentSplits(data.runFiles ?? [])
  }, [data.runFiles])

  const expectedSplits: DocumentSplit[] = useMemo(() => {
    // If we have golden run files, convert them to splits
    if (data.goldenRunFiles && data.goldenRunFiles.length > 0) {
      return convertApiToDocumentSplits(data.goldenRunFiles)
    }
    // Otherwise, create splits from golden fields (Excel-based)
    // Add _1 suffix to match how run results are processed through convertApiToDocumentSplits
    const splitMap = new Map<string, DocumentSplit>()
    
    for (const golden of data.goldens ?? []) {
      // Add page suffix for consistency with actualSplits (which go through convertApiToDocumentSplits)
      const pageRange = '1'
      const documentKeyWithPage = `${golden.documentKey}_${pageRange}`
      const splitId = golden.splitId || `${documentKeyWithPage}_default`
      if (!splitMap.has(splitId)) {
        splitMap.set(splitId, {
          splitId,
          documentKey: documentKeyWithPage,
          className: 'Other', // Default for Excel-based goldens
          normalizedClass: 'Other',
          pageNumbers: [1], // Default page
          pageRange,
          fields: {},
          validations: {}
        })
      }
      const split = splitMap.get(splitId)!
      split.fields[golden.fieldName] = golden.expected
    }
    
    return Array.from(splitMap.values())
  }, [data.goldens, data.goldenRunFiles])

  // Calculate intersection of document keys between actual and expected splits
  const intersectionInfo = useMemo(() => {
    const actualDocKeys = new Set(actualSplits.map(split => split.documentKey))
    const expectedDocKeys = new Set(expectedSplits.map(split => split.documentKey))
    
    // Debug: Check if golden data is missing
    if (expectedDocKeys.size === 0) {
      console.warn('⚠️ NO GOLDEN DATA FOUND - Please configure golden run IDs or upload Excel/JSON golden file')
    }
    
    // Detect if expected splits are from file-based golden data (JSON/Excel) vs run-based
    // File-based goldens have default page "1" and were created from uploaded files
    const isFileBasedGolden = expectedSplits.length > 0 && expectedSplits.every(split => 
      split.pageRange === '1' && split.pageNumbers.length === 1 && split.pageNumbers[0] === 1
    )
    
    // Helper: Extract base filename without page range suffix
    // Handles formats like "file.pdf_1-5" -> "file.pdf" or "file.pdf_3" -> "file.pdf"
    const stripPageRange = (key: string): string => {
      return key.replace(/_\d+(-\d+)?$/, '')
    }
    
    const intersectionKeys = new Set<string>() // actual keys that have a match
    const intersectionBases = new Set<string>() // base filenames that intersect
    
    if (isFileBasedGolden) {
      // FILE-BASED MATCHING: Match by base filename only (ignore page ranges)
      const actualBases = new Map<string, number>()
      for (const k of actualDocKeys) {
        const b = stripPageRange(k)
        actualBases.set(b, (actualBases.get(b) || 0) + 1)
      }
      const expectedBases = new Set(Array.from(expectedDocKeys).map(stripPageRange))
      
      for (const [base] of actualBases) {
        if (expectedBases.has(base)) intersectionBases.add(base)
      }
      
      for (const actualKey of actualDocKeys) {
        const actualBase = stripPageRange(actualKey)
        if (intersectionBases.has(actualBase)) {
          intersectionKeys.add(actualKey)
        }
      }
      
      // Compute skips using bases for file-based mode
      const skippedFromActual = Array.from(actualDocKeys).filter(k => !intersectionBases.has(stripPageRange(k))).length
      const skippedFromGolden = expectedBases.size - intersectionBases.size
      
      // Removed verbose log
      
      return {
        intersectionKeys,
        skippedFromActual,
        skippedFromGolden,
        totalActual: actualDocKeys.size,
        totalGolden: expectedDocKeys.size,
        isFileBasedGolden,
        intersectionBases
      }
    } else {
      // RUN-BASED MATCHING: Exact key match (strict)
      for (const actualKey of actualDocKeys) {
        if (expectedDocKeys.has(actualKey)) {
          intersectionKeys.add(actualKey)
          intersectionBases.add(stripPageRange(actualKey))
        }
      }
      
      // Removed verbose log
      
      // Calculate skip counts (exact keys)
      const skippedFromActual = actualDocKeys.size - intersectionKeys.size
      const skippedFromGolden = expectedDocKeys.size - intersectionKeys.size
      
      return {
        intersectionKeys,
        skippedFromActual,
        skippedFromGolden,
        totalActual: actualDocKeys.size,
        totalGolden: expectedDocKeys.size,
        isFileBasedGolden,
        intersectionBases
      }
    }
  }, [actualSplits, expectedSplits])

  // Filter splits to only include intersection documents
  const filteredActualSplits = useMemo(() => {
    return actualSplits.filter(split => intersectionInfo.intersectionKeys.has(split.documentKey))
  }, [actualSplits, intersectionInfo.intersectionKeys])

  const filteredExpectedSplits = useMemo(() => {
    if (intersectionInfo.isFileBasedGolden && intersectionInfo.intersectionBases) {
      // Include expected splits whose base filename is in the intersection bases
      const stripPageRange = (key: string): string => key.replace(/_\d+(-\d+)?$/, '')
      return expectedSplits.filter(split => intersectionInfo.intersectionBases!.has(stripPageRange(split.documentKey)))
    }
    // Strict mode: exact key match
    return expectedSplits.filter(split => intersectionInfo.intersectionKeys.has(split.documentKey))
  }, [expectedSplits, intersectionInfo.intersectionKeys, intersectionInfo.isFileBasedGolden, intersectionInfo.intersectionBases])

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
    return calculateAccuracyMetrics(splitComparisons, tableMetricsGranularity)
  }, [useWorker, workerMetrics, splitComparisons, recomputeTick, tableMetricsGranularity])

  // Kick off/refresh worker job when inputs change
  useEffect(() => {
    if (!useWorker) return
    // Only run when we actually have content to compare
    if (filteredActualSplits.length === 0 && filteredExpectedSplits.length === 0) {
      // Avoid repeatedly setting state with new [] / object instances
      const alreadyZeroed = Array.isArray(workerComparisons) && workerComparisons.length === 0 &&
        !!workerMetrics && workerMetrics.totalSplits === 0 && workerMetrics.totalFields === 0
      if (!alreadyZeroed) {
        setWorkerComparisons([])
        setWorkerMetrics({ splitAccuracy: 0, classAccuracy: 0, fieldAccuracy: 0, totalSplits: 0, totalClasses: 0, totalFields: 0 })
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
    // Get actual class names from the filtered data (intersection only)
    for (const split of filteredActualSplits) {
      classes.add(split.className) // Use raw className instead of normalizedClass
    }
    for (const split of filteredExpectedSplits) {
      classes.add(split.className) // Use raw className instead of normalizedClass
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

  // Check if we need to fetch run results - detect config changes
  const shouldFetchRun = useMemo(() => (config: any) => {
    if (!config.runIds || !config.baseUrl || !config.token || config.runIds.length === 0) return false
    if (data.runFetchStatus === 'loading') return false
    
    // Always fetch if we don't have data yet
    if (!data.runFiles || data.runFiles.length === 0) return true
    
    // Check if config has changed (runIds, baseUrl, or token)
    const currentConfig = {
      runIds: config.runIds.sort().join(','),
      baseUrl: config.baseUrl,
      token: config.token
    }
    const lastConfig = data.lastRunConfig ? {
      runIds: data.lastRunConfig.runIds.sort().join(','),
      baseUrl: data.lastRunConfig.baseUrl,
      token: data.lastRunConfig.token
    } : null
    
    // If config changed, we need to refetch
    if (!lastConfig || 
        currentConfig.runIds !== lastConfig.runIds ||
        currentConfig.baseUrl !== lastConfig.baseUrl ||
        currentConfig.token !== lastConfig.token) {
      return true
    }
    
    return false
  }, [data.runFetchStatus, data.runFiles, data.lastRunConfig])

  // Check if we need to fetch golden results - detect config changes
  const shouldFetchGolden = useMemo(() => (config: any) => {
    if (!config.goldenRunIds || !config.baseUrl || !config.token || config.goldenRunIds.length === 0) return false
    if (data.goldenFetchStatus === 'loading') return false
    
    // Always fetch if we don't have data yet
    if (!data.goldenRunFiles || data.goldenRunFiles.length === 0) return true
    
    // Check if config has changed (goldenRunIds, baseUrl, or token)
    const currentConfig = {
      goldenRunIds: config.goldenRunIds.sort().join(','),
      baseUrl: config.baseUrl,
      token: config.token
    }
    const lastConfig = data.lastGoldenConfig ? {
      goldenRunIds: data.lastGoldenConfig.goldenRunIds.sort().join(','),
      baseUrl: data.lastGoldenConfig.baseUrl,
      token: data.lastGoldenConfig.token
    } : null
    
    // If config changed, we need to refetch
    if (!lastConfig || 
        currentConfig.goldenRunIds !== lastConfig.goldenRunIds ||
        currentConfig.baseUrl !== lastConfig.baseUrl ||
        currentConfig.token !== lastConfig.token) {
      return true
    }
    
    return false
  }, [data.goldenFetchStatus, data.goldenRunFiles, data.lastGoldenConfig])

  function setRunFiles(files: any[], configUsed?: { runIds: string[]; baseUrl?: string; token?: string }) {
    setData((d) => ({ 
      ...d, 
      runFiles: files, 
      runFetchStatus: 'success',
      lastRunConfig: configUsed
    }))
  }

  function setGoldenRunFiles(files: any[], configUsed?: { goldenRunIds: string[]; baseUrl?: string; token?: string }) {
    setData((d) => ({ 
      ...d, 
      goldenRunFiles: files,
      goldenFetchStatus: 'success',
      lastGoldenConfig: configUsed
    }))
  }

  // Function to clear run data when config changes
  function clearRunData() {
    setData((d) => ({
      ...d,
      runFiles: undefined,
      runFetchStatus: 'idle',
      runFetchError: undefined,
      runFetchProgress: undefined,
      lastRunConfig: undefined
    }))
  }

  // Function to clear golden data when config changes
  function clearGoldenData() {
    setData((d) => ({
      ...d,
      goldenRunFiles: undefined,
      goldenFetchStatus: 'idle',
      goldenFetchError: undefined,
      goldenFetchProgress: undefined,
      lastGoldenConfig: undefined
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
    splitComparisons,
    metrics,
    intersectionInfo, // Export intersection information
    recompute: () => setRecomputeTick((x) => x + 1),
    setRunFiles, 
    setGoldens, 
    setGoldenRunFiles,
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


