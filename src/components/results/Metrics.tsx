import type { AccuracyMetrics, FieldComparison, DocumentSplit, TableValue, Confusion } from '@/lib/types'
import React, { useMemo, useState, useEffect, useRef } from 'react'
import { compareTablesCell, compareCell } from '@/lib/tableCompare'
import { normalizeTableFormat } from '@/lib/tableFormatConverter'
import { ChevronRight, ChevronDown } from 'lucide-react'
import type { ListComparisonResult } from '@/lib/listCompare'

type Props = {
  metrics: AccuracyMetrics
  rows: FieldComparison[]
  splits: DocumentSplit[]
  selectedClass: string
  scope?: 'overall' | 'document'
  onScopeChange?: (s: 'overall' | 'document') => void
  selectedDocKey?: string
  onMetricsCalculated?: (perField: ReturnType<typeof computePerField>, totals: ReturnType<typeof computeTotals>) => void
}

export function Metrics({ metrics, rows, splits, selectedClass, scope = 'overall', onScopeChange, selectedDocKey = 'ALL', onMetricsCalculated }: Props) {
  const [expanded, setExpanded] = useState(true)
  const [expandedFields, setExpandedFields] = useState<Set<string>>(new Set())
  const [columnsAsFields, setColumnsAsFields] = useState<boolean>(() => {
    try { return localStorage.getItem('accuracy_tool_columns_as_fields') === '1' } catch { return false }
  })
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [avgByField, setAvgByField] = useState<boolean>(() => {
    try { return localStorage.getItem('accuracy_tool_avg_by_field') === '1' } catch { return false }
  })

  // Fast, memoized validation lookup and classifier (avoids O(n) split scans per row)
  const validationByKey = useMemo(() => {
    const m = new Map<string, boolean | undefined>()
    for (const s of splits) {
      const validations = s.validations || {}
      for (const [fname, valid] of Object.entries(validations)) {
        m.set(`${s.splitId}::${fname}`, Boolean(valid))
      }
    }
    return m
  }, [splits])

  const fastClassify = useMemo(() => {
    return (r: FieldComparison): Confusion => {
      const validationPassed = r.splitId ? validationByKey.get(`${r.splitId}::${r.fieldName}`) : undefined
      const outputCorrect = r.status === 'match'
      if (validationPassed === true) return outputCorrect ? 'TP' : 'FP'
      if (validationPassed === false) return outputCorrect ? 'FN' : 'TN'
      const expectedExists = r.expected !== undefined && r.expected !== null
      return r.status === 'match' ? (expectedExists ? 'TP' : 'TN') : (r.status === 'missing' ? 'FN' : 'FP')
    }
  }, [validationByKey])

  const totals = useMemo(() => columnsAsFields ? computeTotalsColumns(rows, fastClassify) : computeTotals(rows, splits), [rows, splits, columnsAsFields, fastClassify])
  const perField = useMemo(() => columnsAsFields ? computePerFieldColumns(rows, fastClassify) : computePerField(rows, splits), [rows, splits, columnsAsFields, fastClassify])

  // Track previous values to avoid infinite loops
  const prevMetricsRef = useRef<{ perField: typeof perField; totals: typeof totals } | null>(null)
  
  // Expose calculated metrics to parent component for export
  // Only call callback when metrics actually change (not just reference)
  useEffect(() => {
    if (!onMetricsCalculated) return
    
    // Compare with previous values to avoid unnecessary updates
    const prev = prevMetricsRef.current
    if (prev && 
        prev.perField.length === perField.length &&
        prev.totals.total === totals.total &&
        prev.totals.tp === totals.tp &&
        prev.totals.fp === totals.fp &&
        prev.totals.fn === totals.fn &&
        prev.totals.tn === totals.tn) {
      // Check if perField values are the same
      let fieldsMatch = true
      for (let i = 0; i < perField.length; i++) {
        const curr = perField[i]
        const prevField = prev.perField[i]
        if (!prevField || 
            curr.name !== prevField.name ||
            curr.total !== prevField.total ||
            curr.tp !== prevField.tp ||
            curr.fp !== prevField.fp ||
            curr.fn !== prevField.fn ||
            curr.tn !== prevField.tn) {
          fieldsMatch = false
          break
        }
      }
      if (fieldsMatch) {
        return // No change, skip callback
      }
    }
    
    // Update ref and call callback
    prevMetricsRef.current = { perField, totals }
    onMetricsCalculated(perField, totals)
  }, [perField, totals, onMetricsCalculated])

  // Unweighted averages across fields
  const fieldAverages = useMemo(() => {
    const n = perField.length
    if (n === 0) return { auto: 0, validated: 0, raw: 0, recall: 0 }
    let auto = 0, validated = 0, raw = 0, recall = 0
    for (const f of perField) {
      auto += f.automationRate || 0
      validated += f.validatedAccuracy || 0
      raw += f.rawAccuracy || 0
      recall += f.recallRate || 0
    }
    return { auto: auto / n, validated: validated / n, raw: raw / n, recall: recall / n }
  }, [perField])
  
  const toggleFieldExpansion = (fieldName: string) => {
    setExpandedFields(prev => {
      const next = new Set(prev)
      if (next.has(fieldName)) {
        next.delete(fieldName)
      } else {
        next.add(fieldName)
      }
      return next
    })
  }

  // Helper to check if a field contains table data (fast, no logs)
  const isTableField = (fieldName: string): boolean => {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      if (r.fieldName !== fieldName) continue
      if (r.valueType === 'table') return true
      if (isTableValue(r.actual) || isTableValue(r.expected)) return true
    }
    return false
  }
  
  // Helper to check if a field is a list with element comparisons
  const isListField = (fieldName: string): boolean => {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      if (r.fieldName !== fieldName) continue
      if (r.valueType === 'list') return true
      // Check if there's diff data with list mode
      if (r.diff && typeof r.diff === 'object' && (r.diff as any).mode === 'list') return true
    }
    return false
  }
  
  // Helper to check if a field is a nested dictionary with element comparisons
  const isDictField = (fieldName: string): boolean => {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      if (r.fieldName !== fieldName) continue
      if (r.valueType === 'json') return true
      // Check if there's diff data with dict mode
      if (r.diff && typeof r.diff === 'object' && (r.diff as any).mode === 'dict') return true
    }
    return false
  }
  
  // Get list element metrics for a list field
  const getListElementMetrics = (fieldName: string) => {
    // Find rows that are list element comparisons (dot notation paths)
    const elementRows = rows.filter(r => 
      r.fieldName.startsWith(`${fieldName}.`) && 
      r.fieldName !== fieldName
    )
    
    if (elementRows.length === 0) {
      // Try to get metrics from the diff data of the main field
      const mainRow = rows.find(r => r.fieldName === fieldName && r.valueType === 'list')
      if (mainRow?.diff && typeof mainRow.diff === 'object') {
        const diff = mainRow.diff as ListComparisonResult
        if (diff.pathMetrics) {
          return Object.entries(diff.pathMetrics).map(([path, metrics]) => ({
            path,
            accuracy: metrics.total > 0 ? metrics.correct / metrics.total : 0,
            total: metrics.total,
            correct: metrics.correct,
            fp: metrics.fp,
            fn: metrics.fn
          }))
        }
      }
      return []
    }
    
    // Aggregate metrics by path prefix
    const pathMetrics = new Map<string, { total: number; correct: number; fp: number; fn: number }>()
    
    for (const row of elementRows) {
      // Extract the path after the base field name
      const path = row.fieldName.substring(fieldName.length + 1)
      const parentPath = path.includes('.') ? path.split('.').slice(0, -1).join('.') : '(root)'
      
      const existing = pathMetrics.get(parentPath) || { total: 0, correct: 0, fp: 0, fn: 0 }
      existing.total++
      
      if (row.status === 'match') {
        existing.correct++
      } else if (row.status === 'missing') {
        existing.fn++
      } else {
        existing.fp++
      }
      
      pathMetrics.set(parentPath, existing)
    }
    
    return Array.from(pathMetrics.entries()).map(([path, metrics]) => ({
      path,
      accuracy: metrics.total > 0 ? metrics.correct / metrics.total : 0,
      total: metrics.total,
      correct: metrics.correct,
      fp: metrics.fp,
      fn: metrics.fn
    })).sort((a, b) => a.path.localeCompare(b.path))
  }
  
  // Get dict element metrics for a nested dictionary field (full dot notation paths)
  const getDictElementMetrics = (fieldName: string) => {
    // Find rows that are dict element comparisons (dot notation paths like reporter.name.first)
    const elementRows = rows.filter(r => 
      r.fieldName.startsWith(`${fieldName}.`) && 
      r.fieldName !== fieldName
    )
    
    if (elementRows.length === 0) {
      // Try to get metrics from the diff data of the main field
      const mainRow = rows.find(r => r.fieldName === fieldName && (r.valueType === 'json' || (r.diff && typeof r.diff === 'object' && (r.diff as any).mode === 'dict')))
      if (mainRow?.diff && typeof mainRow.diff === 'object') {
        const diff = mainRow.diff as any
        if (diff.itemPairs && Array.isArray(diff.itemPairs)) {
          // Return each individual path as a metric row
          return diff.itemPairs.map((pair: any) => ({
            path: pair.path,
            status: pair.status,
            actual: pair.actual,
            expected: pair.expected,
            isMatch: pair.status === 'match'
          }))
        }
      }
      return []
    }
    
    // Return each element row with its full path
    return elementRows.map(row => ({
      path: row.fieldName.substring(fieldName.length + 1),
      status: row.status,
      actual: row.actual,
      expected: row.expected,
      isMatch: row.status === 'match'
    })).sort((a, b) => a.path.localeCompare(b.path))
  }

  // Helper to compute column accuracy for a table field (with nested metrics for JSON string columns)
  const getColumnAccuracy = (fieldName: string) => {
    const fieldRows = rows.filter(r => r.fieldName === fieldName)
    const columnMetrics = new Map<string, { total: number; correct: number; nestedMetrics?: Map<string, { total: number; correct: number }> }>()
    
    // Get current config for rule-aware comparison
    const stringCompare = (window as any)?.accuracyToolConfig?.stringCompare
    const fieldRules = (window as any)?.accuracyToolConfig?.fieldRules
    const tableCompareConfig = (window as any)?.accuracyToolConfig?.tableCompareConfig
    
    for (const row of fieldRows) {
      // Direct access only
      const actual = asTable(row.actual)
      const expected = asTable(row.expected)
      
      if (actual && expected) {
        const result = compareTablesCell(actual, expected, tableCompareConfig, { fieldName, stringCfg: stringCompare, fieldRules })
        for (const colMetric of result.columnMetrics) {
          const existing = columnMetrics.get(colMetric.column) || { total: 0, correct: 0 }
          const updated = {
            total: existing.total + colMetric.total,
            correct: existing.correct + colMetric.correct,
            nestedMetrics: existing.nestedMetrics
          }
          
          // Aggregate nested metrics if available
          if (colMetric.nestedMetrics && colMetric.nestedMetrics.length > 0) {
            if (!updated.nestedMetrics) {
              updated.nestedMetrics = new Map()
            }
            for (const nested of colMetric.nestedMetrics) {
              const existingNested = updated.nestedMetrics.get(nested.path) || { total: 0, correct: 0 }
              updated.nestedMetrics.set(nested.path, {
                total: existingNested.total + nested.total,
                correct: existingNested.correct + nested.correct
              })
            }
          }
          
          columnMetrics.set(colMetric.column, updated)
        }
      }
    }
    
    return Array.from(columnMetrics.entries()).map(([column, metrics]) => ({
      column,
      accuracy: metrics.total > 0 ? metrics.correct / metrics.total : 0,
      total: metrics.total,
      correct: metrics.correct,
      nestedMetrics: metrics.nestedMetrics ? Array.from(metrics.nestedMetrics.entries()).map(([path, m]) => ({
        path,
        accuracy: m.total > 0 ? m.correct / m.total : 0,
        total: m.total,
        correct: m.correct
      })).sort((a, b) => a.path.localeCompare(b.path)) : undefined
    }))
  }

  return (
    <div className="px-4 py-3 border-b border-white/10 bg-neutral-950/70">
      <div className="flex items-center gap-3 mb-3">
        <Card 
          title="Automation Rate" 
          value={percent(avgByField && !columnsAsFields ? fieldAverages.auto : totals.automationRate)} 
          hint={avgByField && !columnsAsFields ? `avg of ${perField.length} fields` : `${totals.tp}+${totals.fp} / ${totals.total}`} 
        />
        <Card 
          title="Validated Accuracy" 
          value={percent(avgByField ? fieldAverages.validated : totals.validatedAccuracy)} 
          hint={avgByField ? `avg of ${perField.length} fields` : `${totals.tp} / ${totals.tp + totals.fp}`} 
        />
        {/* Raw accuracy: average per-field when enabled; otherwise use granular weighted accuracy */}
        <Card 
          title="Raw Accuracy" 
          value={percent(avgByField ? fieldAverages.raw : metrics.fieldAccuracy)} 
          hint={avgByField ? `avg of ${perField.length} fields` : `${Math.round(metrics.fieldAccuracy * metrics.totalFields)} / ${metrics.totalFields}`} 
        />
        {/* Recall rate: accuracy ignoring empty golden values */}
        <Card 
          title="Recall Rate" 
          value={percent(avgByField ? fieldAverages.recall : totals.recallRate)} 
          hint={avgByField ? `avg of ${perField.length} fields` : `${totals.recallCorrect} / ${totals.recallTotal}`} 
        />
        <Card title="Bypass Rate" value={percent(totals.documentBypassRate)} hint={`${totals.docBypassCount} / ${totals.docTotal}`} />
        <div className="ml-auto flex items-center gap-3 text-xs text-neutral-400">
          <span>{selectedClass === 'ALL' ? 'Overall' : selectedClass.replace(/_/g, ' ')}</span>
          <div className="flex items-center gap-1">
            <button
              className={`rounded border border-white/10 px-2 py-1 ${scope === 'overall' ? 'bg-blue-600 text-white' : 'bg-neutral-900 text-neutral-200 hover:bg-neutral-800'}`}
              onClick={() => onScopeChange?.('overall')}
            >
              All Docs
            </button>
            <button
              className={`rounded border border-white/10 px-2 py-1 ${(scope === 'document') ? 'bg-blue-600 text-white' : 'bg-neutral-900 text-neutral-200 hover:bg-neutral-800'}`}
              onClick={() => onScopeChange?.('document')}
              disabled={selectedDocKey === 'ALL'}
            >
              This Doc
            </button>
          </div>
          <label className="ml-2 flex items-center gap-2">
            <input
              type="checkbox"
              className="h-3 w-3"
              checked={columnsAsFields}
              onChange={(e) => {
                setColumnsAsFields(e.target.checked)
                try { localStorage.setItem('accuracy_tool_columns_as_fields', e.target.checked ? '1' : '0') } catch {}
              }}
              title="Treat table columns as separate fields"
            />
            <span className="hidden sm:inline">Columns as fields</span>
          </label>
          <label className="ml-2 flex items-center gap-2">
            <input
              type="checkbox"
              className="h-3 w-3"
              checked={avgByField}
              onChange={(e) => {
                setAvgByField(e.target.checked)
                try { localStorage.setItem('accuracy_tool_avg_by_field', e.target.checked ? '1' : '0') } catch {}
              }}
              title="Average metrics across fields (unweighted)"
            />
            <span className="hidden sm:inline">Avg by field</span>
          </label>
          <button
            className="rounded border border-white/10 bg-neutral-900 px-2 py-1 text-xs text-neutral-200 hover:bg-neutral-800"
            onClick={() => setDetailsOpen(true)}
            title="Open detailed metrics"
          >
            Open details
          </button>
        </div>
        <button
          className="rounded border border-white/10 bg-neutral-900 px-2 py-1 text-xs text-neutral-200 hover:bg-neutral-800"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? 'Hide details' : 'Show details'}
        </button>
      </div>

      {expanded && (
        <div className="rounded border border-white/10 p-3 text-sm text-neutral-300">
          {columnsAsFields && (
            <div className="mb-2 rounded border border-blue-500/20 bg-blue-900/20 px-2 py-1 text-xs text-blue-200">
              Note: Columns-as-fields is enabled. Table-level accuracy is shown for reference but not included in totals.
            </div>
          )}
          <div className="font-medium mb-2">Field metrics (by field name)</div>
          <div className="max-h-64 overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="uppercase text-neutral-400 sticky top-0 bg-neutral-900/60">
                <tr>
                  <th className="px-2 py-1">Field</th>
                  <th className="px-2 py-1">Auto</th>
                  <th className="px-2 py-1">Validated Acc</th>
                  <th className="px-2 py-1">Raw Acc</th>
                  <th className="px-2 py-1">Recall</th>
                  <th className="px-2 py-1">TP</th>
                  <th className="px-2 py-1">FP</th>
                  <th className="px-2 py-1">FN</th>
                  <th className="px-2 py-1">TN</th>
                  <th className="px-2 py-1">Total</th>
                </tr>
              </thead>
              <tbody>
                {perField.length > 0 ? perField.map((f) => {
                  const isTable = isTableField(f.name)
                  const isList = isListField(f.name)
                  const isDict = isDictField(f.name)
                  const isExpandable = isTable || isList || isDict
                  const isExpanded = expandedFields.has(f.name)
                  const columnAccuracy = isExpanded && isTable ? getColumnAccuracy(f.name) : []
                  const listElementMetrics = isExpanded && isList ? getListElementMetrics(f.name) : []
                  const dictElementMetrics = isExpanded && isDict ? getDictElementMetrics(f.name) : []
                  
                  return (
                    <React.Fragment key={f.name}>
                      <tr className="border-t border-white/10">
                        <td className="px-2 py-1 text-neutral-200">
                          <div className="flex items-center gap-1">
                            {isExpandable && (
                              <button
                                onClick={() => toggleFieldExpansion(f.name)}
                                className="text-neutral-400 hover:text-neutral-200 transition-colors"
                              >
                                {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                              </button>
                            )}
                            <span className={isExpandable ? 'font-medium' : ''}>{f.name}</span>
                            {isTable && <span className="text-xs text-neutral-500 ml-1">(table)</span>}
                            {isList && <span className="text-xs text-neutral-500 ml-1">(list)</span>}
                            {isDict && !isTable && !isList && <span className="text-xs text-neutral-500 ml-1">(dict)</span>}
                          </div>
                        </td>
                        <td className="px-2 py-1">{percent(f.automationRate)}</td>
                        <td className="px-2 py-1">{percent(f.validatedAccuracy)}</td>
                        <td className="px-2 py-1">{percent(f.rawAccuracy)}</td>
                        <td className="px-2 py-1">{percent(f.recallRate)}</td>
                        <td className="px-2 py-1">{f.tp}</td>
                        <td className="px-2 py-1">{f.fp}</td>
                        <td className="px-2 py-1">{f.fn}</td>
                        <td className="px-2 py-1">{f.tn || 0}</td>
                        <td className="px-2 py-1">{f.total}</td>
                      </tr>
                      {isTable && isExpanded && columnAccuracy.length > 0 && (
                        <tr className="bg-neutral-900/30">
                          <td colSpan={10} className="px-2 py-2">
                            <div className="ml-4">
                              <div className="text-xs text-neutral-400 mb-3">Column-wise Accuracy:</div>
                              <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                  <thead className="uppercase text-neutral-400 bg-neutral-800/50">
                                    <tr>
                                      <th className="px-2 py-1">Column</th>
                                      <th className="px-2 py-1">Accuracy</th>
                                      <th className="px-2 py-1">Correct</th>
                                      <th className="px-2 py-1">Total</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {columnAccuracy.map(col => (
                                      <React.Fragment key={col.column}>
                                        <tr className="border-t border-white/10">
                                          <td className="px-2 py-1 text-neutral-200 font-medium">
                                            <div className="flex items-center gap-1">
                                              {col.nestedMetrics && col.nestedMetrics.length > 0 && (
                                                <button
                                                  onClick={() => toggleFieldExpansion(`${f.name}.${col.column}`)}
                                                  className="text-neutral-400 hover:text-neutral-200 transition-colors"
                                                >
                                                  {expandedFields.has(`${f.name}.${col.column}`) ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                                                </button>
                                              )}
                                              <span>{col.column}</span>
                                              {col.nestedMetrics && col.nestedMetrics.length > 0 && (
                                                <span className="text-xs text-neutral-500 ml-1">(json)</span>
                                              )}
                                            </div>
                                          </td>
                                          <td className="px-2 py-1 text-emerald-300 font-semibold">{percent(col.accuracy)}</td>
                                          <td className="px-2 py-1">{col.correct}</td>
                                          <td className="px-2 py-1">{col.total}</td>
                                        </tr>
                                        {col.nestedMetrics && col.nestedMetrics.length > 0 && expandedFields.has(`${f.name}.${col.column}`) && (
                                          col.nestedMetrics.map((nested: any) => (
                                            <tr key={`${col.column}.${nested.path}`} className="border-t border-white/5 bg-neutral-800/30">
                                              <td className="px-2 py-1 pl-8 text-neutral-300 font-mono text-xs">
                                                {col.column}.{nested.path}
                                              </td>
                                              <td className={`px-2 py-1 font-semibold ${nested.accuracy >= 0.9 ? 'text-emerald-300' : nested.accuracy >= 0.7 ? 'text-amber-300' : 'text-rose-300'}`}>
                                                {percent(nested.accuracy)}
                                              </td>
                                              <td className="px-2 py-1">{nested.correct}</td>
                                              <td className="px-2 py-1">{nested.total}</td>
                                            </tr>
                                          ))
                                        )}
                                      </React.Fragment>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                      {isList && isExpanded && listElementMetrics.length > 0 && (
                        <tr className="bg-neutral-900/30">
                          <td colSpan={10} className="px-2 py-2">
                            <div className="ml-4">
                              <div className="text-xs text-neutral-400 mb-3">Element-wise Accuracy (dot notation):</div>
                              <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                  <thead className="uppercase text-neutral-400 bg-neutral-800/50">
                                    <tr>
                                      <th className="px-2 py-1">Path</th>
                                      <th className="px-2 py-1">Accuracy</th>
                                      <th className="px-2 py-1">Correct</th>
                                      <th className="px-2 py-1">FP</th>
                                      <th className="px-2 py-1">FN</th>
                                      <th className="px-2 py-1">Total</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {listElementMetrics.map(el => (
                                      <tr key={el.path} className="border-t border-white/10">
                                        <td className="px-2 py-1 text-neutral-200 font-mono text-xs">{el.path}</td>
                                        <td className="px-2 py-1 text-cyan-300 font-semibold">{percent(el.accuracy)}</td>
                                        <td className="px-2 py-1">{el.correct}</td>
                                        <td className="px-2 py-1 text-rose-300">{el.fp}</td>
                                        <td className="px-2 py-1 text-amber-300">{el.fn}</td>
                                        <td className="px-2 py-1">{el.total}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                      {isDict && isExpanded && dictElementMetrics.length > 0 && (
                        <tr className="bg-neutral-900/30">
                          <td colSpan={10} className="px-2 py-2">
                            <div className="ml-4">
                              <div className="text-xs text-neutral-400 mb-3">Nested Path Accuracy (dot notation):</div>
                              <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                  <thead className="uppercase text-neutral-400 bg-neutral-800/50">
                                    <tr>
                                      <th className="px-2 py-1">Path</th>
                                      <th className="px-2 py-1">Status</th>
                                      <th className="px-2 py-1">Actual</th>
                                      <th className="px-2 py-1">Expected</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {dictElementMetrics.map((el: any) => (
                                      <tr key={el.path} className="border-t border-white/10">
                                        <td className="px-2 py-1 text-neutral-200 font-mono text-xs">{el.path}</td>
                                        <td className={`px-2 py-1 font-semibold ${el.isMatch ? 'text-emerald-300' : 'text-rose-300'}`}>
                                          {el.status}
                                        </td>
                                        <td className="px-2 py-1 text-neutral-300 font-mono text-xs max-w-48 truncate" title={String(el.actual ?? '')}>
                                          {el.actual === undefined ? <span className="text-neutral-500 italic">undefined</span> : String(el.actual)}
                                        </td>
                                        <td className="px-2 py-1 text-neutral-300 font-mono text-xs max-w-48 truncate" title={String(el.expected ?? '')}>
                                          {el.expected === undefined ? <span className="text-neutral-500 italic">undefined</span> : String(el.expected)}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  )
                }) : (
                  <tr>
                    <td colSpan={10} className="px-2 py-4 text-center text-neutral-500">No field metrics for this selection</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <DetailedMetricsModal 
        open={detailsOpen} 
        onClose={() => setDetailsOpen(false)} 
        perField={perField as any} 
        totals={totals}
        avgByField={avgByField}
        columnsAsFields={columnsAsFields}
        fieldAverages={fieldAverages}
        fieldAccuracy={metrics.fieldAccuracy}
        totalFields={metrics.totalFields}
      />
    </div>
  )
}

function DetailedMetricsModal({ 
  open, 
  onClose, 
  perField, 
  totals,
  avgByField,
  columnsAsFields,
  fieldAverages,
  fieldAccuracy,
  totalFields
}: { 
  open: boolean
  onClose: () => void
  perField: ReturnType<typeof computePerField>
  totals: any
  avgByField: boolean
  columnsAsFields: boolean
  fieldAverages: { auto: number; validated: number; raw: number; recall: number }
  fieldAccuracy: number
  totalFields: number
}) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="w-[80vw] max-w-7xl rounded-lg bg-neutral-900 p-4 shadow-xl ring-1 ring-white/10 max-h-[90vh] overflow-y-auto">
        <div className="mb-3 flex items-center justify-between">
          <div className="text-lg font-semibold text-white">Detailed Metrics</div>
          <button className="rounded px-2 py-1 text-sm text-neutral-300 hover:bg-white/10" onClick={onClose}>✕</button>
        </div>

        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-5">
          <Card 
            title="Automation Rate" 
            value={percent(avgByField && !columnsAsFields ? fieldAverages.auto : totals.automationRate)} 
            hint={avgByField && !columnsAsFields ? `avg of ${perField.length} fields` : `${totals.tp}+${totals.fp} / ${totals.total}`} 
          />
          <Card 
            title="Validated Accuracy" 
            value={percent(avgByField ? fieldAverages.validated : totals.validatedAccuracy)} 
            hint={avgByField ? `avg of ${perField.length} fields` : `${totals.tp} / ${totals.tp + totals.fp}`} 
          />
          <Card 
            title="Raw Accuracy" 
            value={percent(avgByField ? fieldAverages.raw : fieldAccuracy)} 
            hint={avgByField ? `avg of ${perField.length} fields` : `${Math.round(fieldAccuracy * totalFields)} / ${totalFields}`} 
          />
          <Card 
            title="Recall Rate" 
            value={percent(avgByField ? fieldAverages.recall : totals.recallRate)} 
            hint={avgByField ? `avg of ${perField.length} fields` : `${totals.recallCorrect} / ${totals.recallTotal}`} 
          />
          <Card title="Bypass Rate" value={percent(totals.documentBypassRate)} hint={`${totals.docBypassCount} / ${totals.docTotal}`} />
        </div>

        <div className="rounded border border-white/10 p-3 text-sm text-neutral-300">
          <div className="font-medium mb-2">Field metrics</div>
          <div className="max-h-[65vh] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="uppercase text-neutral-400 sticky top-0 bg-neutral-900/60">
                <tr>
                  <th className="px-2 py-1">Field</th>
                  <th className="px-2 py-1">Auto</th>
                  <th className="px-2 py-1">Validated Acc</th>
                  <th className="px-2 py-1">Raw Acc</th>
                  <th className="px-2 py-1">Recall</th>
                  <th className="px-2 py-1">TP</th>
                  <th className="px-2 py-1">FP</th>
                  <th className="px-2 py-1">FN</th>
                  <th className="px-2 py-1">TN</th>
                  <th className="px-2 py-1">Total</th>
                </tr>
              </thead>
              <tbody>
                {perField.map((f: any) => (
                  <tr key={f.name} className="border-t border-white/10">
                    <td className="px-2 py-1 text-neutral-200">{f.name}</td>
                    <td className="px-2 py-1">{percent(f.automationRate)}</td>
                    <td className="px-2 py-1">{percent(f.validatedAccuracy)}</td>
                    <td className="px-2 py-1">{percent(f.rawAccuracy)}</td>
                    <td className="px-2 py-1">{percent(f.recallRate)}</td>
                    <td className="px-2 py-1">{f.tp}</td>
                    <td className="px-2 py-1">{f.fp}</td>
                    <td className="px-2 py-1">{f.fn}</td>
                    <td className="px-2 py-1">{f.tn || 0}</td>
                    <td className="px-2 py-1">{f.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}

function Card({ title, value, hint }: { title: string; value: string; hint: string }) {
  return (
    <div className="rounded border border-white/10 bg-neutral-900 px-3 py-2">
      <div className="text-xs text-neutral-400">{title}</div>
      <div className="text-2xl font-semibold text-neutral-50">{value}</div>
      <div className="text-[10px] text-neutral-500">{hint}</div>
    </div>
  )
}

function percent(n: number) {
  return `${(n * 100).toFixed(1)}%`
}

/**
 * Check if a golden/expected value is considered "empty" for recall rate calculation.
 * Empty values are excluded from recall rate calculation.
 * 
 * A value is empty if:
 * 1. It is "" (empty string)
 * 2. It is null
 * 3. It is "No value found" (case insensitive)
 * 4. It is false (boolean or string "false")
 * 
 * For nested objects/dictionaries: only empty if ALL values in ALL key-value pairs are empty.
 * For arrays/tables: only empty if ALL elements are empty.
 */
function isGoldenValueEmpty(value: unknown): boolean {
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
  
  // Handle arrays (including tables)
  if (Array.isArray(value)) {
    if (value.length === 0) return true
    // For arrays, only empty if ALL elements are empty
    return value.every(item => isGoldenValueEmpty(item))
  }
  
  // Handle objects (nested dictionaries)
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
    if (entries.length === 0) return true
    // For objects, only empty if ALL values are empty
    return entries.every(([_, v]) => isGoldenValueEmpty(v))
  }
  
  // Numbers, booleans (except false which is handled above), etc. are not empty
  return false
}

function isTableValue(value: unknown): value is TableValue {
  if (!Array.isArray(value)) return false
  if (value.length === 0) return true // empty array is a valid table
  return value.every(item => 
    item && typeof item === 'object' && !Array.isArray(item)
  )
}

function asTable(value: unknown): TableValue | undefined {
  // Use centralized converter that handles both array-of-objects and array-of-arrays formats
  return normalizeTableFormat(value)
}

function computeTotals(rows: FieldComparison[], splits: DocumentSplit[]) {
  let total = 0
  let tp = 0, fp = 0, fn = 0, tn = 0
  let validationFailures = 0 // for automation rate = 1 - failures / total
  const docHasFailure = new Map<string, boolean>() // documentKey -> has TN/FN
  
  // Recall rate tracking: only count fields where golden/expected is non-empty
  let recallTotal = 0 // count of fields with non-empty expected values
  let recallCorrect = 0 // count of matches among non-empty expected values

  // Build validation lookup for automation rate calculation
  const validationByKey = new Map<string, boolean | undefined>()
  for (const s of splits) {
    const validations = s.validations || {}
    for (const [fname, valid] of Object.entries(validations)) {
      validationByKey.set(`${s.splitId}::${fname}`, Boolean(valid))
    }
  }

  for (const r of rows) {
    total++
    // Inline classify using validation and row status (avoids expensive lookups)
    const vKey = r.splitId ? `${r.splitId}::${r.fieldName}` : undefined
    const v = vKey ? validationByKey.get(vKey) : undefined
    const outputCorrect = r.status === 'match'
    let confusion: Confusion
    if (v === true) confusion = outputCorrect ? 'TP' : 'FP'
    else if (v === false) confusion = outputCorrect ? 'FN' : 'TN'
    else {
      const expectedExists = r.expected !== undefined && r.expected !== null
      confusion = r.status === 'match' ? (expectedExists ? 'TP' : 'TN') : (r.status === 'missing' ? 'FN' : 'FP')
    }

    switch (confusion) {
      case 'TP': tp++; break
      case 'FP': fp++; break
      case 'FN': fn++; break
      case 'TN': tn++; break
    }

    // Count validation failures for automation rate
    if (v === false) validationFailures++

    // Track document-level validation failure (TN or FN on any field)
    const docKey = r.documentKey
    if (docKey) {
      if (!docHasFailure.has(docKey)) docHasFailure.set(docKey, false)
      if (confusion === 'TN' || confusion === 'FN') docHasFailure.set(docKey, true)
    }
    
    // Recall rate: only count if expected value is non-empty
    if (!isGoldenValueEmpty(r.expected)) {
      recallTotal++
      if (r.status === 'match') {
        recallCorrect++
      }
    }
  }

  const rawAccuracy = total > 0 ? (tp + fn) / total : 0 // (TP + FN) / Total - As specified
  const validatedAccuracy = (tp + fp) > 0 ? tp / (tp + fp) : 0 // TP / (TP + FP) - Precision
  const automationRate = total > 0 ? Math.max(0, 1 - validationFailures / total) : 0 // 1 - failures/total
  const recallRate = recallTotal > 0 ? recallCorrect / recallTotal : 0 // matches / non-empty expected
  const docTotal = docHasFailure.size
  let docFails = 0
  for (const v of docHasFailure.values()) if (v) docFails++
  const docBypassCount = Math.max(0, docTotal - docFails)
  const documentBypassRate = docTotal > 0 ? docBypassCount / docTotal : 0

  return { tp, fp, fn, tn, total, rawAccuracy, validatedAccuracy, automationRate, recallRate, recallTotal, recallCorrect, documentBypassRate, docBypassCount, docTotal }
}

// Compute totals by treating each table column as a separate field
function computeTotalsColumns(rows: FieldComparison[], classify: (r: FieldComparison) => Confusion) {
  let total = 0
  let tp = 0, fp = 0, fn = 0, tn = 0
  let validationFailures = 0
  const docHasFailure = new Map<string, boolean>()
  
  // Recall rate tracking
  let recallTotal = 0
  let recallCorrect = 0

  // Get current config for rule-aware comparison
  const stringCompare = (window as any)?.accuracyToolConfig?.stringCompare
  const fieldRules = (window as any)?.accuracyToolConfig?.fieldRules

  for (const r of rows) {
    const actual = (r as any).actual
    const expected = (r as any).expected
    const aTable = asTable((actual as any)?.value ?? actual)
    const eTable = asTable((expected as any)?.value ?? expected)

    if (aTable && eTable) {
      // Align columns by union of keys
      const columns = new Set<string>()
      for (const row of aTable) Object.keys(row).forEach(k => columns.add(k))
      for (const row of eTable) Object.keys(row).forEach(k => columns.add(k))
      
      // For validation failures, we check at field level (not cell level)
      const isFieldValidationFailed = false // Table field validation would be checked here if available
      
      // Process each cell in each column individually
      for (const col of Array.from(columns)) {
        const len = Math.max(aTable.length, eTable.length)
        for (let i = 0; i < len; i++) {
          total++ // Each cell is counted separately
          const av = aTable[i]?.[col]
          const ev = eTable[i]?.[col]
          const status = compareCell(av, ev, r.fieldName, col, stringCompare, fieldRules)
          
          // Create a synthetic FieldComparison for this individual cell
          const cellComparison: FieldComparison = {
            documentKey: r.documentKey,
            splitId: r.splitId,
            fieldName: r.fieldName, // Keep original field name for validation lookup
            valueType: 'string',
            status: status,
            actual: av,
            expected: ev
          }
          
          const confusion = classify(cellComparison)
          
          switch (confusion) {
            case 'TP': tp++; break
            case 'FP': fp++; break
            case 'FN': fn++; break
            case 'TN': tn++; break
          }
          
          // Count validation failures proportionally per cell if field validation failed
          if (isFieldValidationFailed) {
            validationFailures++
          }

          // Track document-level validation failure
          const docKey = r.documentKey
          if (docKey) {
            if (!docHasFailure.has(docKey)) docHasFailure.set(docKey, false)
            if (confusion === 'TN' || confusion === 'FN') docHasFailure.set(docKey, true)
          }
          
          // Recall rate: only count if expected cell value is non-empty
          if (!isGoldenValueEmpty(ev)) {
            recallTotal++
            if (status === 'match') {
              recallCorrect++
            }
          }
        }
      }
    } else {
      // For non-table fields, use the classify function directly
      total++
      const confusion = classify(r)
      
      switch (confusion) {
        case 'TP': tp++; break
        case 'FP': fp++; break
        case 'FN': fn++; break
        case 'TN': tn++; break
      }
      
      // Handle validation failures for non-table fields (would need validation lookup)
      // For now, assume no validation failures for non-table fields in columns mode

      // Track document-level validation failure
      const docKey = r.documentKey
      if (docKey) {
        if (!docHasFailure.has(docKey)) docHasFailure.set(docKey, false)
        if (confusion === 'TN' || confusion === 'FN') docHasFailure.set(docKey, true)
      }
      
      // Recall rate: only count if expected value is non-empty
      if (!isGoldenValueEmpty(r.expected)) {
        recallTotal++
        if (r.status === 'match') {
          recallCorrect++
        }
      }
    }
  }

  const rawAccuracy = total > 0 ? (tp + fn) / total : 0 // (TP + FN) / Total - As specified
  const validatedAccuracy = (tp + fp) > 0 ? tp / (tp + fp) : 0 // TP / (TP + FP) - precision among validated
  const automationRate = total > 0 ? Math.max(0, 1 - validationFailures / total) : 0
  const recallRate = recallTotal > 0 ? recallCorrect / recallTotal : 0
  const docTotal = docHasFailure.size
  let docFails = 0
  for (const v of docHasFailure.values()) if (v) docFails++
  const docBypassCount = Math.max(0, docTotal - docFails)
  const documentBypassRate = docTotal > 0 ? docBypassCount / docTotal : 0
  return { tp, fp, fn, tn, total, rawAccuracy, validatedAccuracy, automationRate, recallRate, recallTotal, recallCorrect, documentBypassRate, docBypassCount, docTotal }
}

function computePerField(rows: FieldComparison[], splits: DocumentSplit[]) {
  // Build validation lookup
  const validationByKey = new Map<string, boolean | undefined>()
  for (const s of splits) {
    const validations = s.validations || {}
    for (const [fname, valid] of Object.entries(validations)) {
      validationByKey.set(`${s.splitId}::${fname}`, Boolean(valid))
    }
  }

  const byField = new Map<string, { total: number; tp: number; fp: number; fn: number; tn: number; failures: number; automatedAndCorrect: number; recallTotal: number; recallCorrect: number }>()
  for (const r of rows) {
    const name = r.fieldName
    const rec = byField.get(name) || { total: 0, tp: 0, fp: 0, fn: 0, tn: 0, failures: 0, automatedAndCorrect: 0, recallTotal: 0, recallCorrect: 0 }

    // Granularity-aware counting for tables and lists
    if ((r.valueType === 'table' || r.valueType === 'list') && r.diff && typeof r.diff === 'object') {
      const diff = r.diff as any
      if (diff.mode === 'row' && typeof diff.totalRows === 'number') {
        // Row mode: count rows
        const totalRows = diff.totalRows || 0
        const matchedRows = diff.matchedRows || 0
        const mismatchedRows = Math.max(0, totalRows - matchedRows)
        rec.total += totalRows
        // Validation lookup (undefined/null => treated as passed)
        const vKey = r.splitId ? `${r.splitId}::${r.fieldName}` : undefined
        const v = vKey ? validationByKey.get(vKey) : undefined
        const validationPassed = v !== false
        if (validationPassed) {
          rec.tp += matchedRows
          rec.fp += mismatchedRows
          if (matchedRows > 0) rec.automatedAndCorrect += matchedRows
        } else {
          rec.fn += matchedRows
          rec.tn += mismatchedRows
          rec.failures += totalRows
        }
        // Recall: For row mode, count non-empty expected rows
        // Since we don't have per-row expected data here, use the overall expected value
        if (!isGoldenValueEmpty(r.expected)) {
          rec.recallTotal += totalRows
          rec.recallCorrect += matchedRows
        }
      } else if (diff.mode === 'cell' && typeof diff.totalCells === 'number') {
        // Cell mode: count cells
        const totalCells = diff.totalCells || 0
        const matchingCells = diff.matchingCells || 0
        // Use FP/FN from diff if available, otherwise fallback to old calculation
        const fp = typeof diff.fp === 'number' ? diff.fp : Math.max(0, totalCells - matchingCells)
        const fn = typeof diff.fn === 'number' ? diff.fn : 0
        rec.total += totalCells
        // Validation lookup (undefined/null => treated as passed)
        const vKey = r.splitId ? `${r.splitId}::${r.fieldName}` : undefined
        const v = vKey ? validationByKey.get(vKey) : undefined
        const validationPassed = v !== false
        if (validationPassed) {
          rec.tp += matchingCells
          rec.fp += fp
          rec.fn += fn
          // Count TN as the remainder when validation passes as well
          rec.tn += Math.max(0, totalCells - matchingCells - fp - fn)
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
        // Recall: For cell mode, count non-empty expected cells
        // Use overall expected value check since we don't have cell-level expected data
        if (!isGoldenValueEmpty(r.expected)) {
          rec.recallTotal += totalCells
          rec.recallCorrect += matchingCells
        }
      } else if (diff.mode === 'whole' && typeof diff.isMatch === 'boolean') {
        // Whole mode: treat entire table as single unit
        rec.total++
        const vKey = r.splitId ? `${r.splitId}::${r.fieldName}` : undefined
        const v = vKey ? validationByKey.get(vKey) : undefined
        const validationPassed = v !== false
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
        // Recall: For whole mode, check if the expected value is non-empty
        if (!isGoldenValueEmpty(r.expected)) {
          rec.recallTotal++
          if (tableMatch) {
            rec.recallCorrect++
          }
        }
      } else if (diff.mode === 'list' && typeof diff.totalItems === 'number') {
        // List mode: count individual list elements
        const totalItems = diff.totalItems || 0
        const matchingItems = diff.matchingItems || 0
        rec.total += totalItems
        // Validation lookup (undefined/null => treated as passed)
        const vKey = r.splitId ? `${r.splitId}::${r.fieldName}` : undefined
        const v = vKey ? validationByKey.get(vKey) : undefined
        const validationPassed = v !== false
        
        // Calculate FP/FN from itemPairs if available
        let fp = 0, fn = 0
        if (diff.itemPairs && Array.isArray(diff.itemPairs)) {
          for (const pair of diff.itemPairs) {
            if (pair.status === 'missing') fn++
            else if (pair.status === 'extra' || pair.status === 'mismatch') fp++
          }
        } else {
          fp = Math.max(0, totalItems - matchingItems)
        }
        
        if (validationPassed) {
          rec.tp += matchingItems
          rec.fp += fp
          rec.fn += fn
          rec.tn += Math.max(0, totalItems - matchingItems - fp - fn)
          if (matchingItems > 0) rec.automatedAndCorrect += matchingItems
        } else {
          // When validation fails
          rec.fn += matchingItems
          rec.tn += fp + fn + Math.max(0, totalItems - matchingItems - fp - fn)
          rec.failures += totalItems
        }
        // Recall: For list mode, count items with non-empty expected values
        if (diff.itemPairs && Array.isArray(diff.itemPairs)) {
          for (const pair of diff.itemPairs) {
            if (!isGoldenValueEmpty(pair.expected)) {
              rec.recallTotal++
              if (pair.status === 'match') {
                rec.recallCorrect++
              }
            }
          }
        } else if (!isGoldenValueEmpty(r.expected)) {
          // Fallback: use overall expected value
          rec.recallTotal += totalItems
          rec.recallCorrect += matchingItems
        }
      } else if (diff.mode === 'dict' && typeof diff.totalItems === 'number') {
        // Dict mode: count individual nested dictionary paths (like reporter.name.first_name)
        const totalItems = diff.totalItems || 0
        const matchingItems = diff.matchingItems || 0
        rec.total += totalItems
        // Validation lookup (undefined/null => treated as passed)
        const vKey = r.splitId ? `${r.splitId}::${r.fieldName}` : undefined
        const v = vKey ? validationByKey.get(vKey) : undefined
        const validationPassed = v !== false
        
        // Calculate FP/FN from itemPairs if available
        let fp = 0, fn = 0
        if (diff.itemPairs && Array.isArray(diff.itemPairs)) {
          for (const pair of diff.itemPairs) {
            if (pair.status === 'missing') fn++
            else if (pair.status === 'extra' || pair.status === 'mismatch') fp++
          }
        } else {
          fp = Math.max(0, totalItems - matchingItems)
        }
        
        if (validationPassed) {
          rec.tp += matchingItems
          rec.fp += fp
          rec.fn += fn
          rec.tn += Math.max(0, totalItems - matchingItems - fp - fn)
          if (matchingItems > 0) rec.automatedAndCorrect += matchingItems
        } else {
          // When validation fails
          rec.fn += matchingItems
          rec.tn += fp + fn + Math.max(0, totalItems - matchingItems - fp - fn)
          rec.failures += totalItems
        }
        // Recall: For dict mode, count items with non-empty expected values
        if (diff.itemPairs && Array.isArray(diff.itemPairs)) {
          for (const pair of diff.itemPairs) {
            if (!isGoldenValueEmpty(pair.expected)) {
              rec.recallTotal++
              if (pair.status === 'match') {
                rec.recallCorrect++
              }
            }
          }
        } else if (!isGoldenValueEmpty(r.expected)) {
          // Fallback: use overall expected value
          rec.recallTotal += totalItems
          rec.recallCorrect += matchingItems
        }
      } else {
        // Fallback for unknown diff format - treat as single unit
        rec.total++
        const vKey = r.splitId ? `${r.splitId}::${r.fieldName}` : undefined
        const v = vKey ? validationByKey.get(vKey) : undefined
        if (v === false) rec.failures++
        const isAutomated = v === undefined || v === true
        if (isAutomated && r.status === 'match') rec.automatedAndCorrect++
        // Classification for whole table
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
        // Recall: check if expected is non-empty
        if (!isGoldenValueEmpty(r.expected)) {
          rec.recallTotal++
          if (r.status === 'match') {
            rec.recallCorrect++
          }
        }
      }
    } else {
      // Standard non-table field - count as single unit
      rec.total++

      const vKey = r.splitId ? `${r.splitId}::${r.fieldName}` : undefined
      const v = vKey ? validationByKey.get(vKey) : undefined
      if (v === false) rec.failures++
      const isAutomated = v === undefined || v === true
      if (isAutomated && r.status === 'match') rec.automatedAndCorrect++

      // Inline classification (same logic as store)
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
      // Recall: check if expected is non-empty
      if (!isGoldenValueEmpty(r.expected)) {
        rec.recallTotal++
        if (r.status === 'match') {
          rec.recallCorrect++
        }
      }
    }

    byField.set(name, rec)
  }

  return Array.from(byField.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, r]) => ({
      name,
      total: r.total,
      tp: r.tp,
      fp: r.fp,
      fn: r.fn,
      tn: r.tn,
      rawAccuracy: r.total > 0 ? (r.tp + r.fn) / r.total : 0,
      // Validated accuracy is precision among validated items: TP / (TP + FP)
      validatedAccuracy: (r.tp + r.fp) > 0 ? r.tp / (r.tp + r.fp) : 0,
      automationRate: r.total > 0 ? Math.max(0, 1 - r.failures / r.total) : 0,
      // Recall rate: matches / non-empty expected values
      recallRate: r.recallTotal > 0 ? r.recallCorrect / r.recallTotal : 0,
      recallTotal: r.recallTotal,
      recallCorrect: r.recallCorrect
    }))
}

// Per-field metrics treating columns as separate fields
function computePerFieldColumns(rows: FieldComparison[], classify?: (r: FieldComparison) => Confusion) {
  const byField = new Map<string, { total: number; tp: number; fp: number; fn: number; tn: number; recallTotal: number; recallCorrect: number }>()
  
  // Get current config for rule-aware comparison
  const stringCompare = (window as any)?.accuracyToolConfig?.stringCompare
  const fieldRules = (window as any)?.accuracyToolConfig?.fieldRules
  
  for (const r of rows) {
    const baseName = r.fieldName
    const actual = (r as any).actual
    const expected = (r as any).expected
    const aTable = asTable((actual as any)?.value ?? actual)
    const eTable = asTable((expected as any)?.value ?? expected)

    if (aTable && eTable) {
      const columns = new Set<string>()
      for (const row of aTable) Object.keys(row).forEach(k => columns.add(k))
      for (const row of eTable) Object.keys(row).forEach(k => columns.add(k))
      // Process each column
      for (const col of Array.from(columns)) {
        const name = `${baseName}.${col}`
        const rec = byField.get(name) || { total: 0, tp: 0, fp: 0, fn: 0, tn: 0, recallTotal: 0, recallCorrect: 0 }
        
        // Process each cell in this column individually  
        const len = Math.max(aTable.length, eTable.length)
        for (let i = 0; i < len; i++) {
          rec.total++ // Each cell is counted separately
          const av = aTable[i]?.[col]
          const ev = eTable[i]?.[col]
          const status = compareCell(av, ev, baseName, col, stringCompare, fieldRules)
          
          // Use classify function if available for more accurate confusion matrix
          if (classify) {
            // Create a synthetic FieldComparison for this individual cell
            const cellComparison: FieldComparison = {
              documentKey: r.documentKey,
              splitId: r.splitId,
              fieldName: baseName, // Use base field name for validation lookup
              valueType: 'string',
              status: status,
              actual: av,
              expected: ev
            }
            
            const confusion = classify(cellComparison)
            switch (confusion) {
              case 'TP': rec.tp++; break
              case 'FP': rec.fp++; break
              case 'FN': rec.fn++; break
              case 'TN': rec.tn++; break
            }
          } else {
            // Fallback to old logic
            if (status === 'match') rec.tp++
            else if (status === 'missing') rec.fn++
            else rec.fp++
          }
          
          // Recall rate: only count if expected cell value is non-empty
          if (!isGoldenValueEmpty(ev)) {
            rec.recallTotal++
            if (status === 'match') {
              rec.recallCorrect++
            }
          }
        }
        
        byField.set(name, rec)
      }
    } else {
      const name = baseName
      const rec = byField.get(name) || { total: 0, tp: 0, fp: 0, fn: 0, tn: 0, recallTotal: 0, recallCorrect: 0 }
      rec.total++
      
      // Use classify function if available, otherwise fall back to status-based logic
      if (classify) {
        const confusion = classify(r)
        switch (confusion) {
          case 'TP': rec.tp++; break
          case 'FP': rec.fp++; break
          case 'FN': rec.fn++; break
          case 'TN': rec.tn++; break
        }
      } else {
        // Fallback to old logic
        if (r.status === 'match') rec.tp++
        else if (r.status === 'missing') rec.fn++
        else rec.fp++
      }
      
      // Recall rate: only count if expected value is non-empty
      if (!isGoldenValueEmpty(r.expected)) {
        rec.recallTotal++
        if (r.status === 'match') {
          rec.recallCorrect++
        }
      }
      byField.set(name, rec)
    }
  }

  return Array.from(byField.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, r]) => ({
      name,
      total: r.total,
      tp: r.tp,
      fp: r.fp,
      fn: r.fn,
      tn: r.tn,
      rawAccuracy: r.total > 0 ? (r.tp + r.fn) / r.total : 0,
      validatedAccuracy: (r.tp + r.fp) > 0 ? r.tp / (r.tp + r.fp) : 0,
      automationRate: 1,
      recallRate: r.recallTotal > 0 ? r.recallCorrect / r.recallTotal : 0,
      recallTotal: r.recallTotal,
      recallCorrect: r.recallCorrect
    }))
}


