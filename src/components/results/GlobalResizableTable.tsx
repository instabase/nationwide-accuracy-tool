import type { FieldComparison, Confusion, StringCompareConfig, FieldRule } from '@/lib/types'
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from '@/components/ui/resizable'
import { useState } from 'react'
import { TableCompareDialog } from './TableCompareDialog'
import { compareCell as libCompareCell } from '@/lib/tableCompare'
import { normalizeTableFormat } from '@/lib/tableFormatConverter'
import { useConfig } from '@/store/config'

interface Props {
  rows: FieldComparison[]
  classify: (r: FieldComparison) => Confusion
}

export function GlobalResizableTable({ rows, classify }: Props) {
  // Global column sizes that apply to all rows
  const [columnSizes, setColumnSizes] = useState([20, 35, 35, 10])
  const [compareOpen, setCompareOpen] = useState(false)
  const [compareActual, setCompareActual] = useState<any[] | undefined>(undefined)
  const [compareExpected, setCompareExpected] = useState<any[] | undefined>(undefined)
  const [compareFieldName, setCompareFieldName] = useState<string | undefined>(undefined)
  // Table-level filters
  const [columnFilter, setColumnFilter] = useState<string>("")
  const [mismatchOnly, setMismatchOnly] = useState<boolean>(false)
  const { config } = useConfig(); void config

  function asTable(v: unknown): any[] | undefined {
    // Use centralized converter that handles both array-of-objects and array-of-arrays formats
    return normalizeTableFormat(v)
  }
  function tryOpenCompare(r: FieldComparison) {
    const a = asTable(r.actual)
    const e = asTable(r.expected)
    if (!a && !e) return
    setCompareActual(a || [])
    setCompareExpected(e || [])
    setCompareFieldName(r.fieldName)
    setCompareOpen(true)
  }

  return (
    <div className="h-full overflow-hidden rounded-md border border-white/10">
      <div className="h-full flex flex-col">
        {/* Header - controls column widths for entire table */}
        <div className="sticky top-0 bg-neutral-900/60 text-xs uppercase text-neutral-400 border-b border-white/10">
          <ResizablePanelGroup 
            direction="horizontal" 
            className="h-10"
            onLayout={(sizes) => {
              setColumnSizes(sizes)
            }}
          >
            <ResizablePanel defaultSize={columnSizes[0]} minSize={10}>
              <div className="px-3 py-2 h-full flex items-center">Field</div>
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize={columnSizes[1]} minSize={15}>
              <div className="px-3 py-2 h-full flex items-center">Actual Data</div>
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize={columnSizes[2]} minSize={15}>
              <div className="px-3 py-2 h-full flex items-center">Ground Truth</div>
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize={columnSizes[3]} minSize={8}>
              <div className="px-3 py-2 h-full flex items-center">Status</div>
            </ResizablePanel>
          </ResizablePanelGroup>
        </div>

        {/* Table-level filters */}
        <div className="flex items-center gap-3 px-3 py-2 border-b border-white/10 bg-neutral-900/40 text-xs">
          <input
            value={columnFilter}
            onChange={(e) => setColumnFilter(e.target.value)}
            placeholder="Filter columns..."
            className="w-56 rounded border border-white/10 bg-neutral-900 px-2 py-1 text-neutral-200 placeholder:text-neutral-500 focus:outline-none focus:ring-1 focus:ring-white/20"
          />
          <label className="inline-flex items-center gap-2 select-none text-neutral-300">
            <input
              type="checkbox"
              checked={mismatchOnly}
              onChange={(e) => setMismatchOnly(e.target.checked)}
              className="h-3.5 w-3.5"
            />
            Show mismatch columns only
          </label>
        </div>

        {/* Body - uses CSS Grid to match header exactly */}
        <div className="flex-1 overflow-auto">
          {rows.map((r, idx) => (
            <div 
              key={idx} 
              className="border-t border-white/10 text-sm text-neutral-200 min-h-12 grid"
              style={{ 
                gridTemplateColumns: `${columnSizes[0]}% ${columnSizes[1]}% ${columnSizes[2]}% ${columnSizes[3]}%` 
              }}
            >
              <div className="px-3 py-2 font-medium text-neutral-300 break-words flex items-start border-r border-white/10">
                <div className="flex items-center gap-2">
                  <span>{r.fieldName}</span>
                  {(() => {
                    const can = !!asTable(r.actual) || !!asTable(r.expected)
                    return can ? (
                      <button
                        className="rounded border border-white/10 bg-neutral-900 px-2 py-0.5 text-xs text-neutral-200 hover:bg-neutral-800"
                        onClick={() => tryOpenCompare(r)}
                        title="Compare as table"
                      >
                        Compare
                      </button>
                    ) : null
                  })()}
                </div>
              </div>
              <div className="px-3 py-2 break-words border-r border-white/10">
                {renderValue(r.actual, r.expected, 'actual', columnFilter, mismatchOnly, r.fieldName, r.diff)}
              </div>
              <div className="px-3 py-2 break-words border-r border-white/10">
                {r.expected !== undefined ? (
                  renderValue(r.expected, r.actual, 'expected', columnFilter, mismatchOnly, r.fieldName, r.diff)
                ) : (
                  <span className="text-neutral-500 italic">No golden</span>
                )}
              </div>
              <div className="px-3 py-2 flex items-start">
                <span className={confusionClass(classify(r))}>{classify(r)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      <TableCompareDialog 
        open={compareOpen} 
        onClose={() => {
          setCompareOpen(false)
          setCompareFieldName(undefined)
        }} 
        actual={compareActual} 
        expected={compareExpected}
        fieldName={compareFieldName}
        defaultMode={(window as any)?.accuracyToolConfig?.tableCompareMode || 'cell'}
        defaultConfig={(window as any)?.accuracyToolConfig?.tableCompareConfig || { strategy: 'auto', similarityThreshold: 0.8 }}
        stringCompare={(window as any)?.accuracyToolConfig?.stringCompare}
        fieldRules={(window as any)?.accuracyToolConfig?.fieldRules}
      />
    </div>
  )
}

function renderValue(v: unknown, compareValue?: unknown, _type?: 'actual' | 'expected', columnFilter?: string, mismatchOnly?: boolean, fieldName?: string, diff?: any) {
  if (v === undefined || v === null) return <span className="text-neutral-500">null</span>
  
  // Try to parse as JSON if it's a string
  let parsed = v
  if (typeof v === 'string') {
    try {
      parsed = JSON.parse(v)
    } catch {
      // If parsing fails, keep the original string
    }
  }

  // Parse compare value for highlighting
  let parsedCompare = compareValue
  if (typeof compareValue === 'string') {
    try {
      parsedCompare = JSON.parse(compareValue)
    } catch {
      // If parsing fails, keep the original string
    }
  }
  
  // Check if it's an array of objects (table-like data)
  if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === 'object' && parsed[0] !== null) {
    const stringCfg: StringCompareConfig | undefined = (window as any)?.accuracyToolConfig?.stringCompare || undefined
    const fieldRules: FieldRule[] | undefined = (window as any)?.accuracyToolConfig?.fieldRules || undefined
    let headers = Object.keys(parsed[0])
    const compareTable = Array.isArray(parsedCompare) && parsedCompare.length > 0 && typeof parsedCompare[0] === 'object' ? parsedCompare : null

    // When diff is provided, reorder both sides by rowPairs so indices align across A/E
    let reorderedInfo: { enabled: boolean } = { enabled: false }
    let rowsToRender: any[] = parsed
    let rowNumbers: Array<string> = []
    let pairedActualRows: any[] | null = null
    let pairedExpectedRows: any[] | null = null
    if (diff && Array.isArray(diff.rowPairs) && diff.rowPairs.length > 0) {
      reorderedInfo.enabled = true
      pairedActualRows = diff.rowPairs.map((p: any) => p.actual)
      pairedExpectedRows = diff.rowPairs.map((p: any) => p.expected)
      const unmatchedA = Array.isArray(diff.unmatchedActual) ? diff.unmatchedActual : []
      const unmatchedE = Array.isArray(diff.unmatchedExpected) ? diff.unmatchedExpected : []
      const pairedA: any[] = pairedActualRows || []
      const pairedE: any[] = pairedExpectedRows || []
      if (_type === 'actual') {
        rowsToRender = [...pairedA, ...unmatchedA]
      } else if (_type === 'expected') {
        rowsToRender = [...pairedE, ...unmatchedE]
      }
      // Row numbers are simple 1-based without prefix
      for (let i = 0; i < rowsToRender.length; i++) rowNumbers.push(String(i + 1))
    } else {
      for (let i = 0; i < parsed.length; i++) rowNumbers.push(String(i + 1))
    }

    // Apply column name filter
    if (columnFilter && columnFilter.trim().length > 0) {
      const q = columnFilter.toLowerCase()
      headers = headers.filter(h => h.toLowerCase().includes(q))
    }
    
    return (
      <div className="w-full overflow-auto">
        {reorderedInfo.enabled && (
          <div className="mb-1 inline-flex items-center gap-2 text-[10px] text-blue-200 bg-blue-900/30 border border-blue-500/30 rounded px-2 py-0.5" title="Golden rows reordered to match actual pairs. Row numbers indicate original indices.">Reordered</div>
        )}
        <table className="w-full text-xs border border-neutral-600 rounded">
          <thead className="bg-neutral-700">
            <tr>
              <th className="px-2 py-1 text-left border-r border-neutral-600 whitespace-nowrap w-[56px]">Row</th>
              {headers.map((h, i) => (
                <th key={i} className="px-2 py-1 text-left border-r border-neutral-600 last:border-r-0 whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(rowsToRender || parsed).map((row: any, i: number) => (
              <tr key={i} className="border-t border-neutral-600">
                <td className="px-2 py-1 border-r border-neutral-600 text-neutral-400">{rowNumbers[i]}</td>
                {headers.map((h, j) => {
                  const cellValue = row[h]
                  // If rowPairs are used, align A/E by position within pairs; otherwise index
                  let compareRowRef: any = null
                  if (diff && Array.isArray(diff.rowPairs) && diff.rowPairs.length > 0 && Array.isArray(compareTable)) {
                    if (_type === 'expected') {
                      // expected row i compares with actual paired row i when within pairs
                      if (pairedActualRows && i < pairedActualRows.length) compareRowRef = pairedActualRows[i]
                    } else {
                      if (pairedExpectedRows && i < pairedExpectedRows.length) compareRowRef = pairedExpectedRows[i]
                    }
                  }
                  if (!compareRowRef && Array.isArray(compareTable)) compareRowRef = compareTable[i] || null
                  const compareCellValue = compareRowRef ? compareRowRef[h] : null
                  // For expected column, we need to swap the comparison to maintain actual vs expected order
                  const status = compareCellValue !== null ? 
                    (_type === 'expected' ? 
                      libCompareCell(compareCellValue, cellValue, fieldName || '', h, stringCfg, fieldRules) :
                      libCompareCell(cellValue, compareCellValue, fieldName || '', h, stringCfg, fieldRules)
                    ) : 'mismatch'
                  const isMatch = status === 'match'
                  
                  const cellClass = compareCellValue !== null && !isMatch 
                    ? 'bg-rose-900/30 border-rose-500/50' 
                    : ''
                  // Skip matched cells when mismatchOnly is on (keeps structure by skipping cell render)
                  if (mismatchOnly && (compareCellValue !== null) && isMatch) {
                    return null
                  }
                  
                  return (
                    <td key={j} className={`px-2 py-1 border-r border-neutral-600 last:border-r-0 break-words ${cellClass}`}>
                      {String(cellValue ?? '')}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }
  
  // Check if it's a single object (show as key-value table)
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const entries = Object.entries(parsed)
    const compareObj = parsedCompare && typeof parsedCompare === 'object' && !Array.isArray(parsedCompare) ? parsedCompare : null
    
    return (
      <div className="w-full overflow-auto">
        <table className="w-full text-xs border border-neutral-600 rounded">
          <thead className="bg-neutral-700">
            <tr>
              <th className="px-2 py-1 text-left border-r border-neutral-600 w-1/3">Key</th>
              <th className="px-2 py-1 text-left w-2/3">Value</th>
            </tr>
          </thead>
          <tbody>
            {entries.map(([key, value], i) => {
              const cellValue = String(value || '')
              const compareCellValue = compareObj ? String((compareObj as any)[key] || '') : null
              const isMatch = compareCellValue !== null && cellValue === compareCellValue
              const cellClass = compareCellValue !== null && !isMatch 
                ? 'bg-rose-900/30 border-rose-500/50' 
                : ''
              
              return (
                <tr key={i} className="border-t border-neutral-600">
                  <td className="px-2 py-1 border-r border-neutral-600 font-medium break-words">{key}</td>
                  <td className={`px-2 py-1 break-words ${cellClass}`}>{cellValue}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    )
  }
  
  // For simple values
  if (typeof parsed === 'string' || typeof parsed === 'number' || typeof parsed === 'boolean') {
    return <code className="rounded bg-neutral-800 px-1 py-0.5 text-neutral-100">{String(parsed)}</code>
  }
  
  // Fallback: stringify complex objects
  return <code className="rounded bg-neutral-800 px-1 py-0.5 text-neutral-100">{JSON.stringify(parsed)}</code>
}

function confusionClass(c: Confusion): string {
  switch (c) {
    case 'TP': return 'inline-flex items-center rounded bg-emerald-900/50 px-1 py-0.5 text-xs text-emerald-200'
    case 'TN': return 'inline-flex items-center rounded bg-blue-900/50 px-1 py-0.5 text-xs text-blue-200'
    case 'FP': return 'inline-flex items-center rounded bg-rose-900/50 px-1 py-0.5 text-xs text-rose-200'
    case 'FN': return 'inline-flex items-center rounded bg-amber-900/50 px-1 py-0.5 text-xs text-amber-200'
    default: return 'inline-flex items-center rounded bg-neutral-700 px-1 py-0.5 text-xs text-neutral-300'
  }
}
