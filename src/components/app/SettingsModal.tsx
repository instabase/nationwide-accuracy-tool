import { useState } from 'react'
import { useConfig } from '@/store/config'
import { fetchAllRunResults } from '@/lib/api'
import { useResultsContext } from '@/store/resultsContext'
import { storage } from '@/lib/storage'

type Props = {
  open: boolean
  onClose: () => void
}

export function SettingsModal({ open, onClose }: Props) {
  const { config, setConfig } = useConfig()
  const { 
    setRunFiles, 
    setGoldenRunFiles, 
    setRunCaseManagement,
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
  } = useResultsContext()
  const [runIds, setRunIds] = useState<string[]>(config.runIds || [])
  const [goldenRunIds, setGoldenRunIds] = useState<string[]>(config.goldenRunIds || [])
  const [useGoldenRuns, setUseGoldenRuns] = useState(config.useGoldenRuns || false) // Toggle between Excel and Run IDs for goldens
  const [baseUrl, setBaseUrl] = useState(config.baseUrl || '')
  const [token, setToken] = useState(config.token || '')
  const [ibContext, setIbContext] = useState(config.ibContext || '')
  const [includeConfidence, setIncludeConfidence] = useState(config.includeConfidence ?? true)
  const [includeValidation, setIncludeValidation] = useState(config.includeValidation ?? true)
  const [includeSourceInfo, setIncludeSourceInfo] = useState(config.includeSourceInfo ?? false)
  const [loading, setLoading] = useState(false)

  const addRunId = () => {
    setRunIds([...runIds, ''])
  }

  const removeRunId = (index: number) => {
    setRunIds(runIds.filter((_, i) => i !== index))
  }

  const updateRunId = (index: number, value: string) => {
    const newRunIds = [...runIds]
    newRunIds[index] = value
    setRunIds(newRunIds)
  }

  const addGoldenRunId = () => {
    setGoldenRunIds([...goldenRunIds, ''])
  }

  const removeGoldenRunId = (index: number) => {
    setGoldenRunIds(goldenRunIds.filter((_, i) => i !== index))
  }

  const updateGoldenRunId = (index: number, value: string) => {
    const newGoldenRunIds = [...goldenRunIds]
    newGoldenRunIds[index] = value
    setGoldenRunIds(newGoldenRunIds)
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="w-full max-w-2xl rounded-lg bg-neutral-900 p-6 shadow-xl ring-1 ring-white/10 max-h-[90vh] overflow-y-auto">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">Settings</h2>
          <button onClick={onClose} className="rounded px-2 py-1 text-sm text-neutral-300 hover:bg-white/10">✕</button>
        </div>

        <div className="space-y-6">
          {/* (Ignore Documents moved to Field Configuration) */}
          {/* API Configuration */}
          <div className="space-y-4">
            <h3 className="text-md font-medium text-neutral-200">API Configuration</h3>
            <label className="block text-sm text-neutral-300">
              <span className="mb-1 block">AIHub Base URL</span>
              <input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://aihub.example.com"
                className="w-full rounded-md border border-white/10 bg-neutral-800 px-3 py-2 text-white outline-none focus:ring-2 focus:ring-blue-500"
              />
            </label>
            <label className="block text-sm text-neutral-300">
              <span className="mb-1 block">API Token</span>
              <input
                value={token}
                onChange={(e) => setToken(e.target.value)}
                type="password"
                placeholder="Paste your API token"
                className="w-full rounded-md border border-white/10 bg-neutral-800 px-3 py-2 text-white outline-none focus:ring-2 focus:ring-blue-500"
              />
            </label>
            <label className="block text-sm text-neutral-300">
              <span className="mb-1 block">IB-Context (Optional)</span>
              <input
                value={ibContext}
                onChange={(e) => setIbContext(e.target.value)}
                placeholder="e.g., user/repo/path"
                className="w-full rounded-md border border-white/10 bg-neutral-800 px-3 py-2 text-white outline-none focus:ring-2 focus:ring-blue-500"
              />
              <span className="mt-1 block text-xs text-neutral-400">
                Required for some Instabase API configurations
              </span>
            </label>
          </div>

          {/* Run IDs */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-md font-medium text-neutral-200">Run IDs (Actual Data)</h3>
              <button
                onClick={addRunId}
                className="rounded-md bg-blue-600 px-2 py-1 text-sm text-white hover:bg-blue-500"
              >
                + Add Run ID
              </button>
            </div>
            {runIds.length === 0 && (
              <button
                onClick={addRunId}
                className="w-full rounded-md border-2 border-dashed border-white/20 px-4 py-6 text-sm text-neutral-400 hover:border-white/30 hover:text-neutral-300"
              >
                + Add your first Run ID
              </button>
            )}
            {runIds.map((runId, index) => (
              <div key={index} className="flex items-center gap-2">
                <input
                  value={runId}
                  onChange={(e) => updateRunId(index, e.target.value)}
                  placeholder="e.g. RUN-2024-001A"
                  className="flex-1 rounded-md border border-white/10 bg-neutral-800 px-3 py-2 text-white outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  onClick={() => removeRunId(index)}
                  className="rounded-md bg-red-600 px-2 py-2 text-sm text-white hover:bg-red-500"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>

          {/* Golden Data Source */}
          <div className="space-y-4">
            <h3 className="text-md font-medium text-neutral-200">Golden Data Source</h3>
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 text-sm text-neutral-300">
                <input
                  type="radio"
                  checked={!useGoldenRuns}
                  onChange={() => setUseGoldenRuns(false)}
                  className="h-4 w-4"
                />
                <span>Excel File (use file picker above)</span>
              </label>
              <label className="flex items-center gap-2 text-sm text-neutral-300">
                <input
                  type="radio"
                  checked={useGoldenRuns}
                  onChange={() => setUseGoldenRuns(true)}
                  className="h-4 w-4"
                />
                <span>Run IDs</span>
              </label>
            </div>

            {useGoldenRuns && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-neutral-400">Golden Run IDs</span>
                  <button
                    onClick={addGoldenRunId}
                    className="rounded-md bg-green-600 px-2 py-1 text-sm text-white hover:bg-green-500"
                  >
                    + Add Golden Run ID
                  </button>
                </div>
                {goldenRunIds.length === 0 && (
                  <button
                    onClick={addGoldenRunId}
                    className="w-full rounded-md border-2 border-dashed border-green-500/20 px-4 py-4 text-sm text-neutral-400 hover:border-green-500/30"
                  >
                    + Add your first Golden Run ID
                  </button>
                )}
                {goldenRunIds.map((goldenRunId, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <input
                      value={goldenRunId}
                      onChange={(e) => updateGoldenRunId(index, e.target.value)}
                      placeholder="e.g. GOLDEN-RUN-2024-001A"
                      className="flex-1 rounded-md border border-white/10 bg-neutral-800 px-3 py-2 text-white outline-none focus:ring-2 focus:ring-green-500"
                    />
                    <button
                      onClick={() => removeGoldenRunId(index)}
                      className="rounded-md bg-red-600 px-2 py-2 text-sm text-white hover:bg-red-500"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Include Options */}
          <div className="space-y-4">
            <h3 className="text-md font-medium text-neutral-200">Include Options</h3>
            <div className="grid grid-cols-1 gap-3 text-sm text-neutral-300">
              <label className="flex items-center gap-2">
                <input type="checkbox" className="h-4 w-4" checked={includeConfidence} onChange={(e) => setIncludeConfidence(e.target.checked)} />
                <span>Include confidence scores</span>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" className="h-4 w-4" checked={includeValidation} onChange={(e) => setIncludeValidation(e.target.checked)} />
                <span>Include validation results</span>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" className="h-4 w-4" checked={includeSourceInfo} onChange={(e) => setIncludeSourceInfo(e.target.checked)} />
                <span>Include source info</span>
              </label>
            </div>
          </div>

          {/* Clear Settings Section */}
          <div className="space-y-4 border-t border-white/10 pt-4">
            <h3 className="text-md font-medium text-neutral-200">Reset Settings</h3>
            <p className="text-sm text-neutral-400">
              Clear all settings including configuration, field preferences, and fetched run results. This will require you to reconfigure settings and re-fetch data.
            </p>
            <button
              onClick={async () => {
                if (confirm('Are you sure you want to clear all settings? This will remove all stored configuration, preferences, and data. You will need to reconfigure the tool.')) {
                  try {
                    // Clear localStorage
                    localStorage.removeItem('accuracy_tool_config_v1')
                    localStorage.removeItem('accuracy_tool_field_config')
                    localStorage.removeItem('accuracy_tool_columns_as_fields')
                    localStorage.removeItem('accuracy_tool_avg_by_field')
                    
                    // Clear IndexedDB
                    await storage.clearAll()
                    
                    // Clear in-memory data
                    clearRunData()
                    clearGoldenData()
                    
                    // Reset config to defaults (matching defaultConfig from config.ts)
                    setConfig({
                      runIds: [],
                      goldenRunIds: [],
                      useGoldenRuns: false,
                      documentsFolder: '',
                      goldensPath: '',
                      baseUrl: '',
                      token: '',
                      ibContext: undefined,
                      includeConfidence: true,
                      includeValidation: true,
                      includeSourceInfo: false,
                      runtimeConfigJson: '',
                      ignoredDocuments: [],
                      tableCompareMode: 'cell',
                      tableCompareConfig: {
                        strategy: 'auto',
                        similarityThreshold: 0.8
                      },
                      tableMetricsGranularity: 'field',
                      stringCompare: {
                        mode: 'exact',
                        threshold: 0.9,
                        caseInsensitive: false,
                        trim: true,
                        normalizeWhitespace: true,
                        containsDirection: 'either',
                        ignoreChars: ''
                      },
                      fieldRules: []
                    })
                    
                    // Reset form state
                    setRunIds([])
                    setGoldenRunIds([])
                    setUseGoldenRuns(false)
                    setBaseUrl('')
                    setToken('')
                    setIbContext('')
                    setIncludeConfidence(true)
                    setIncludeValidation(true)
                    setIncludeSourceInfo(false)
                    
                    alert('Settings cleared successfully. Please refresh the page to see the changes.')
                  } catch (error) {
                    console.error('Failed to clear settings:', error)
                    alert('Failed to clear settings. Please try again.')
                  }
                }
              }}
              className="w-full rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-500"
            >
              Clear All Settings
            </button>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-3">
          {loading && <span className="text-sm text-neutral-300">Processing runs…</span>}
          <button
            onClick={onClose}
            className="rounded-md bg-neutral-800 px-4 py-2 text-neutral-200 ring-1 ring-white/10 hover:bg-neutral-700"
          >
            Cancel
          </button>
          <button
            onClick={async () => {
              setLoading(true)
              try {
                const newConfig = {
                  runIds: runIds.filter(id => id.trim()),
                  goldenRunIds: useGoldenRuns ? goldenRunIds.filter(id => id.trim()) : [],
                  useGoldenRuns,
                  documentsFolder: '',
                  goldensPath: '',
                  baseUrl,
                  token,
                  ibContext: ibContext.trim() || undefined,
                  includeConfidence,
                  includeValidation,
                  includeSourceInfo
                }
                
                // Clear old data if config changed (runIds, baseUrl, or token)
                const runConfigChanged = 
                  JSON.stringify(runIds.filter(id => id.trim()).sort()) !== JSON.stringify((config.runIds || []).sort()) ||
                  baseUrl !== config.baseUrl ||
                  token !== config.token
                
                const goldenConfigChanged = useGoldenRuns && (
                  JSON.stringify(goldenRunIds.filter(id => id.trim()).sort()) !== JSON.stringify((config.goldenRunIds || []).sort()) ||
                  baseUrl !== config.baseUrl ||
                  token !== config.token
                )
                
                // Clear data first if config changed
                if (runConfigChanged) {
                  clearRunData()
                }
                if (goldenConfigChanged) {
                  clearGoldenData()
                }
                
                setConfig(newConfig)

                // Fetch actual run results - always fetch if config changed, otherwise check cache
                // Note: We fetch directly here instead of relying on shouldFetchRun to avoid timing issues
                // with React state updates. If config changed, we know we need to fetch.
                if (baseUrl && token && newConfig.runIds.length > 0 && (runConfigChanged || shouldFetchRun(newConfig))) {
                  try {
                    setRunFetching({ current: 0, total: newConfig.runIds.length })
                    const allFiles: any[] = []
                    
                    for (let i = 0; i < newConfig.runIds.length; i++) {
                      const runId = newConfig.runIds[i]
                      setRunFetching({ current: i + 1, total: newConfig.runIds.length, currentRunId: runId })
                      
                      const res = await fetchAllRunResults({ 
                        baseUrl, 
                        token, 
                        runId,
                        ibContext: ibContext.trim() || undefined,
                        includeConfidence, 
                        includeValidation, 
                        includeSourceInfo 
                      })
                      allFiles.push(...(res.files || []))
                      
                      // Store case management data if present
                      if (res.caseInfo) {
                        setRunCaseManagement(runId, res.caseInfo)
                      } else {
                        setRunCaseManagement(runId, null)
                      }
                      
                      // Add small delay to avoid rate limits
                      if (i < newConfig.runIds.length - 1) {
                        await new Promise(resolve => setTimeout(resolve, 1000))
                      }
                    }
                    
                    setRunFiles(allFiles, { runIds: newConfig.runIds, baseUrl, token })
                    setRunFetchSuccess()

                  } catch (e: any) {
                    setRunFetchError(e?.message || 'Failed to fetch results')
                  }
                }

                // Fetch golden run results if using run IDs for goldens
                // Always fetch if config changed, otherwise check cache
                if (useGoldenRuns && newConfig.goldenRunIds && newConfig.goldenRunIds.length > 0 && (goldenConfigChanged || shouldFetchGolden(newConfig))) {
                  try {
                    setGoldenFetching({ current: 0, total: newConfig.goldenRunIds.length })
                    const allGoldenFiles: any[] = []
                    
                    for (let i = 0; i < newConfig.goldenRunIds.length; i++) {
                      const goldenRunId = newConfig.goldenRunIds[i]
                      setGoldenFetching({ current: i + 1, total: newConfig.goldenRunIds.length, currentRunId: goldenRunId })
                      
                      const res = await fetchAllRunResults({
                        baseUrl,
                        token,
                        runId: goldenRunId,
                        ibContext: ibContext.trim() || undefined,
                        includeConfidence,
                        includeValidation,
                        includeSourceInfo
                      })
                      allGoldenFiles.push(...(res.files || []))
                      
                      // Store case management data for golden runs if present
                      if (res.caseInfo) {
                        setRunCaseManagement(goldenRunId, res.caseInfo)
                      } else {
                        setRunCaseManagement(goldenRunId, null)
                      }
                      
                      // Add small delay to avoid rate limits
                      if (i < newConfig.goldenRunIds.length - 1) {
                        await new Promise(resolve => setTimeout(resolve, 1000))
                      }
                    }
                    
                    setGoldenRunFiles(allGoldenFiles, { goldenRunIds: newConfig.goldenRunIds || [], baseUrl, token })
                    setGoldenFetchSuccess()
                  } catch (e: any) {
                    setGoldenFetchError(e?.message || 'Failed to fetch golden results')
                  }
                }
                
                // No page refresh needed - React Context automatically synchronizes state
                // When config changes, ResultsProvider re-renders and passes new settings to useResults()
                // When data is fetched via setRunFiles/setGoldenRunFiles, useMemo hooks automatically recalculate
                onClose()
              } finally {
                setLoading(false)
              }
            }}
            disabled={!baseUrl || !token || (runIds.filter(id => id.trim()).length === 0)}
            className="rounded-md bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-500 disabled:bg-neutral-600 disabled:cursor-not-allowed"
          >
            Save & Fetch
          </button>
        </div>
      </div>
    </div>
  )
}