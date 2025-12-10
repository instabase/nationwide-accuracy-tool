import { useState, useEffect } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../ui/dialog'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Label } from '../ui/label'
import type { TableCompareMode, RowMatchConfig } from '@/lib/types'

type Props = {
  open: boolean
  onClose: () => void
  mode: TableCompareMode
  config: RowMatchConfig
  granularity?: 'field' | 'auto'
  onSave: (mode: TableCompareMode, config: RowMatchConfig, granularity: 'field' | 'auto') => void
}

export function TableCompareSettingsModal({ open, onClose, mode, config, granularity = 'auto', onSave }: Props) {
  const [localMode, setLocalMode] = useState<TableCompareMode>(mode)
  const [localConfig, setLocalConfig] = useState<RowMatchConfig>(config)
  const [localGranularity, setLocalGranularity] = useState<'field' | 'auto'>(granularity)

  useEffect(() => {
    if (open) {
      setLocalMode(mode)
      setLocalConfig(config)
      setLocalGranularity(granularity)
    }
  }, [open, mode, config, granularity])

  const handleSave = () => {
    onSave(localMode, localConfig, localGranularity)
    onClose()
  }

  const updateConfig = (updates: Partial<RowMatchConfig>) => {
    setLocalConfig(prev => ({ ...prev, ...updates }))
  }

  if (!open) return null

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto border border-white/10 bg-neutral-950 text-neutral-200">
        <DialogHeader>
          <DialogTitle className="text-neutral-100">Table Comparison Settings</DialogTitle>
        </DialogHeader>

        <div className="space-y-6">
          <div>
            <h3 className="text-lg font-medium text-neutral-200 mb-3">Comparison Mode</h3>
            <p className="text-sm text-neutral-400 mb-4">
              Choose how table fields should be compared across all documents. This setting persists across refreshes.
            </p>
            
            <div className="space-y-3">
              <div className="flex items-center space-x-3">
                <input
                  type="radio"
                  id="mode-whole"
                  name="mode"
                  value="whole"
                  checked={localMode === 'whole'}
                  onChange={(e) => setLocalMode(e.target.value as TableCompareMode)}
                  className="w-4 h-4 text-blue-600 bg-neutral-900 border-neutral-600 focus:ring-blue-500"
                />
                <div>
                  <Label htmlFor="mode-whole" className="text-sm font-medium text-neutral-200">
                    Whole Table
                  </Label>
                  <p className="text-xs text-neutral-500">
                    Tables must be identical (100% or 0% accuracy)
                  </p>
                </div>
              </div>

              <div className="flex items-center space-x-3">
                <input
                  type="radio"
                  id="mode-cell"
                  name="mode"
                  value="cell"
                  checked={localMode === 'cell'}
                  onChange={(e) => setLocalMode(e.target.value as TableCompareMode)}
                  className="w-4 h-4 text-blue-600 bg-neutral-900 border-neutral-600 focus:ring-blue-500"
                />
                <div>
                  <Label htmlFor="mode-cell" className="text-sm font-medium text-neutral-200">
                    Cell-by-Cell
                  </Label>
                  <p className="text-xs text-neutral-500">
                    Compare each cell individually (granular accuracy)
                  </p>
                </div>
              </div>

              <div className="flex items-center space-x-3">
                <input
                  type="radio"
                  id="mode-row"
                  name="mode"
                  value="row"
                  checked={localMode === 'row'}
                  onChange={(e) => setLocalMode(e.target.value as TableCompareMode)}
                  className="w-4 h-4 text-blue-600 bg-neutral-900 border-neutral-600 focus:ring-blue-500"
                />
                <div>
                  <Label htmlFor="mode-row" className="text-sm font-medium text-neutral-200">
                    Row-by-Row Matching
                  </Label>
                  <p className="text-xs text-neutral-500">
                    Smart row matching with configurable strategy
                  </p>
                </div>
              </div>
            </div>
          </div>

          {(localMode === 'row' || localMode === 'cell') && (
            <div>
              <h3 className="text-lg font-medium text-neutral-200 mb-3">
                {localMode === 'cell' ? 'Row Matching (used in Cell mode before per-cell compare)' : 'Row Matching Configuration'}
              </h3>
              
              <div className="space-y-4">
                <div>
                  <Label htmlFor="strategy" className="text-sm font-medium text-neutral-200">
                    Matching Strategy
                  </Label>
                  <select
                    id="strategy"
                    value={localConfig.strategy}
                    onChange={(e) => updateConfig({ strategy: e.target.value as any })}
                    className="mt-1 block w-full rounded border border-white/10 bg-neutral-900 px-3 py-2 text-sm text-neutral-200"
                  >
                    <option value="key">Key-based (exact match on specified columns)</option>
                    <option value="auto">Auto (similarity-based fallback)</option>
                    <option value="similarity">Similarity-based</option>
                  </select>
                </div>

                {localConfig.strategy === 'key' && (
                  <div>
                    <Label htmlFor="keyColumns" className="text-sm font-medium text-neutral-200">
                      Key Columns
                    </Label>
                    <Input
                      id="keyColumns"
                      placeholder="e.g., id,name"
                      value={localConfig.keyColumns?.join(',') || ''}
                      onChange={(e) => updateConfig({ 
                        keyColumns: e.target.value.split(',').map(s => s.trim()).filter(Boolean) 
                      })}
                      className="mt-1 bg-neutral-900 text-neutral-100 border border-white/10"
                    />
                    <p className="text-xs text-neutral-500 mt-1">
                      Comma-separated list of column names to use as unique keys
                    </p>
                  </div>
                )}

                {localConfig.strategy !== 'key' && (
                  <>
                    <div>
                      <Label htmlFor="simColumns" className="text-sm font-medium text-neutral-200">
                        Similarity Columns
                      </Label>
                      <Input
                        id="simColumns"
                        placeholder="(blank for all columns)"
                        value={localConfig.similarityColumns?.join(',') || ''}
                        onChange={(e) => updateConfig({ 
                          similarityColumns: e.target.value.split(',').map(s => s.trim()).filter(Boolean) 
                        })}
                        className="mt-1 bg-neutral-900 text-neutral-100 border border-white/10"
                      />
                      <p className="text-xs text-neutral-500 mt-1">
                        Columns to consider for similarity matching (leave blank for all)
                      </p>
                    </div>

                    <div>
                      <Label htmlFor="threshold" className="text-sm font-medium text-neutral-200">
                        Similarity Threshold: {localConfig.similarityThreshold || 0.8}
                      </Label>
                      <input
                        id="threshold"
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={localConfig.similarityThreshold || 0.8}
                        onChange={(e) => updateConfig({ similarityThreshold: Number(e.target.value) })}
                        className="mt-2 w-full h-2 bg-neutral-700 rounded-lg appearance-none cursor-pointer"
                      />
                      <p className="text-xs text-neutral-500 mt-1">
                        Minimum similarity score for rows to be considered a match
                      </p>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Metrics Granularity */}
          <div>
            <h3 className="text-lg font-medium text-neutral-200 mb-3">Metrics Granularity</h3>
            <p className="text-sm text-neutral-400 mb-4">
              Control how table fields contribute to main metrics (TP/FP/FN/TN counts in header).
            </p>
            
            <div className="space-y-3">
              <div className="flex items-center space-x-3">
                <input
                  type="radio"
                  id="granularity-auto"
                  name="granularity"
                  value="auto"
                  checked={localGranularity === 'auto'}
                  onChange={(e) => setLocalGranularity(e.target.value as 'field' | 'auto')}
                  className="w-4 h-4 text-blue-600 bg-neutral-900 border-neutral-600 focus:ring-blue-500"
                />
                <div>
                  <Label htmlFor="granularity-auto" className="text-sm font-medium text-neutral-200">
                    Auto (Recommended)
                  </Label>
                  <p className="text-xs text-neutral-500">
                    Cell mode: Count each cell separately • Row mode: Count each row separately • Whole: Count table as one field
                  </p>
                </div>
              </div>

              <div className="flex items-center space-x-3">
                <input
                  type="radio"
                  id="granularity-field"
                  name="granularity"
                  value="field"
                  checked={localGranularity === 'field'}
                  onChange={(e) => setLocalGranularity(e.target.value as 'field' | 'auto')}
                  className="w-4 h-4 text-blue-600 bg-neutral-900 border-neutral-600 focus:ring-blue-500"
                />
                <div>
                  <Label htmlFor="granularity-field" className="text-sm font-medium text-neutral-200">
                    Field-Level (Legacy)
                  </Label>
                  <p className="text-xs text-neutral-500">
                    Always count each table as one field unit (100% table = 1 TP, 90% table = 1 FP)
                  </p>
                </div>
              </div>
            </div>
            
            {localGranularity === 'auto' && (
              <div className="mt-4 p-3 rounded bg-blue-900/20 border border-blue-500/30">
                <p className="text-xs text-blue-200">
                  <strong>Example:</strong> A table with 50 cells and 90% accuracy will contribute:
                  <br />• Auto mode: 45 TP + 5 FP to metrics (proportional impact)
                  <br />• Field mode: 1 FP to metrics (binary decision based on threshold)
                </p>
              </div>
            )}
          </div>

          {/* Preview */}
          <div className="rounded border border-white/10 bg-neutral-900/50 p-3">
            <div className="text-sm text-neutral-300 mb-2">Current Configuration:</div>
            <div className="text-xs text-neutral-400 space-y-1">
              <div>• Mode: <span className="text-neutral-200">{localMode}</span></div>
              <div>• Granularity: <span className="text-neutral-200">{localGranularity}</span></div>
              {(localMode === 'row' || localMode === 'cell') && (
                <>
                  <div>• Strategy: <span className="text-neutral-200">{localConfig.strategy}</span></div>
                  {localConfig.strategy === 'key' && localConfig.keyColumns?.length && (
                    <div>• Key columns: <span className="text-neutral-200">{localConfig.keyColumns.join(', ')}</span></div>
                  )}
                  {localConfig.strategy !== 'key' && (
                    <div>• Threshold: <span className="text-neutral-200">{localConfig.similarityThreshold || 0.8}</span></div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-4">
          <Button variant="outline" onClick={onClose} className="bg-neutral-800 text-neutral-100 hover:bg-neutral-700 border border-white/10">
            Cancel
          </Button>
          <Button onClick={handleSave} className="bg-emerald-700 text-white hover:bg-emerald-600">
            Save Settings
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
