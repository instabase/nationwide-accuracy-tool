import { useEffect, useRef, useState, useMemo, useCallback } from 'react'
import './App.css'
import { SettingsModal } from '@/components/app/SettingsModal'
import { FieldConfigModal, type FieldConfig } from '@/components/app/FieldConfigModal'
import { TableCompareSettingsModal } from '@/components/app/TableCompareSettingsModal'
import { DocumentPane } from '@/components/results/DocumentPane'
import { GlobalResizableTable } from '@/components/results/GlobalResizableTable'
import { Metrics } from '@/components/results/Metrics'
import { RecordsTable } from '@/components/results/RecordsTable'
import { useResultsContext } from '@/store/resultsContext'
import { parseGoldensFromMultipleFiles, parseRunResultsFromMultipleFiles, exportMetricsToExcel, exportSummaryToExcel } from '@/lib/excel'
import { fetchAllRunResults } from '@/lib/api'
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from '@/components/ui/resizable'
import { useConfig } from '@/store/config'
import { Download, Upload } from 'lucide-react'

export default function App() {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [fieldConfigOpen, setFieldConfigOpen] = useState(false)
  const [tableCompareSettingsOpen, setTableCompareSettingsOpen] = useState(false)
  // Removed highlight-only toggle (no longer used)
  const [searchDoc, setSearchDoc] = useState('')
  const [searchField, setSearchField] = useState('')
  // Store calculated metrics from UI for export
  const [calculatedMetrics, setCalculatedMetrics] = useState<{
    perField: Array<{ name: string; total: number; tp: number; fp: number; fn: number; tn: number; rawAccuracy: number; validatedAccuracy: number; automationRate: number; recallRate: number; recallTotal: number; recallCorrect: number }>
    totals: { tp: number; fp: number; fn: number; tn: number; total: number; rawAccuracy: number; validatedAccuracy: number; automationRate: number; recallRate: number; recallTotal: number; recallCorrect: number; documentBypassRate: number; docBypassCount: number; docTotal: number }
  } | null>(null)
  
  
  // Field configuration state with persistence
  const [fieldConfig, setFieldConfig] = useState<FieldConfig>(() => {
    try {
      const saved = localStorage.getItem('accuracy_tool_field_config')
      return saved ? JSON.parse(saved) : {
        ignoredFields: [],
        normalizationOptions: {
          ignoreWhitespace: false,
          ignoreCase: false,
          ignoreLeadingZeros: false,
          trimValues: true
        }
      }
    } catch {
      return {
        ignoredFields: [],
        normalizationOptions: {
          ignoreWhitespace: false,
          ignoreCase: false,
          ignoreLeadingZeros: false,
          trimValues: true
        }
      }
    }
  })

  // Persist field config to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('accuracy_tool_field_config', JSON.stringify(fieldConfig))
    } catch {
      // Ignore storage errors
    }
  }, [fieldConfig])

  const { config, setConfig } = useConfig()
  
  // Sync fieldConfig normalization options to config.stringCompare on mount
  useEffect(() => {
    setConfig(prev => ({
      ...prev,
      stringCompare: {
        mode: (fieldConfig as any).stringMode || prev.stringCompare?.mode || 'exact',
        threshold: (fieldConfig as any).stringMode === 'levenshtein' 
          ? ((fieldConfig as any).stringThreshold ?? (prev.stringCompare?.threshold ?? 0.9))
          : (prev.stringCompare?.threshold ?? 0.9),
        caseInsensitive: fieldConfig.normalizationOptions.ignoreCase,
        trim: fieldConfig.normalizationOptions.trimValues,
        normalizeWhitespace: fieldConfig.normalizationOptions.ignoreWhitespace,
        ignoreLeadingZeros: fieldConfig.normalizationOptions.ignoreLeadingZeros,
        containsDirection: (fieldConfig as any).containsDirection || prev.stringCompare?.containsDirection || 'either',
        ignoreChars: (fieldConfig as any).ignoreChars || prev.stringCompare?.ignoreChars,
      },
      fieldRules: fieldConfig.rules || prev.fieldRules || [],
    }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []) // Run once on mount
  // Note: We intentionally don't include fieldConfig/setConfig in deps to avoid loops
  // The user's explicit "Save Configuration" action handles updates after mount
  // Expose all config globally for dialogs and UI components to read
  if (typeof window !== 'undefined') {
    ;(window as any).accuracyToolConfig = {
      tableCompareMode: config.tableCompareMode || 'cell',
      tableCompareConfig: config.tableCompareConfig || { strategy: 'auto', similarityThreshold: 0.8 },
      stringCompare: config.stringCompare,
      fieldRules: config.fieldRules || [],
      ignoredTableColumns: fieldConfig.ignoredTableColumns || {}
    }
  }
  const { 
    rows, 
    documentKeys,
    availableClasses,
    actualSplits,
    metrics,
    classify, 
    data, 
    intersectionInfo,
    recompute,
    importDocFiles, 
    importDirectory, 
    setGoldens, 
    setSelectedDoc, 
    setRunFiles,
    setGoldenRunFiles,
    setRunFetching,
    setRunFetchError,
    setRunFetchSuccess,
    setGoldenFetching,
    setGoldenFetchError,
    setGoldenFetchSuccess,
    shouldFetchRun,
    shouldFetchGolden 
  } = useResultsContext()
  const [cfFilter, setCfFilter] = useState<'ALL' | 'TP' | 'TN' | 'FP' | 'FN'>('ALL')
  const [selectedClass, setSelectedClass] = useState<string>('ALL')
  const [showFilePicker, setShowFilePicker] = useState(false)
  const [showRecords, setShowRecords] = useState(false)
  const [metricsScope, setMetricsScope] = useState<'overall' | 'document'>('overall')
  
  // Handler for table comparison settings
  const handleTableCompareSettingsSave = (mode: any, compareConfig: any, granularity: 'field' | 'auto') => {
    setConfig({
      ...config,
      tableCompareMode: mode,
      tableCompareConfig: compareConfig,
      tableMetricsGranularity: granularity
    })
  }
  
  // Use persistent selectedDoc from store
  const selectedDoc = data.selectedDoc || 'ALL'

  const docsInputRef = useRef<HTMLInputElement | null>(null)
  const docsFileInputRef = useRef<HTMLInputElement | null>(null)
  const goldensInputRef = useRef<HTMLInputElement | null>(null)
  const runResultsInputRef = useRef<HTMLInputElement | null>(null)

  // Auto-fetch on load if config is present (with caching)
  useEffect(() => {
    async function autoFetch() {
      const { baseUrl, token, runIds, ibContext, includeConfidence, includeValidation, includeSourceInfo } = config
      
      // Check if we should fetch (this includes cache validation)
      const configToCheck = { baseUrl, token, runIds, ibContext, includeConfidence, includeValidation, includeSourceInfo }
      const shouldFetch = shouldFetchRun(configToCheck)
      
      // Auto-fetch check (logs removed for performance)
      
      if (baseUrl && token && runIds && runIds.length > 0 && shouldFetch) {
        setRunFetching({ current: 0, total: runIds.length })
        try {
          const allFiles: any[] = []
          for (let i = 0; i < runIds.length; i++) {
            const runId = runIds[i]
            setRunFetching({ current: i + 1, total: runIds.length, currentRunId: runId })
            
            const res = await fetchAllRunResults({ baseUrl, token, runId, ibContext, includeConfidence, includeValidation, includeSourceInfo })
            allFiles.push(...(res.files || []))
            
            // Add small delay to avoid rate limits
            if (i < runIds.length - 1) {
              await new Promise(resolve => setTimeout(resolve, 1000))
            }
          }
          setRunFiles(allFiles, { runIds, baseUrl, token })
          setRunFetchSuccess()
        } catch (e: any) {
          setRunFetchError(e?.message || 'Failed to fetch results')
        }
      }
    }
    autoFetch()
  }, [config.baseUrl, config.token, config.runIds, config.ibContext, config.includeConfidence, config.includeValidation, config.includeSourceInfo])

  // No longer needed: With Context, state updates automatically propagate to all components

  // Auto-fetch golden data if using golden run IDs
  useEffect(() => {
    async function autoFetchGolden() {
      const { baseUrl, token, goldenRunIds, useGoldenRuns, ibContext, includeConfidence, includeValidation, includeSourceInfo } = config
      
      // Check if we should fetch golden data
      const configToCheck = { baseUrl, token, goldenRunIds, ibContext, includeConfidence, includeValidation, includeSourceInfo }
      const shouldFetch = shouldFetchGolden(configToCheck)
      
      // Auto-fetch golden check (logs removed for performance)
      
      if (baseUrl && token && useGoldenRuns && goldenRunIds && goldenRunIds.length > 0 && shouldFetch) {
        setGoldenFetching({ current: 0, total: goldenRunIds.length })
        try {
          const allGoldenFiles: any[] = []
          for (let i = 0; i < goldenRunIds.length; i++) {
            const goldenRunId = goldenRunIds[i]
            setGoldenFetching({ current: i + 1, total: goldenRunIds.length, currentRunId: goldenRunId })
            
            const res = await fetchAllRunResults({ baseUrl, token, runId: goldenRunId, ibContext, includeConfidence, includeValidation, includeSourceInfo })
            allGoldenFiles.push(...(res.files || []))
            
            // Add small delay to avoid rate limits
            if (i < goldenRunIds.length - 1) {
              await new Promise(resolve => setTimeout(resolve, 1000))
            }
          }
          setGoldenRunFiles(allGoldenFiles, { goldenRunIds, baseUrl, token })
          setGoldenFetchSuccess()
        } catch (e: any) {
          setGoldenFetchError(e?.message || 'Failed to fetch golden results')
        }
      }
    }
    autoFetchGolden()
  }, [config.baseUrl, config.token, config.goldenRunIds, config.useGoldenRuns, config.ibContext, config.includeConfidence, config.includeValidation, config.includeSourceInfo])

  // Filter documents based on ignore list + search and selected class
  const visibleDocKeys = useMemo(() => {
    const ignore = new Set(fieldConfig.ignoredDocuments || [])
    return documentKeys.filter(d => !ignore.has(d))
  }, [documentKeys, fieldConfig.ignoredDocuments])

  const filteredDocs = visibleDocKeys.filter(doc => doc.toLowerCase().includes(searchDoc.toLowerCase()))

  // Get documents for selected class (with their page ranges)
  const classFilteredDocs = useMemo(() => {
    if (selectedClass === 'ALL') return filteredDocs
    
    const docsInClass = new Set<string>()
    for (const split of actualSplits) {
      if (split.className === selectedClass) {
        docsInClass.add(split.documentKey)
      }
    }
    return filteredDocs.filter(doc => docsInClass.has(doc))
  }, [filteredDocs, selectedClass, actualSplits])

  // Apply field configuration filtering
  const baseRows = useMemo(() => {
    // Ignore entire fields
    let arr = rows.filter(row => !fieldConfig.ignoredFields.includes(row.fieldName))
    // Ignore documents from FieldConfig
    if (Array.isArray(fieldConfig.ignoredDocuments) && fieldConfig.ignoredDocuments.length > 0) {
      const skip = new Set(fieldConfig.ignoredDocuments)
      arr = arr.filter(r => !skip.has(r.documentKey))
    }
    // Ignore specific table columns if configured
    const map = fieldConfig.ignoredTableColumns || {}
    if (Object.keys(map).length > 0) {
      arr = arr.map(r => {
        if (r.valueType !== 'table') return r
        const ignored = map[r.fieldName]
        if (!ignored || ignored.length === 0) return r
        const prune = (tbl: any): any => {
          const parsed = Array.isArray(tbl) ? tbl : (() => { try { const p = typeof tbl === 'string' ? JSON.parse(tbl) : tbl; return Array.isArray(p) ? p : [] } catch { return [] } })()
          return parsed.map((row: any) => {
            if (!row || typeof row !== 'object') return row
            const copy: any = { ...row }
            for (const col of ignored) delete copy[col]
            return copy
          })
        }
        return {
          ...r,
          actual: prune(r.actual),
          expected: prune(r.expected)
        }
      })
    }
    return arr
  }, [rows, fieldConfig.ignoredFields, fieldConfig.ignoredTableColumns, fieldConfig.ignoredDocuments])
  const hasGoldens = (data.goldens && data.goldens.length > 0) || (data.goldenRunFiles && data.goldenRunFiles.length > 0)
  
  // Debug logs removed for performance
  
  // Debug logs removed for performance

  const step1 = baseRows // Start with all rows
  const step2 = step1
  // If selectedDoc is not present in rows (e.g., mismatch between preview name and run result name), do not filter
  const hasSelectedDocInRows = useMemo(() => step2.some(r => r.documentKey === selectedDoc), [step2, selectedDoc])
  const step3 = step2.filter((r) => {
    if (showRecords) return true
    return selectedDoc === 'ALL' || (hasSelectedDocInRows ? r.documentKey === selectedDoc : true)
  })
  const step4 = step3.filter((r) => cfFilter === 'ALL' || classify(r) === cfFilter)
  const step5 = step4.filter((r) => {
    if (selectedClass === 'ALL') return true
    // Find the split for this row and check its class
    const split = actualSplits.find(s => s.splitId === r.splitId)
    return split ? split.className === selectedClass : false
  })
  const step6 = step5.filter((r) => searchDoc === '' || r.documentKey.toLowerCase().includes(searchDoc.toLowerCase()))
  const step7 = step6.filter((r) => searchField === '' || r.fieldName.toLowerCase().includes(searchField.toLowerCase()))

  // Debug logs removed for performance

  const displayRows = step7

  // Metrics should aggregate across all documents unless user selects per-document scope.
  // Build a metrics rows set that ignores selectedDoc and document search, but respects
  // highlight, confusion, class, and optional field search filters.
  const metricsRows = useMemo(() => {
    // Metrics must be independent of highlight-only and confusion filters.
    // Start from all rows, then apply class, doc search, field search, and selectedDoc scope.
    let arr = baseRows
    // Class filter
    if (selectedClass !== 'ALL') {
      arr = arr.filter((r) => {
        const split = actualSplits.find(s => s.splitId === r.splitId)
        return split ? split.className === selectedClass : false
      })
    }
    // Document search
    if (searchDoc) arr = arr.filter((r) => r.documentKey.toLowerCase().includes(searchDoc.toLowerCase()))
    // Field search
    if (searchField) arr = arr.filter((r) => r.fieldName.toLowerCase().includes(searchField.toLowerCase()))
    // Explicit document scope (only when metricsScope is 'document')
    if (metricsScope === 'document' && selectedDoc !== 'ALL') {
      arr = arr.filter((r) => r.documentKey === selectedDoc)
    }
    // Fallback to displayed rows if empty (prevents blank metrics on edge cases)
    return arr.length > 0 ? arr : displayRows
  }, [baseRows, actualSplits, selectedClass, searchDoc, searchField, selectedDoc, displayRows, metricsScope])

  // Pagination
  const pageSizeOptions = [10, 20, 40] as const
  const [pageSize, setPageSize] = useState<typeof pageSizeOptions[number]>(20)
  const [page, setPage] = useState(1)
  // Paginate across all records+fields in Records view (single unified list).
  // In Fields view, paginate only when a specific document is selected; otherwise show all.
  const isSingleDocFieldView = !showRecords && selectedDoc !== 'ALL'
  const shouldPaginate = showRecords || isSingleDocFieldView
  const effectiveTotalPages = shouldPaginate ? Math.max(1, Math.ceil(displayRows.length / pageSize)) : 1
  const paginatedRows = useMemo(() => {
    if (!shouldPaginate) return displayRows
    const start = (page - 1) * pageSize
    return displayRows.slice(start, start + pageSize)
  }, [displayRows, page, pageSize, shouldPaginate])

  // Reset page when context changes (record selection, view toggle, page size)
  useEffect(() => { setPage(1) }, [selectedDoc, showRecords, pageSize])

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100">
      {/* Metrics bar directly under navbar */}
      
      <header className="sticky top-0 z-40 border-b border-white/10 bg-neutral-950/70 backdrop-blur">
        <div className="mx-auto flex w-full items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-6 w-6 items-center justify-center rounded bg-blue-600 text-sm font-bold">*</div>
            <span className="text-lg font-semibold">Accuracy Tool</span>
            
            {/* Run Status Badge */}
            {data.runFetchStatus === 'success' && (
              <span className="inline-flex items-center gap-1 rounded bg-emerald-900/50 px-2 py-0.5 text-xs text-emerald-200">
                <span className="h-2 w-2 rounded-full bg-emerald-400" /> 
                Run Results ({data.runFiles?.length || 0} files)
              </span>
            )}
            {data.runFetchStatus === 'loading' && data.runFetchProgress && (
              <span className="inline-flex items-center gap-1 rounded bg-blue-900/40 px-2 py-0.5 text-xs text-blue-200">
                Loading Run {data.runFetchProgress.current}/{data.runFetchProgress.total}
                {data.runFetchProgress.currentRunId && (
                  <span className="ml-1 font-mono text-xs">({data.runFetchProgress.currentRunId})</span>
                )}
              </span>
            )}
            {data.runFetchStatus === 'idle' && !data.runFiles?.length && (
              <span className="inline-flex items-center gap-1 rounded bg-neutral-800/60 px-2 py-0.5 text-xs text-neutral-300">
                <span className="h-2 w-2 rounded-full bg-neutral-500" /> No run data
              </span>
            )}
            {data.runFetchStatus === 'error' && (
              <span className="group inline-flex items-center gap-1 rounded bg-rose-900/50 px-2 py-0.5 text-xs text-rose-200" title={data.runFetchError || 'Error'}>
                <span className="h-2 w-2 rounded-full bg-rose-400" /> Run Error
              </span>
            )}

            {/* Golden Status Badge */}
            {data.goldenFetchStatus === 'success' && (
              <span className="inline-flex items-center gap-1 rounded bg-green-900/50 px-2 py-0.5 text-xs text-green-200">
                <span className="h-2 w-2 rounded-full bg-green-400" /> 
                Golden Results ({data.goldenRunFiles?.length || 0} files)
              </span>
            )}
            {data.goldenFetchStatus === 'loading' && data.goldenFetchProgress && (
              <span className="inline-flex items-center gap-1 rounded bg-yellow-900/40 px-2 py-0.5 text-xs text-yellow-200">
                Loading Golden {data.goldenFetchProgress.current}/{data.goldenFetchProgress.total}
                {data.goldenFetchProgress.currentRunId && (
                  <span className="ml-1 font-mono text-xs">({data.goldenFetchProgress.currentRunId})</span>
                )}
              </span>
            )}
            {data.goldenFetchStatus === 'idle' && !data.goldenRunFiles?.length && config.useGoldenRuns && (
              <span className="inline-flex items-center gap-1 rounded bg-neutral-800/60 px-2 py-0.5 text-xs text-neutral-300">
                <span className="h-2 w-2 rounded-full bg-neutral-500" /> No golden data
              </span>
            )}
            {data.goldenFetchStatus === 'error' && (
              <span className="group inline-flex items-center gap-1 rounded bg-orange-900/50 px-2 py-0.5 text-xs text-orange-200" title={data.goldenFetchError || 'Error'}>
                <span className="h-2 w-2 rounded-full bg-orange-400" /> Golden Error
              </span>
            )}

            {/* File-based Goldens Badge */}
            {data.goldens && data.goldens.length > 0 && !data.goldenRunFiles && (
              <span className="inline-flex items-center gap-1 rounded bg-purple-900/50 px-2 py-0.5 text-xs text-purple-200">
                <span className="h-2 w-2 rounded-full bg-purple-400" /> 
                File Goldens ({data.goldens.length} fields)
              </span>
            )}

            {/* Intersection Skip Badges */}
            {intersectionInfo && (intersectionInfo.skippedFromActual > 0 || intersectionInfo.skippedFromGolden > 0) && (
              <>
                {intersectionInfo.skippedFromActual > 0 && (
                  <span className="inline-flex items-center gap-1 rounded bg-amber-900/50 px-2 py-0.5 text-xs text-amber-200" 
                        title={`${intersectionInfo.skippedFromActual} files from actual run were skipped due to no corresponding match in golden data`}>
                    <span className="h-2 w-2 rounded-full bg-amber-400" /> 
                    Skipped Actual ({intersectionInfo.skippedFromActual})
                  </span>
                )}
                {intersectionInfo.skippedFromGolden > 0 && (
                  <span className="inline-flex items-center gap-1 rounded bg-amber-900/50 px-2 py-0.5 text-xs text-amber-200"
                        title={`${intersectionInfo.skippedFromGolden} files from golden data were skipped due to no corresponding match in actual run`}>
                    <span className="h-2 w-2 rounded-full bg-amber-400" /> 
                    Skipped Golden ({intersectionInfo.skippedFromGolden})
                  </span>
                )}
              </>
            )}
          </div>
          <nav className="hidden gap-6 text-sm text-neutral-300 sm:flex"></nav>
          <div className="flex items-center gap-2">
            {/* Directory picker input */}
            <input
              ref={docsInputRef}
              type="file"
              className="hidden"
              multiple
              accept="image/*,application/pdf"
              onChange={(e) => importDocFiles(e.target.files)}
              {...({ webkitdirectory: "true", directory: "true" } as any)}
            />
            {/* File picker input */}
            <input
              ref={docsFileInputRef}
              type="file"
              className="hidden"
              multiple
              accept="image/*,application/pdf"
              onChange={(e) => importDocFiles(e.target.files)}
            />
            <button
              onClick={async () => {
                if (!showFilePicker) {
                  // Try FS Access directory picker first
                  // @ts-ignore
                  if (window.showDirectoryPicker) {
                    try {
                      // @ts-ignore
                      const dir = await window.showDirectoryPicker()
                      await importDirectory(dir)
                      return
                    } catch {
                      // fall back to input
                    }
                  }
                  docsInputRef.current?.click()
                } else {
                  docsFileInputRef.current?.click()
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault()
                setShowFilePicker(!showFilePicker)
              }}
              className="flex items-center gap-2 rounded-md border border-white/10 bg-neutral-900 px-3 py-2 text-sm text-neutral-200 hover:bg-neutral-800"
              title={showFilePicker ? "Import files (right-click to toggle)" : "Import folder (right-click to toggle)"}
            >
              <Upload size={16} />
              Docs
            </button>
            <input
              ref={goldensInputRef}
              type="file"
              className="hidden"
              multiple
              accept=".xlsx,.xls,.json"
              onChange={async (e) => {
                const files = e.target.files
                if (files && files.length > 0) {
                  try {
                    const { goldens, summary } = await parseGoldensFromMultipleFiles(Array.from(files))
                    
                    // Defer the update slightly to allow UI to remain responsive
                    setTimeout(() => {
                      setGoldens(goldens)
                    }, 10)
                    
                    // Show summary to user
                    const successFiles = summary.filter(s => !s.error)
                    const errorFiles = summary.filter(s => s.error)
                    const totalFields = summary.reduce((acc, s) => acc + s.fieldCount, 0)
                    
                    let message = `Loaded ${goldens.length} unique golden fields from ${successFiles.length} file(s)`
                    if (successFiles.length > 1) {
                      message += `\n\nFiles processed:\n${successFiles.map(s => `  • ${s.fileName}: ${s.fieldCount} fields`).join('\n')}`
                    }
                    if (totalFields !== goldens.length) {
                      message += `\n\n(${totalFields - goldens.length} duplicate fields were merged)`
                    }
                    if (errorFiles.length > 0) {
                      message += `\n\nErrors:\n${errorFiles.map(s => `  • ${s.fileName}: ${s.error}`).join('\n')}`
                    }
                    
                    if (files.length > 1 || errorFiles.length > 0) {
                      alert(message)
                    }
                  } catch (error) {
                    console.error('Failed to parse goldens files:', error)
                    alert(`Failed to parse files: ${error instanceof Error ? error.message : 'Unknown error'}`)
                  }
                }
                // Reset input to allow re-selecting same files
                e.target.value = ''
              }}
            />
            <button
              onClick={() => goldensInputRef.current?.click()}
              className="flex items-center gap-2 rounded-md border border-white/10 bg-neutral-900 px-3 py-2 text-sm text-neutral-200 hover:bg-neutral-800"
              title="Import golden data (supports multiple Excel/JSON files)"
            >
              <Upload size={16} />
              Goldens
            </button>
            <input
              ref={runResultsInputRef}
              type="file"
              className="hidden"
              multiple
              accept=".xlsx,.xls,.json"
              onChange={async (e) => {
                const files = e.target.files
                if (files && files.length > 0) {
                  try {
                    const { results, summary } = await parseRunResultsFromMultipleFiles(Array.from(files))
                    
                    // Defer the update slightly to allow UI to remain responsive
                    setTimeout(() => {
                      setRunFiles(results)
                      setRunFetchSuccess()
                    }, 10)
                    
                    // Show summary to user
                    const successFiles = summary.filter(s => !s.error)
                    const errorFiles = summary.filter(s => s.error)
                    const totalDocs = summary.reduce((acc, s) => acc + s.documentCount, 0)
                    
                    let message = `Loaded ${results.length} unique documents from ${successFiles.length} file(s)`
                    if (successFiles.length > 1) {
                      message += `\n\nFiles processed:\n${successFiles.map(s => `  • ${s.fileName}: ${s.documentCount} documents`).join('\n')}`
                    }
                    if (totalDocs !== results.length) {
                      message += `\n\n(${totalDocs - results.length} duplicate documents were merged)`
                    }
                    if (errorFiles.length > 0) {
                      message += `\n\nErrors:\n${errorFiles.map(s => `  • ${s.fileName}: ${s.error}`).join('\n')}`
                    }
                    
                    if (files.length > 1 || errorFiles.length > 0) {
                      alert(message)
                    }
                  } catch (error) {
                    console.error('Failed to parse run results files:', error)
                    alert(`Failed to parse files: ${error instanceof Error ? error.message : 'Unknown error'}`)
                  }
                }
                // Reset input to allow re-selecting same files
                e.target.value = ''
              }}
            />
            <button
              onClick={() => runResultsInputRef.current?.click()}
              className="flex items-center gap-2 rounded-md border border-white/10 bg-neutral-900 px-3 py-2 text-sm text-neutral-200 hover:bg-neutral-800"
              title="Import run results (supports multiple Excel/JSON files)"
            >
              <Upload size={16} />
              Results
            </button>
            <button
              onClick={() => setFieldConfigOpen(true)}
              title="Field Configuration"
              className="rounded-md border border-white/10 bg-neutral-900 px-3 py-2 text-sm text-neutral-200 hover:bg-neutral-800"
            >
              🔧
            </button>
            <button
              onClick={() => recompute()}
              title="Recompute metrics"
              className="rounded-md border border-white/10 bg-blue-900 px-3 py-2 text-sm text-blue-100 hover:bg-blue-800"
            >
              Recompute
            </button>
            <button
              onClick={() => setTableCompareSettingsOpen(true)}
              title="Table Comparison Settings"
              className="rounded-md border border-white/10 bg-neutral-900 px-3 py-2 text-sm text-neutral-200 hover:bg-neutral-800"
            >
              📊
            </button>
            <button
              onClick={() => {
                // Read current settings from localStorage
                const columnsAsFields = localStorage.getItem('accuracy_tool_columns_as_fields') === '1'
                const avgByField = localStorage.getItem('accuracy_tool_avg_by_field') === '1'
                // Use pre-calculated metrics from UI if available, otherwise fall back to recalculation
                if (calculatedMetrics) {
                  exportMetricsToExcel(metricsRows, actualSplits, classify, columnsAsFields, avgByField, calculatedMetrics)
                } else {
                  exportMetricsToExcel(metricsRows, actualSplits, classify, columnsAsFields, avgByField)
                }
              }}
              title="Export metrics to Excel"
              className="flex items-center gap-2 rounded-md border border-white/10 bg-green-600 px-3 py-2 text-sm text-white hover:bg-green-500"
            >
              <Download size={16} />
              Export
            </button>
            <button
              onClick={() => {
                exportSummaryToExcel(metricsRows, actualSplits, classify)
              }}
              title="Export summary with Accuracy (No Blanks/With Blanks) format"
              className="flex items-center gap-2 rounded-md border border-white/10 bg-purple-600 px-3 py-2 text-sm text-white hover:bg-purple-500"
            >
              <Download size={16} />
              Export Summary
            </button>
            <button
              onClick={() => setSettingsOpen(true)}
              title="Settings"
              className="rounded-md border border-white/10 bg-neutral-900 px-3 py-2 text-sm text-neutral-200 hover:bg-neutral-800"
            >
              ⚙
            </button>
          </div>
        </div>
      </header>

      {/* Class Tabs */}
      <Metrics 
        metrics={metrics} 
        rows={metricsRows} 
        splits={actualSplits} 
        selectedClass={selectedClass}
        scope={metricsScope}
        onScopeChange={setMetricsScope}
        selectedDocKey={data.selectedDoc || 'ALL'}
        onMetricsCalculated={useCallback((perField: Array<{ name: string; total: number; tp: number; fp: number; fn: number; tn: number; rawAccuracy: number; validatedAccuracy: number; automationRate: number; recallRate: number; recallTotal: number; recallCorrect: number }>, totals: { tp: number; fp: number; fn: number; tn: number; total: number; rawAccuracy: number; validatedAccuracy: number; automationRate: number; recallRate: number; recallTotal: number; recallCorrect: number; documentBypassRate: number; docBypassCount: number; docTotal: number }) => {
          setCalculatedMetrics({ perField, totals })
        }, [])}
      />
      {availableClasses.length > 0 && (
        <div className="border-b border-white/10 bg-neutral-950/50">
          <div className="flex items-center gap-1 px-4 py-2">
            <button
              onClick={() => {
                setSelectedClass('ALL')
                setSelectedDoc('ALL') // Reset document selection when changing to all classes
              }}
              className={`px-3 py-1 rounded text-sm font-medium transition-colors ${
                selectedClass === 'ALL'
                  ? 'bg-blue-600 text-white'
                  : 'text-neutral-300 hover:bg-neutral-800 hover:text-white'
              }`}
            >
              All Classes
            </button>
            {availableClasses.map((className) => (
              <button
                key={className}
                onClick={() => {
                  setSelectedClass(className)
                  setSelectedDoc('ALL') // Reset document selection when changing class
                }}
                className={`px-3 py-1 rounded text-sm font-medium transition-colors ${
                  selectedClass === className
                    ? 'bg-blue-600 text-white'
                    : 'text-neutral-300 hover:bg-neutral-800 hover:text-white'
                }`}
              >
                {className.replace(/_/g, ' ')}
              </button>
            ))}
            <div className="ml-auto text-xs text-neutral-500">
              {displayRows.length} fields in {selectedClass === 'ALL' ? 'all classes' : selectedClass.replace(/_/g, ' ')}
            </div>
          </div>
        </div>
      )}

      <main className="w-full px-2 py-4">
        <div className="mb-3 grid grid-cols-1 gap-2 md:grid-cols-4 lg:grid-cols-5">
          <div className="flex items-center gap-2">
            <label className="text-sm text-neutral-300">Document</label>
            <input
              type="text"
              placeholder="Search documents..."
              value={searchDoc}
              onChange={(e) => setSearchDoc(e.target.value)}
              className="flex-1 rounded-md border border-white/10 bg-neutral-900 px-2 py-2 text-sm text-neutral-200 placeholder:text-neutral-500 focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-sm text-neutral-300">Field</label>
            <input
              type="text"
              placeholder="Search fields..."
              value={searchField}
              onChange={(e) => setSearchField(e.target.value)}
              className="flex-1 rounded-md border border-white/10 bg-neutral-900 px-2 py-2 text-sm text-neutral-200 placeholder:text-neutral-500 focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-sm text-neutral-300">Confusion</label>
            <select
              className="flex-1 rounded-md border border-white/10 bg-neutral-900 px-2 py-2 text-sm text-neutral-200"
              value={cfFilter}
              onChange={(e) => setCfFilter(e.target.value as any)}
            >
              <option value="ALL">All</option>
              <option value="TP">TP</option>
              <option value="TN">TN</option>
              <option value="FP">FP</option>
              <option value="FN">FN</option>
            </select>
          </div>
          <div className="flex items-center justify-end gap-4" />
        </div>

        <div className="h-[calc(100vh-180px)]">
          <ResizablePanelGroup direction="horizontal" className="h-full">
            <ResizablePanel defaultSize={50} minSize={20}>
              <div className="h-full">
                <div className={`grid h-full ${showRecords ? 'grid-cols-[1fr]' : 'grid-cols-[240px_1fr]'}`}>
                  {!showRecords && (
                  <div className="border-r border-white/10 bg-neutral-950/40">
                    <div className="p-2 border-b border-white/10">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-sm font-medium text-neutral-200">
                          Documents {selectedClass !== 'ALL' && `(${selectedClass.replace(/_/g, ' ')})`}
                        </span>
                        <span className="text-xs text-neutral-500">({classFilteredDocs.length})</span>
                      </div>
                    </div>
                    <div className="p-2">
                      <div className="h-[calc(100vh-240px)] overflow-auto">
                        {(classFilteredDocs
                          .filter(name => searchDoc === '' || name.toLowerCase().includes(searchDoc.toLowerCase()))
                          .map((name) => {
                            // Extract base filename from document key (remove page range suffix and record_id suffix like _0)
                            const baseFilename = name.replace(/_\d+(-\d+)?$/, '').replace(/_\d+$/, '')
                            const hasPreview = !!(data.docPreviews && data.docPreviews[baseFilename])
                            
                            // Get page info for this document in the selected class
                            const pageInfo = selectedClass !== 'ALL' 
                              ? actualSplits
                                  .filter(s => s.documentKey === name && s.className === selectedClass)
                                  .map(s => s.pageRange)
                                  .join(', ')
                              : ''
                            
                            return (
                              <button
                                key={name}
                                onClick={() => setSelectedDoc(name)}
                                className={`flex w-full flex-col items-start gap-1 px-3 py-2 text-left text-sm rounded mb-1 ${selectedDoc === name ? 'bg-blue-600/20 text-blue-200' : 'text-neutral-200 hover:bg-white/5'}`}
                              >
                                <div className="flex w-full items-center gap-2">
                                  <span className={`h-2 w-2 rounded-full flex-shrink-0 ${hasPreview ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                                  <span className="truncate">{name}</span>
                                </div>
                                {pageInfo && (
                                  <div className="text-xs text-neutral-400 ml-4">
                                    Pages: {pageInfo}
                                  </div>
                                )}
                              </button>
                            )
                          }))}
                      </div>
                    </div>
                  </div>
                  )}
                  <div className="p-0">
                    <DocumentPane src={selectedDoc !== 'ALL' ? data.docPreviews?.[selectedDoc.replace(/_\d+(-\d+)?$/, '').replace(/_\d+$/, '')] : undefined} />
                  </div>
                </div>
              </div>
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize={50} minSize={20}>
              <div className="flex h-full flex-col">
                <div className="mb-2 flex items-center justify-between px-2 pt-2">
                  <div className="flex items-center gap-3">
                    <h2 className="text-base font-semibold text-neutral-100">Field-Level Data</h2>
                    {!hasGoldens ? (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-900/50 px-2 py-0.5 text-xs text-amber-200">
                        Goldens not present
                      </span>
                    ) : null}
      </div>
                  <div className="flex items-center gap-2">
                    {/* Pagination controls */}
                    <div className={`hidden sm:flex items-center gap-2 text-xs text-neutral-300 mr-2 ${shouldPaginate ? '' : 'opacity-50 pointer-events-none'}`}>
                      <button disabled={page <= 1} onClick={() => setPage(1)} className="rounded border border-white/10 px-2 py-1 disabled:opacity-40">⟪</button>
                      <button disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="rounded border border-white/10 px-2 py-1 disabled:opacity-40">‹</button>
                      <span className="min-w-[90px] text-center">Page {page} / {effectiveTotalPages}</span>
                      <button disabled={page >= effectiveTotalPages} onClick={() => setPage((p) => Math.min(effectiveTotalPages, p + 1))} className="rounded border border-white/10 px-2 py-1 disabled:opacity-40">›</button>
                      <button disabled={page >= effectiveTotalPages} onClick={() => setPage(effectiveTotalPages)} className="rounded border border-white/10 px-2 py-1 disabled:opacity-40">⟫</button>
                      <select
                        className="ml-2 rounded border border-white/10 bg-neutral-900 px-2 py-1"
                        value={pageSize}
                        onChange={(e) => { setPageSize(Number(e.target.value) as any); setPage(1) }}
                      >
                        <option value={10}>10/page</option>
                        <option value={20}>20/page</option>
                        <option value={40}>40/page</option>
                      </select>
                    </div>
                    <button
                      className={`rounded-md border border-white/10 px-3 py-2 text-sm ${showRecords ? 'bg-blue-600 text-white' : 'bg-neutral-900 text-neutral-200 hover:bg-neutral-800'}`}
                      onClick={() => setShowRecords(v => !v)}
                    >
                      {showRecords ? 'Show Fields' : 'Show Records'}
        </button>
                    {/* Removed: Filter Mismatches and unused close button */}
                  </div>
                </div>
                <div className="flex-1 overflow-hidden px-2 pb-2">
                  {showRecords ? (
                    <RecordsTable
                      rows={paginatedRows}
                      onNavigate={(doc) => setSelectedDoc(doc)}
                    />
                  ) : (
                    <GlobalResizableTable rows={paginatedRows} classify={classify} />
                  )}
                </div>
              </div>
            </ResizablePanel>
          </ResizablePanelGroup>
        </div>
      </main>

      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <FieldConfigModal 
        open={fieldConfigOpen} 
        onClose={() => setFieldConfigOpen(false)}
        config={fieldConfig}
        onSave={(fc) => {
          setFieldConfig(fc)
          // Map normalization options to global stringCompare config
          setConfig({
            ...config,
            stringCompare: {
              mode: fc.stringMode || config.stringCompare?.mode || 'exact',
              threshold: fc.stringMode === 'levenshtein' 
                ? (fc.stringThreshold ?? config.stringCompare?.threshold ?? 0.9)
                : (config.stringCompare?.threshold ?? 0.9),
              caseInsensitive: fc.normalizationOptions.ignoreCase,
              trim: fc.normalizationOptions.trimValues,
              normalizeWhitespace: fc.normalizationOptions.ignoreWhitespace,
              ignoreLeadingZeros: fc.normalizationOptions.ignoreLeadingZeros,
              containsDirection: fc.containsDirection || config.stringCompare?.containsDirection || 'either',
              ignoreChars: fc.ignoreChars || config.stringCompare?.ignoreChars,
            },
            fieldRules: fc.rules || [],
          })
        }}
        availableFields={Array.from(new Set(rows.map(r => r.fieldName))).sort()}
        availableDocuments={documentKeys}
        tableFieldsWithColumns={(() => {
          const asTable = (value: unknown): Array<Record<string, any>> | undefined => {
            try {
              const parsed = typeof value === 'string' ? JSON.parse(value) : value
              if (!Array.isArray(parsed)) return undefined
              if (parsed.length === 0) return []
              if (typeof parsed[0] === 'object' && parsed[0] !== null && !Array.isArray(parsed[0])) return parsed as Array<Record<string, any>>
              return undefined
            } catch {
              return undefined
            }
          }
          const map: Record<string, Set<string>> = {}
          for (const r of rows) {
            const actualTable = asTable(r.actual)
            const expectedTable = asTable(r.expected)
            if (actualTable || expectedTable) {
              const fieldName = r.fieldName
              if (!map[fieldName]) map[fieldName] = new Set()
              if (actualTable) {
                for (const row of actualTable) {
                  if (row && typeof row === 'object') {
                    for (const k of Object.keys(row)) map[fieldName].add(k)
                  }
                }
              }
              if (expectedTable) {
                for (const row of expectedTable) {
                  if (row && typeof row === 'object') {
                    for (const k of Object.keys(row)) map[fieldName].add(k)
                  }
                }
              }
            }
          }
          const out: Record<string, string[]> = {}
          for (const [k, v] of Object.entries(map)) out[k] = Array.from(v).sort()
          return out
        })()}
      />
      <TableCompareSettingsModal
        open={tableCompareSettingsOpen}
        onClose={() => setTableCompareSettingsOpen(false)}
        mode={config.tableCompareMode || 'cell'}
        config={config.tableCompareConfig || { strategy: 'auto', similarityThreshold: 0.8 }}
        granularity={config.tableMetricsGranularity || 'auto'}
        onSave={handleTableCompareSettingsSave}
      />
      </div>
  )
}
