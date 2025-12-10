import { useMemo, useState } from 'react'
import type { TableValue, TableCompareMode, RowMatchConfig, TableComparisonResult, StringCompareConfig, FieldRule } from '@/lib/types'
import { compareTables, compareTablesWhole, compareTablesCell } from '@/lib/tableCompare'

type Props = {
  open: boolean
  onClose: () => void
  actual?: TableValue
  expected?: TableValue
  fieldName?: string
  defaultMode?: TableCompareMode
  defaultConfig?: RowMatchConfig
  stringCompare?: StringCompareConfig
  fieldRules?: FieldRule[]
}

export function TableCompareDialog({ open, onClose, actual, expected, fieldName, defaultMode = 'cell', defaultConfig = { strategy: 'auto', similarityThreshold: 0.8 }, stringCompare, fieldRules }: Props) {
  const [mode, setMode] = useState<TableCompareMode>(defaultMode)
  const [strategy, setStrategy] = useState<RowMatchConfig['strategy']>(defaultConfig.strategy || 'auto')
  const [keyColumnsText, setKeyColumnsText] = useState((defaultConfig.keyColumns || []).join(','))
  const [simColumnsText, setSimColumnsText] = useState((defaultConfig.similarityColumns || []).join(','))
  const [threshold, setThreshold] = useState(defaultConfig.similarityThreshold ?? 0.8)

  // Sync state with defaults when opened
  // (Allows global settings to prefill the dialog every time)
  if (open && mode !== defaultMode && !actual && !expected) {
    setMode(defaultMode)
  }

  const config: RowMatchConfig = useMemo(() => ({
    strategy,
    keyColumns: keyColumnsText.split(',').map(s => s.trim()).filter(Boolean),
    similarityColumns: simColumnsText.split(',').map(s => s.trim()).filter(Boolean),
    similarityThreshold: threshold
  }), [strategy, keyColumnsText, simColumnsText, threshold])

  const result: TableComparisonResult | undefined = useMemo(() => {
    if (!open) return undefined
    if (!actual || !expected) return undefined
    return compareTables(actual, expected, mode, config, { fieldName, stringCfg: stringCompare, fieldRules })
  }, [open, actual, expected, mode, config, fieldName, stringCompare, fieldRules])

  // Calculate specific accuracy metrics based on mode
  const accuracyMetrics = useMemo(() => {
    if (!actual || !expected) return null
    
    switch (mode) {
      case 'whole': {
        const wholeResult = compareTablesWhole(actual, expected)
        return {
          type: 'whole' as const,
          accuracy: wholeResult.accuracy,
          isMatch: wholeResult.isMatch
        }
      }
      case 'cell': {
        const cellResult = compareTablesCell(actual, expected, config, { fieldName, stringCfg: stringCompare, fieldRules })
        return {
          type: 'cell' as const,
          accuracy: cellResult.accuracy,
          totalCells: cellResult.totalCells,
          matchingCells: cellResult.matchingCells,
          columnMetrics: cellResult.columnMetrics
        }
      }
      case 'row': {
        // For row mode, overall accuracy should be by rows (all cells correct)
        // Use the already computed "result" which includes rowsMatched = rows with all cells matched
        if (!result) return null
        const rowsTotal = result.summary.rowsTotal
        const rowsMatchedAllCells = result.summary.rowsMatched
        const pairRate = rowsTotal > 0 ? (result.rowPairs.length / rowsTotal) : 0
        return {
          type: 'row' as const,
          accuracy: rowsTotal > 0 ? rowsMatchedAllCells / rowsTotal : 1,
          matchedRows: rowsMatchedAllCells,
          totalRows: rowsTotal,
          rowAccuracy: pairRate
        }
      }
      default:
        return null
    }
  }, [actual, expected, mode, config, result, fieldName, stringCompare, fieldRules])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div className="w-[98vw] max-w-[98vw] h-[95vh] max-h-[95vh] rounded-md border border-white/10 bg-neutral-950 shadow-2xl flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-5 pb-3 border-b border-white/10">
          <div className="text-xl font-semibold">Table Comparison</div>
          <button className="rounded border border-white/10 bg-neutral-900 px-3 py-1 text-neutral-200 hover:bg-neutral-800 transition-colors" onClick={onClose}>✕</button>
        </div>
        <div className="flex-1 overflow-hidden p-5 pt-3 flex flex-col">

        <div className="mb-3 grid grid-cols-1 gap-2 md:grid-cols-4">
          <div className="flex items-center gap-2">
            <label className="text-sm text-neutral-300">Mode</label>
            <select className="rounded border border-white/10 bg-neutral-900 px-2 py-1 text-sm text-neutral-200" value={mode} onChange={(e) => setMode(e.target.value as any)}>
              <option value="whole">Whole table</option>
              <option value="cell">Cell-by-cell</option>
              <option value="row">Row-by-row match</option>
            </select>
          </div>

          {mode === 'cell' && (
            <>
              <div className="flex items-center gap-2">
                <label className="text-sm text-neutral-300">Strategy</label>
                <select className="rounded border border-white/10 bg-neutral-900 px-2 py-1 text-sm text-neutral-200" value={strategy} onChange={(e) => setStrategy(e.target.value as any)}>
                  <option value="key">Key</option>
                  <option value="auto">Auto</option>
                  <option value="similarity">Similarity</option>
                </select>
              </div>
              {strategy === 'key' && (
                <div className="flex items-center gap-2">
                  <label className="text-sm text-neutral-300">Key columns</label>
                  <input className="flex-1 rounded border border-white/10 bg-neutral-900 px-2 py-1 text-sm text-neutral-200" placeholder="id,name" value={keyColumnsText} onChange={(e) => setKeyColumnsText(e.target.value)} />
                </div>
              )}
              {strategy !== 'key' && (
                <>
                  <div className="flex items-center gap-2">
                    <label className="text-sm text-neutral-300">Similarity cols</label>
                    <input className="flex-1 rounded border border-white/10 bg-neutral-900 px-2 py-1 text-sm text-neutral-200" placeholder="(blank=all) id,name" value={simColumnsText} onChange={(e) => setSimColumnsText(e.target.value)} />
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-sm text-neutral-300">Row match threshold</label>
                    <input type="number" step="0.05" min="0" max="1" className="w-24 rounded border border-white/10 bg-neutral-900 px-2 py-1 text-sm text-neutral-200" value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
                  </div>
                </>
              )}
            </>
          )}

          {mode === 'row' && (
            <>
              <div className="flex items-center gap-2">
                <label className="text-sm text-neutral-300">Strategy</label>
                <select className="rounded border border-white/10 bg-neutral-900 px-2 py-1 text-sm text-neutral-200" value={strategy} onChange={(e) => setStrategy(e.target.value as any)}>
                  <option value="key">Key</option>
                  <option value="auto">Auto</option>
                  <option value="similarity">Similarity</option>
                </select>
              </div>

              {strategy === 'key' && (
                <div className="flex items-center gap-2">
                  <label className="text-sm text-neutral-300">Key columns</label>
                  <input className="flex-1 rounded border border-white/10 bg-neutral-900 px-2 py-1 text-sm text-neutral-200" placeholder="id,name" value={keyColumnsText} onChange={(e) => setKeyColumnsText(e.target.value)} />
                </div>
              )}
              {strategy !== 'key' && (
                <div className="flex items-center gap-2">
                  <label className="text-sm text-neutral-300">Similarity cols</label>
                  <input className="flex-1 rounded border border-white/10 bg-neutral-900 px-2 py-1 text-sm text-neutral-200" placeholder="(blank=all) id,name" value={simColumnsText} onChange={(e) => setSimColumnsText(e.target.value)} />
                </div>
              )}
              {strategy !== 'key' && (
                <div className="flex items-center gap-2">
                  <label className="text-sm text-neutral-300">Threshold</label>
                  <input type="number" step="0.05" min="0" max="1" className="w-24 rounded border border-white/10 bg-neutral-900 px-2 py-1 text-sm text-neutral-200" value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
                </div>
              )}
            </>
          )}
        </div>

        {/* Accuracy Summary */}
        {accuracyMetrics && (
          <div className="mb-4 rounded border border-white/10 bg-neutral-900/30 p-3">
            <div className="mb-2 text-sm font-medium text-neutral-200">Accuracy Summary</div>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <div className="rounded bg-neutral-800/50 p-2 text-center">
                <div className="text-lg font-semibold text-emerald-300">{(accuracyMetrics.accuracy * 100).toFixed(1)}%</div>
                <div className="text-xs text-neutral-400">Overall Accuracy</div>
              </div>
              
              {accuracyMetrics.type === 'whole' && (
                <div className="rounded bg-neutral-800/50 p-2 text-center">
                  <div className="text-lg font-semibold text-neutral-200">{accuracyMetrics.isMatch ? 'Yes' : 'No'}</div>
                  <div className="text-xs text-neutral-400">Tables Match</div>
                </div>
              )}
              
              {accuracyMetrics.type === 'cell' && (
                <>
                  <div className="rounded bg-neutral-800/50 p-2 text-center">
                    <div className="text-lg font-semibold text-neutral-200">{accuracyMetrics.matchingCells}/{accuracyMetrics.totalCells}</div>
                    <div className="text-xs text-neutral-400">Matching Cells</div>
                  </div>
                  <div className="rounded bg-neutral-800/50 p-2 text-center">
                    <div className="text-lg font-semibold text-neutral-200">{accuracyMetrics.columnMetrics.length}</div>
                    <div className="text-xs text-neutral-400">Columns</div>
                  </div>
                </>
              )}
              
              {accuracyMetrics.type === 'row' && (
                <>
                  <div className="rounded bg-neutral-800/50 p-2 text-center">
                    <div className="text-lg font-semibold text-neutral-200">{accuracyMetrics.matchedRows}/{accuracyMetrics.totalRows}</div>
                    <div className="text-xs text-neutral-400">Matched Rows</div>
                  </div>
                  <div className="rounded bg-neutral-800/50 p-2 text-center">
                    <div className="text-lg font-semibold text-emerald-300">{(accuracyMetrics.rowAccuracy * 100).toFixed(1)}%</div>
                    <div className="text-xs text-neutral-400">Row Match Rate</div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Column-wise Accuracy (for cell and row modes) */}
        {accuracyMetrics && (accuracyMetrics.type === 'cell' || (accuracyMetrics.type === 'row' && result)) && (
          <div className="mb-4 rounded border border-white/10 bg-neutral-900/30 p-3">
            <div className="mb-2 text-sm font-medium text-neutral-200">Column-wise Accuracy</div>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-6">
              {accuracyMetrics.type === 'cell' 
                ? accuracyMetrics.columnMetrics.map(col => (
                    <div key={col.column} className="rounded bg-neutral-800/50 p-2 text-center">
                      <div className="text-sm font-semibold text-emerald-300">{(col.accuracy * 100).toFixed(1)}%</div>
                      <div className="text-xs text-neutral-400 truncate" title={col.column}>{col.column}</div>
                      <div className="text-xs text-neutral-500">{col.correct}/{col.total}</div>
                    </div>
                  ))
                : result && Object.entries(result.columnMetrics).map(([col, metrics]) => {
                    const accuracy = (metrics as any).total > 0 ? (metrics as any).correct / (metrics as any).total : 0
                    return (
                      <div key={col} className="rounded bg-neutral-800/50 p-2 text-center">
                        <div className="text-sm font-semibold text-emerald-300">{(accuracy * 100).toFixed(1)}%</div>
                        <div className="text-xs text-neutral-400 truncate" title={col}>{col}</div>
                        <div className="text-xs text-neutral-500">{(metrics as any).correct}/{(metrics as any).total}</div>
                      </div>
                    )
                  })
              }
            </div>
          </div>
        )}

        {result && (
          <div className="rounded border border-white/10 flex-1 min-h-0 flex flex-col">
            <div className="bg-neutral-900/60 p-3 text-sm text-neutral-300">
              <div className="text-sm font-medium text-neutral-200 mb-1">Detailed Comparison</div>
              <div className="text-xs text-neutral-400">Mode: {result.mode} | Rows: {result.summary.rowsMatched}/{result.summary.rowsTotal} | Columns: {result.columns.length}</div>
            </div>
            <div className="flex-1 overflow-auto p-2 text-sm">
              <table className="w-full text-left">
                <thead className="sticky top-0 bg-neutral-900/60 text-xs uppercase text-neutral-400">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">Matched</th>
                    {result.columns.map(c => (<th key={c} className="px-3 py-2">{c}</th>))}
                  </tr>
                </thead>
                <tbody>
                  {result.rowPairs.map((p, idx) => (
                    <tr key={idx} className="border-t border-white/10 align-top">
                      <td className="px-3 py-2 text-neutral-400 whitespace-nowrap">{idx + 1}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{p.cells.every(c => c.status === 'match') ? '✓' : '•'}</td>
                      {result.columns.map(c => {
                        const st = p.cells.find(x => x.column === c)?.status
                        const cls = st === 'match' ? 'text-emerald-300' : st === 'missing' ? 'text-amber-300' : st === 'extra' ? 'text-rose-300' : 'text-rose-300'
                        const a = p.actual?.[c]
                        const e = p.expected?.[c]
                        return (
                          <td key={c} className={`px-3 py-2 ${cls}`}>
                            <div className="space-y-1">
                              <div className="rounded bg-neutral-900/70 px-2 py-1">
                                <span className="text-xs text-neutral-400 mr-1">A</span>
                                <span className="break-words">{String(a ?? '')}</span>
                              </div>
                              <div className="rounded bg-neutral-900/70 px-2 py-1">
                                <span className="text-xs text-neutral-400 mr-1">E</span>
                                <span className="break-words">{String(e ?? '')}</span>
                              </div>
                            </div>
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  )
}


