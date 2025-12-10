import { useState, useEffect, useRef } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Trash2, Plus, Settings2, Filter, Zap, FileCheck2, HelpCircle, ArrowUp, ArrowDown, Pencil } from 'lucide-react'
import type { FieldRule } from '@/lib/types'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'

export type FieldConfig = {
  ignoredFields: string[]
  ignoredDocuments?: string[]
  ignoredTableColumns?: Record<string, string[]> // fieldName -> columns to ignore
  normalizationOptions: {
    ignoreWhitespace: boolean
    ignoreCase: boolean
    ignoreLeadingZeros: boolean
    trimValues: boolean
  }
  // Optional matching rules; UI helper for config.fieldRules
  rules?: FieldRule[]
  // Global string matching behavior
  stringMode?: 'exact' | 'levenshtein' | 'contains'
  stringThreshold?: number
  containsDirection?: 'actualInExpected' | 'expectedInActual' | 'either' | 'fuzzy'
  // Global characters to ignore
  ignoreChars?: string
}

type Props = {
  open: boolean
  onClose: () => void
  config: FieldConfig
  onSave: (config: FieldConfig) => void
  availableFields: string[]
  availableDocuments: string[]
  tableFieldsWithColumns: Record<string, string[]>
}

export function FieldConfigModal({ open, onClose, config, onSave, availableFields, availableDocuments, tableFieldsWithColumns }: Props) {
  const [localConfig, setLocalConfig] = useState<FieldConfig>(config)
  const [newIgnoredField, setNewIgnoredField] = useState('')
  const [newIgnoredDoc, setNewIgnoredDoc] = useState('')
  const [showAutocomplete, setShowAutocomplete] = useState(false)
  const [showDocAutocomplete, setShowDocAutocomplete] = useState(false)
  const [filteredFields, setFilteredFields] = useState<string[]>([])
  const [filteredDocs, setFilteredDocs] = useState<string[]>([])
  const [ruleFieldQuery, setRuleFieldQuery] = useState('')
  const [selectedTableField, setSelectedTableField] = useState<string>('')
  const [selectedColumn, setSelectedColumn] = useState<string>('*')
  const [showRulesHelp, setShowRulesHelp] = useState(false)
  const [ruleIssues, setRuleIssues] = useState<string[]>([])
  const [conflictRuleIndexes, setConflictRuleIndexes] = useState<Set<number>>(new Set())
  const inputRef = useRef<HTMLInputElement>(null)
  const docInputRef = useRef<HTMLInputElement>(null)
  const autocompleteRef = useRef<HTMLDivElement>(null)
  const docAutocompleteRef = useRef<HTMLDivElement>(null)
  const rulesFileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) {
      setLocalConfig(config)
    }
  }, [open, config])

  // Filter available fields based on input
  useEffect(() => {
    const query = newIgnoredField.trim().toLowerCase()
    const filtered = availableFields.filter(field => 
      (!query || field.toLowerCase().includes(query)) &&
      !localConfig.ignoredFields.includes(field)
    )
    setFilteredFields(filtered)
  }, [newIgnoredField, availableFields, localConfig.ignoredFields])

  // Filter available documents based on input
  useEffect(() => {
    const query = newIgnoredDoc.trim().toLowerCase()
    const filtered = availableDocuments
      .filter(doc => !query || doc.toLowerCase().includes(query))
      .filter(doc => !(localConfig.ignoredDocuments || []).includes(doc))
    setFilteredDocs(filtered)
  }, [newIgnoredDoc, availableDocuments, localConfig.ignoredDocuments])

  // No overlay suggestions; chips below input provide quick picks.

  // Close autocomplete when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (autocompleteRef.current && !autocompleteRef.current.contains(event.target as Node) &&
          inputRef.current && !inputRef.current.contains(event.target as Node)) {
        setShowAutocomplete(false)
      }
      if (docAutocompleteRef.current && !docAutocompleteRef.current.contains(event.target as Node) &&
          docInputRef.current && !docInputRef.current.contains(event.target as Node)) {
        setShowDocAutocomplete(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const normalizeKind = (k?: any) => (k ? k : 'any')
  const condOverlaps = (aKind?: any, aCustom?: string, bKind?: any, bCustom?: string): boolean => {
    const A = normalizeKind(aKind)
    const B = normalizeKind(bKind)
    if (A === 'any' || B === 'any') return true
    if (A !== B) return false
    if (A === 'custom') return (aCustom || '') === (bCustom || '')
    return true
  }
  const validateRules = (rules: FieldRule[]) => {
    const issues: string[] = []
    const conflictIdx = new Set<number>()
    for (let i = 0; i < rules.length; i++) {
      for (let j = i + 1; j < rules.length; j++) {
        const r1 = rules[i], r2 = rules[j]
        if ((r1.pattern || '') !== (r2.pattern || '')) continue
        const aOverlap = condOverlaps(r1.whenActual, r1.actualCustom, r2.whenActual, r2.actualCustom)
        const eOverlap = condOverlaps(r1.andExpected, r1.expectedCustom, r2.andExpected, r2.expectedCustom)
        if (aOverlap && eOverlap) {
          const outcome1 = `${r1.treatAs || 'match'}|${r1.comparator || 'equals'}|${typeof r1.threshold === 'number' ? r1.threshold : ''}|${r1.containsDirection || ''}`
          const outcome2 = `${r2.treatAs || 'match'}|${r2.comparator || 'equals'}|${typeof r2.threshold === 'number' ? r2.threshold : ''}|${r2.containsDirection || ''}`
          if (outcome1 !== outcome2) {
            conflictIdx.add(i); conflictIdx.add(j)
            issues.push(`Rules ${i + 1} and ${j + 1} for "${r1.pattern}" have overlapping conditions but different outcomes.`)
          }
        }
      }
    }
    setConflictRuleIndexes(conflictIdx)
    return { issues }
  }

  const handleSave = () => {
    // Validate conflicts before saving
    const { issues } = validateRules(localConfig.rules || [])
    setRuleIssues(issues)
    if (issues.length > 0) {
      return
    }
    onSave(localConfig)
    onClose()
  }

  // Re-validate when rules change
  useEffect(() => {
    const { issues } = validateRules(localConfig.rules || [])
    setRuleIssues(issues)
  }, [localConfig.rules])

  const moveRule = (from: number, to: number) => {
    setLocalConfig(prev => {
      const list = [...(prev.rules || [])]
      if (from < 0 || to < 0 || from >= list.length || to >= list.length) return prev
      const [r] = list.splice(from, 1)
      list.splice(to, 0, r)
      return { ...prev, rules: list }
    })
  }

  const prefillRuleForm = (rule: FieldRule) => {
    try {
      setRuleFieldQuery(rule.pattern || '')
      // Try to infer table field / column for better UX
      if (rule.pattern && rule.pattern.includes('.')) {
        const [fieldPart, columnPart] = rule.pattern.split('.')
        if (fieldPart && columnPart) {
          setSelectedTableField(fieldPart)
          setSelectedColumn(columnPart)
        }
      } else {
        setSelectedTableField('')
        setSelectedColumn('*')
      }
      // Populate uncontrolled inputs
      const setSelect = (id: string, val: string) => {
        const el = document.getElementById(id) as HTMLSelectElement | null
        if (el) el.value = val
      }
      const setInput = (id: string, val: string) => {
        const el = document.getElementById(id) as HTMLInputElement | null
        if (el) el.value = val
      }
      setSelect('whenA', String(rule.whenActual || 'any'))
      setSelect('whenE', String(rule.andExpected || 'any'))
      // Show/hide custom fields
      const waCustom = document.getElementById('whenA_custom') as HTMLInputElement | null
      if (waCustom) {
        waCustom.style.display = rule.whenActual === 'custom' ? 'block' : 'none'
        waCustom.value = rule.actualCustom || ''
      }
      const weCustom = document.getElementById('whenE_custom') as HTMLInputElement | null
      if (weCustom) {
        weCustom.style.display = rule.andExpected === 'custom' ? 'block' : 'none'
        weCustom.value = rule.expectedCustom || ''
      }
      setSelect('comparator', String(rule.comparator || 'equals'))
      const containsDir = document.getElementById('containsDir') as HTMLSelectElement | null
      const thr = document.getElementById('threshold') as HTMLInputElement | null
      if (rule.comparator === 'contains') {
        if (containsDir) {
          containsDir.style.display = 'block'
          containsDir.value = String(rule.containsDirection || 'either')
        }
        if (thr) {
          thr.style.display = (rule.containsDirection === 'fuzzy') ? 'block' : 'none'
          thr.value = typeof rule.threshold === 'number' ? String(rule.threshold) : ''
        }
      } else {
        if (containsDir) containsDir.style.display = 'none'
        if (thr) {
          thr.style.display = rule.comparator === 'levenshtein' ? 'block' : 'none'
          thr.value = rule.comparator === 'levenshtein' && typeof rule.threshold === 'number' ? String(rule.threshold) : ''
        }
      }
      setInput('rule_remove_chars', rule.removeChars || '')
      // TreatAs
      const treat = document.getElementById('treatAs') as HTMLSelectElement | null
      if (treat) treat.value = String(rule.treatAs || 'match')
    } catch {}
  }

  const editRuleAt = (index: number) => {
    const list = localConfig.rules || []
    const rule = list[index]
    if (!rule) return
    prefillRuleForm(rule)
    // Remove it so re-adding replaces it; keeps order predictable
    setLocalConfig(prev => ({ ...prev, rules: list.filter((_, i) => i !== index) }))
  }

  const addIgnoredField = (fieldName?: string, keepOpen = false) => {
    const fieldToAdd = fieldName || newIgnoredField.trim()
    if (fieldToAdd && !localConfig.ignoredFields.includes(fieldToAdd)) {
      setLocalConfig(prev => ({
        ...prev,
        ignoredFields: [...prev.ignoredFields, fieldToAdd]
      }))
      if (!keepOpen) {
        setNewIgnoredField('')
        setShowAutocomplete(false)
      }
    }
  }

  const addIgnoredDocument = (docName?: string, keepOpen = false) => {
    const docToAdd = docName || newIgnoredDoc.trim()
    if (docToAdd && !(localConfig.ignoredDocuments || []).includes(docToAdd)) {
      setLocalConfig(prev => ({
        ...prev,
        ignoredDocuments: [...(prev.ignoredDocuments || []), docToAdd]
      }))
      if (!keepOpen) {
        setNewIgnoredDoc('')
        setShowDocAutocomplete(false)
      }
    }
  }

  const removeIgnoredDocument = (doc: string) => {
    setLocalConfig(prev => ({
      ...prev,
      ignoredDocuments: (prev.ignoredDocuments || []).filter(d => d !== doc)
    }))
  }

  const selectFromAutocomplete = (fieldName: string) => {
    addIgnoredField(fieldName)
  }

  const removeIgnoredField = (field: string) => {
    setLocalConfig(prev => ({
      ...prev,
      ignoredFields: prev.ignoredFields.filter(f => f !== field)
    }))
  }

  const toggleNormalizationOption = (option: keyof FieldConfig['normalizationOptions']) => {
    setLocalConfig(prev => ({
      ...prev,
      normalizationOptions: {
        ...prev.normalizationOptions,
        [option]: !prev.normalizationOptions[option]
      }
    }))
  }

  if (!open) return null

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="w-[98vw] max-w-[1600px] sm:max-w-[1600px] h-[90vh] overflow-hidden border border-white/10 bg-neutral-950 text-neutral-200 p-0 flex flex-col">
        <DialogHeader className="p-6 pb-4 border-b border-white/10 flex-shrink-0">
          <div className="flex items-center gap-3">
            <Settings2 className="w-6 h-6 text-neutral-400"/>
            <DialogTitle className="text-2xl font-bold text-neutral-100">Field Configuration</DialogTitle>
          </div>
          <DialogDescription className="text-neutral-400 mt-2">
            Configure field normalization, ignored fields, and custom matching rules for your data comparison.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto p-6 grid lg:grid-cols-2 gap-6">
          {/* Left Column */}
          <div className="flex flex-col gap-6">
            {/* Ignored Documents Section */}
            <div className="bg-neutral-900/50 p-6 rounded-lg border border-white/10 flex-1 flex flex-col">
              <div className="flex items-center gap-3 mb-4">
                <Filter className="w-5 h-5 text-red-400"/>
                <h3 className="text-xl font-semibold text-neutral-100">Ignored Documents</h3>
              </div>
              <p className="text-sm text-neutral-400 mb-6">Documents listed here will be fully excluded from comparisons and metrics.</p>

              <div className="flex gap-2 mb-4">
                <div className="relative flex-1">
                  <Input
                    ref={docInputRef}
                    placeholder="Search to select multiple documents..."
                    value={newIgnoredDoc}
                    className="flex-1 bg-neutral-800/60 text-neutral-100 placeholder:text-neutral-500 border-white/10 h-11"
                    onChange={(e) => setNewIgnoredDoc(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        if (filteredDocs.length > 0) {
                          const pick = filteredDocs[0]
                          addIgnoredDocument(pick)
                        } else {
                          addIgnoredDocument()
                        }
                      } else if (e.key === 'Escape') {
                        setShowDocAutocomplete(false)
                      }
                    }}
                    onFocus={() => setShowDocAutocomplete(true)}
                  />
                  {showDocAutocomplete && (
                    <div ref={docAutocompleteRef} className="absolute top-full left-0 right-0 z-50 mt-1 max-h-64 overflow-y-auto rounded-md border border-white/10 bg-neutral-900 shadow-lg">
                      {/* Select All / Deselect All buttons */}
                      {filteredDocs.length > 0 && (
                        <div className="flex items-center justify-between px-3 py-2 border-b border-white/10 bg-neutral-800/50 sticky top-0">
                          <span className="text-xs text-neutral-400">{filteredDocs.length} document(s) found</span>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              className="text-xs text-emerald-400 hover:text-emerald-300"
                              onClick={(e) => {
                                e.stopPropagation()
                                const docsToAdd = filteredDocs.filter(doc => !(localConfig.ignoredDocuments || []).includes(doc))
                                if (docsToAdd.length > 0) {
                                  setLocalConfig(prev => ({
                                    ...prev,
                                    ignoredDocuments: [...(prev.ignoredDocuments || []), ...docsToAdd]
                                  }))
                                }
                              }}
                            >
                              Select All
                            </button>
                            <span className="text-neutral-600">|</span>
                            <button
                              type="button"
                              className="text-xs text-red-400 hover:text-red-300"
                              onClick={(e) => {
                                e.stopPropagation()
                                setLocalConfig(prev => ({
                                  ...prev,
                                  ignoredDocuments: (prev.ignoredDocuments || []).filter(d => !filteredDocs.includes(d))
                                }))
                              }}
                            >
                              Deselect All
                            </button>
                          </div>
                        </div>
                      )}
                      {filteredDocs.length === 0 && (
                        <div className="px-3 py-2 text-sm text-neutral-400 text-center">
                          {newIgnoredDoc.trim() ? 'No matching documents' : availableDocuments.length === 0 ? 'No documents available' : 'All documents are already ignored'}
                        </div>
                      )}
                      {filteredDocs.map((doc) => {
                        const isSelected = (localConfig.ignoredDocuments || []).includes(doc)
                        return (
                          <button
                            key={doc}
                            type="button"
                            className={`w-full px-3 py-2 text-left text-sm flex items-center gap-2 hover:bg-neutral-800 focus:bg-neutral-800 focus:outline-none ${isSelected ? 'bg-neutral-800/60 text-emerald-300' : 'text-neutral-200'}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              if (isSelected) {
                                removeIgnoredDocument(doc)
                              } else {
                                addIgnoredDocument(doc, true)
                              }
                            }}
                          >
                            <div className={`w-4 h-4 rounded border flex items-center justify-center ${isSelected ? 'bg-emerald-600 border-emerald-600' : 'border-white/30'}`}>
                              {isSelected && <span className="text-white text-xs">✓</span>}
                            </div>
                            {doc}
                          </button>
                        )
                      })}
                      {/* Show already ignored documents that don't match the filter */}
                      {(localConfig.ignoredDocuments || []).filter(d => !filteredDocs.includes(d) && (!newIgnoredDoc.trim() || d.toLowerCase().includes(newIgnoredDoc.toLowerCase()))).length > 0 && (
                        <>
                          <div className="px-3 py-1 text-xs text-neutral-500 border-t border-white/10 bg-neutral-800/30">Already ignored</div>
                          {(localConfig.ignoredDocuments || [])
                            .filter(d => !filteredDocs.includes(d) && (!newIgnoredDoc.trim() || d.toLowerCase().includes(newIgnoredDoc.toLowerCase())))
                            .map(doc => (
                              <button
                                key={doc}
                                type="button"
                                className="w-full px-3 py-2 text-left text-sm flex items-center gap-2 hover:bg-neutral-800 focus:bg-neutral-800 focus:outline-none bg-neutral-800/60 text-emerald-300"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  removeIgnoredDocument(doc)
                                }}
                              >
                                <div className="w-4 h-4 rounded border flex items-center justify-center bg-emerald-600 border-emerald-600">
                                  <span className="text-white text-xs">✓</span>
                                </div>
                                {doc}
                              </button>
                            ))
                          }
                        </>
                      )}
                    </div>
                  )}
                </div>
                <Button onClick={() => addIgnoredDocument()} size="sm" disabled={!newIgnoredDoc.trim()} className="bg-red-600 hover:bg-red-700 text-white h-11 px-4">
                  <Plus size={16} className="mr-2"/> Add
                </Button>
              </div>

              <div className="flex-1 flex flex-col min-h-0">
                <p className="text-sm text-neutral-300 mb-2">Currently Ignored ({localConfig.ignoredDocuments?.length || 0})</p>
                {(localConfig.ignoredDocuments && localConfig.ignoredDocuments.length > 0) ? (
                  <div className="flex-1 overflow-y-auto space-y-1 pr-2">
                    {localConfig.ignoredDocuments!.map((doc) => (
                      <div key={doc} className="flex items-center justify-between rounded border border-white/10 bg-neutral-800/50 px-3 py-2 group hover:bg-neutral-800/80 transition-colors">
                        <span className="text-sm text-neutral-200 font-medium">{doc}</span>
                        <button onClick={() => removeIgnoredDocument(doc)} className="opacity-0 group-hover:opacity-100 text-red-400 hover:text-red-300" title={`Remove ${doc}`}>
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex-1 flex items-center justify-center text-center text-neutral-500 border-2 border-dashed border-white/10 rounded-md">
                    <div>
                      <p className="font-medium">No documents are ignored</p>
                      <p className="text-xs mt-1">Add documents using the input above</p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Ignored Fields Section */}
            <div className="bg-neutral-900/50 p-6 rounded-lg border border-white/10 flex-1 flex flex-col">
              <div className="flex items-center gap-3 mb-4">
                <Filter className="w-5 h-5 text-red-400"/>
                <h3 className="text-xl font-semibold text-neutral-100">Ignored Fields</h3>
              </div>
              <p className="text-sm text-neutral-400 mb-6">
                Fields listed here will be excluded from accuracy calculations and comparisons.
              </p>
              
              <div className="flex gap-2 mb-4">
                <div className="relative flex-1">
                  <Input
                    ref={inputRef}
                    placeholder="Search to select multiple fields..."
                    value={newIgnoredField}
                    className="flex-1 bg-neutral-800/60 text-neutral-100 placeholder:text-neutral-500 border-white/10 h-11"
                    onChange={(e) => setNewIgnoredField(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        if (filteredFields.length > 0) {
                          selectFromAutocomplete(filteredFields[0])
                        } else {
                          addIgnoredField()
                        }
                      } else if (e.key === 'Escape') {
                        setShowAutocomplete(false)
                      }
                    }}
                    onFocus={() => setShowAutocomplete(true)}
                  />
                  
                  {showAutocomplete && (
                    <div ref={autocompleteRef} className="absolute top-full left-0 right-0 z-50 mt-1 max-h-64 overflow-y-auto rounded-md border border-white/10 bg-neutral-900 shadow-lg">
                      {/* Select All / Deselect All buttons */}
                      {filteredFields.length > 0 && (
                        <div className="flex items-center justify-between px-3 py-2 border-b border-white/10 bg-neutral-800/50 sticky top-0">
                          <span className="text-xs text-neutral-400">{filteredFields.length} field(s) found</span>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              className="text-xs text-emerald-400 hover:text-emerald-300"
                              onClick={(e) => {
                                e.stopPropagation()
                                const fieldsToAdd = filteredFields.filter(f => !localConfig.ignoredFields.includes(f))
                                if (fieldsToAdd.length > 0) {
                                  setLocalConfig(prev => ({
                                    ...prev,
                                    ignoredFields: [...prev.ignoredFields, ...fieldsToAdd]
                                  }))
                                }
                              }}
                            >
                              Select All
                            </button>
                            <span className="text-neutral-600">|</span>
                            <button
                              type="button"
                              className="text-xs text-red-400 hover:text-red-300"
                              onClick={(e) => {
                                e.stopPropagation()
                                setLocalConfig(prev => ({
                                  ...prev,
                                  ignoredFields: prev.ignoredFields.filter(f => !filteredFields.includes(f))
                                }))
                              }}
                            >
                              Deselect All
                            </button>
                          </div>
                        </div>
                      )}
                      {filteredFields.length === 0 && (
                        <div className="px-3 py-2 text-sm text-neutral-400 text-center">
                          {newIgnoredField.trim() ? 'No matching fields' : availableFields.length === 0 ? 'No fields available' : 'All fields are already ignored'}
                        </div>
                      )}
                      {filteredFields.map((field) => {
                        const isSelected = localConfig.ignoredFields.includes(field)
                        return (
                          <button
                            key={field}
                            type="button"
                            className={`w-full px-3 py-2 text-left text-sm flex items-center gap-2 hover:bg-neutral-800 focus:bg-neutral-800 focus:outline-none ${isSelected ? 'bg-neutral-800/60 text-emerald-300' : 'text-neutral-200'}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              if (isSelected) {
                                removeIgnoredField(field)
                              } else {
                                addIgnoredField(field, true)
                              }
                            }}
                          >
                            <div className={`w-4 h-4 rounded border flex items-center justify-center ${isSelected ? 'bg-emerald-600 border-emerald-600' : 'border-white/30'}`}>
                              {isSelected && <span className="text-white text-xs">✓</span>}
                            </div>
                            {field}
                          </button>
                        )
                      })}
                      {/* Show already ignored fields that don't match the filter */}
                      {localConfig.ignoredFields.filter(f => !filteredFields.includes(f) && (!newIgnoredField.trim() || f.toLowerCase().includes(newIgnoredField.toLowerCase()))).length > 0 && (
                        <>
                          <div className="px-3 py-1 text-xs text-neutral-500 border-t border-white/10 bg-neutral-800/30">Already ignored</div>
                          {localConfig.ignoredFields
                            .filter(f => !filteredFields.includes(f) && (!newIgnoredField.trim() || f.toLowerCase().includes(newIgnoredField.toLowerCase())))
                            .map(field => (
                              <button
                                key={field}
                                type="button"
                                className="w-full px-3 py-2 text-left text-sm flex items-center gap-2 hover:bg-neutral-800 focus:bg-neutral-800 focus:outline-none bg-neutral-800/60 text-emerald-300"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  removeIgnoredField(field)
                                }}
                              >
                                <div className="w-4 h-4 rounded border flex items-center justify-center bg-emerald-600 border-emerald-600">
                                  <span className="text-white text-xs">✓</span>
                                </div>
                                {field}
                              </button>
                            ))
                          }
                        </>
                      )}
                    </div>
                  )}
                </div>
                
                <Button onClick={() => addIgnoredField()} size="sm" disabled={!newIgnoredField.trim()} className="bg-red-600 hover:bg-red-700 text-white h-11 px-4">
                  <Plus size={16} className="mr-2"/> Add
                </Button>
              </div>

              <div className="flex-1 flex flex-col min-h-0">
                <p className="text-sm text-neutral-300 mb-2">
                  Currently Ignored ({localConfig.ignoredFields.length})
                </p>
                {localConfig.ignoredFields.length > 0 ? (
                  <div className="flex-1 overflow-y-auto space-y-1 pr-2">
                    {localConfig.ignoredFields.map((field) => (
                      <div key={field} className="flex items-center justify-between rounded border border-white/10 bg-neutral-800/50 px-3 py-2 group hover:bg-neutral-800/80 transition-colors">
                        <span className="text-sm text-neutral-200 font-medium">{field}</span>
                        <button
                          onClick={() => removeIgnoredField(field)}
                          className="opacity-0 group-hover:opacity-100 text-red-400 hover:text-red-300"
                          title={`Remove ${field}`}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex-1 flex items-center justify-center text-center text-neutral-500 border-2 border-dashed border-white/10 rounded-md">
                    <div>
                      <p className="font-medium">No fields are ignored</p>
                      <p className="text-xs mt-1">Add fields using the input above</p>
                    </div>
                  </div>
                )}
              </div>

              {/* Ignore Table Columns */}
              <h4 className="text-md font-medium text-neutral-200 mb-3 mt-6">Ignore Table Columns</h4>
              <p className="text-xs text-neutral-400 mb-3">Exclude specific columns from table fields during comparison.</p>
              <div className="mb-4 grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-sm text-neutral-300 mb-1 block">Table Field</Label>
                  <Select value={selectedTableField || '__none__'} onValueChange={(v: string) => setSelectedTableField(v === '__none__' ? '' : v)}>
                    <SelectTrigger className="bg-neutral-800/60 border-white/10">
                      <SelectValue placeholder="Select table field" />
                    </SelectTrigger>
                    <SelectContent className="bg-neutral-800 border-white/10 max-h-64 overflow-auto">
                      <SelectItem value="__none__">Select…</SelectItem>
                      {Object.keys(tableFieldsWithColumns).map((f) => (
                        <SelectItem key={f} value={f}>{f}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-sm text-neutral-300 mb-1 block">Column Name</Label>
                  <Input value={selectedColumn} onChange={(e) => setSelectedColumn(e.target.value)} placeholder="e.g., Amount or Trans*" className="bg-neutral-800/60 border-white/10" />
                </div>
              </div>
              <div className="flex justify-end mb-4">
                <Button
                  onClick={() => {
                    const f = selectedTableField.trim()
                    const c = selectedColumn.trim()
                    if (!f || !c) return
                    setLocalConfig(prev => ({
                      ...prev,
                      ignoredTableColumns: {
                        ...(prev.ignoredTableColumns || {}),
                        [f]: Array.from(new Set([...(prev.ignoredTableColumns?.[f] || []), c]))
                      }
                    }))
                    setSelectedColumn('*')
                    setSelectedTableField('')
                  }}
                  disabled={!selectedTableField || !selectedColumn.trim()}
                  className="bg-red-600 hover:bg-red-700 text-white"
                >
                  <Plus size={16} className="mr-2"/> Add Column
                </Button>
              </div>
              {(localConfig.ignoredTableColumns && Object.keys(localConfig.ignoredTableColumns).length > 0) && (
                <div className="space-y-2">
                  {Object.entries(localConfig.ignoredTableColumns).map(([field, cols]) => (
                    <div key={field} className="rounded border border-white/10 bg-neutral-800/40 p-2">
                      <div className="text-xs font-medium text-neutral-400 mb-2">{field}</div>
                      <div className="flex flex-wrap gap-2">
                        {cols.map((col) => (
                          <span key={col} className="inline-flex items-center gap-2 rounded bg-neutral-700 px-2 py-0.5 text-xs text-neutral-200">
                            {col}
                            <button
                              onClick={() => setLocalConfig(prev => ({
                                ...prev,
                                ignoredTableColumns: {
                                  ...(prev.ignoredTableColumns || {}),
                                  [field]: (prev.ignoredTableColumns?.[field] || []).filter(x => x !== col)
                                }
                              }))}
                              title={`Remove ${col}`}
                              className="text-red-300 hover:text-red-200"
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Column */}
          <div className="flex flex-col gap-6">
            {/* Normalization & Rules Container */}
            <div className="bg-neutral-900/50 p-6 rounded-lg border border-white/10">
               <div className="flex items-center gap-3 mb-4">
                <Zap className="w-5 h-5 text-cyan-400"/>
                <h3 className="text-xl font-semibold text-neutral-100">Comparison Logic</h3>
              </div>
              <p className="text-sm text-neutral-400 mb-6">
                Configure how values are normalized and define custom matching rules for specific cases.
              </p>

              <h4 className="text-md font-medium text-neutral-200 mb-3">Normalization Options</h4>
              <div className="grid grid-cols-2 gap-x-6 gap-y-3 mb-6">
                <div className="flex items-center space-x-3">
                  <Checkbox id="ignoreWhitespace" checked={localConfig.normalizationOptions.ignoreWhitespace} onCheckedChange={() => toggleNormalizationOption('ignoreWhitespace')} />
                  <Label htmlFor="ignoreWhitespace" className="text-sm text-neutral-300 cursor-pointer">Ignore whitespace</Label>
                </div>
                <div className="flex items-center space-x-3">
                  <Checkbox id="ignoreCase" checked={localConfig.normalizationOptions.ignoreCase} onCheckedChange={() => toggleNormalizationOption('ignoreCase')} />
                  <Label htmlFor="ignoreCase" className="text-sm text-neutral-300 cursor-pointer">Ignore case</Label>
                </div>
                <div className="flex items-center space-x-3">
                  <Checkbox id="ignoreLeadingZeros" checked={localConfig.normalizationOptions.ignoreLeadingZeros} onCheckedChange={() => toggleNormalizationOption('ignoreLeadingZeros')} />
                  <Label htmlFor="ignoreLeadingZeros" className="text-sm text-neutral-300 cursor-pointer">Ignore leading zeros</Label>
                </div>
                <div className="flex items-center space-x-3">
                  <Checkbox id="trimValues" checked={localConfig.normalizationOptions.trimValues} onCheckedChange={() => toggleNormalizationOption('trimValues')} />
                  <Label htmlFor="trimValues" className="text-sm text-neutral-300 cursor-pointer">Trim whitespace</Label>
                </div>
              </div>

              {/* String matching mode */}
              <h4 className="text-md font-medium text-neutral-200 mb-2">String Matching</h4>
              <div className="grid grid-cols-3 gap-3 mb-6">
                <div>
                  <Label className="text-sm text-neutral-300 mb-1 block">Mode</Label>
                  <select
                    className="w-full rounded border border-white/10 bg-neutral-800/60 px-2 py-2 text-sm"
                    value={localConfig.stringMode || 'exact'}
                    onChange={(e) => setLocalConfig(prev => ({ ...prev, stringMode: e.target.value as any }))}
                  >
                    <option value="exact">Exact</option>
                    <option value="levenshtein">Similarity (Levenshtein)</option>
                    <option value="contains">Contains (substring)</option>
                  </select>
                </div>
                { ((localConfig.stringMode || 'exact') === 'levenshtein' || (localConfig.stringMode === 'contains' && localConfig.containsDirection === 'fuzzy')) && (
                  <div>
                    <Label className="text-sm text-neutral-300 mb-1 block">Threshold</Label>
                    <Input
                      type="number"
                      min="0" max="1" step="0.01"
                      value={typeof localConfig.stringThreshold === 'number' ? localConfig.stringThreshold : ((localConfig.stringMode === 'contains' && localConfig.containsDirection === 'fuzzy') ? 0.7 : 0.9)}
                      onChange={(e) => setLocalConfig(prev => ({ ...prev, stringThreshold: Number(e.target.value) }))}
                      className="bg-neutral-800/60 border-white/10"
                    />
                  </div>
                )}
                { (localConfig.stringMode || 'exact') === 'contains' && (
                  <div>
                    <Label className="text-sm text-neutral-300 mb-1 block">Direction</Label>
                    <select
                      className="w-full rounded border border-white/10 bg-neutral-800/60 px-2 py-2 text-sm"
                      value={localConfig.containsDirection || 'either'}
                      onChange={(e) => setLocalConfig(prev => ({ ...prev, containsDirection: e.target.value as any }))}
                    >
                      <option value="either">Either contains the other</option>
                      <option value="expectedInActual">Actual contains expected</option>
                      <option value="actualInExpected">Expected contains actual</option>
                      <option value="fuzzy">Fuzzy substring (allows extra text)</option>
                    </select>
                  </div>
                )}
                <div>
                  <Label className="text-sm text-neutral-300 mb-1 block">Ignore characters</Label>
                  <Input
                    value={localConfig.ignoreChars || ''}
                    onChange={(e) => setLocalConfig(prev => ({ ...prev, ignoreChars: e.target.value }))}
                    placeholder=",-/()"
                    className="bg-neutral-800/60 border-white/10"
                  />
                </div>
              </div>

               <div className="flex items-center justify-between mb-3">
                 <div className="flex items-center gap-2 relative">
                   <h4 className="text-md font-medium text-neutral-200">Custom Matching Rules</h4>
                   <button
                     type="button"
                     className="text-neutral-300 hover:text-neutral-100"
                     onMouseEnter={() => setShowRulesHelp(true)}
                     onMouseLeave={() => setShowRulesHelp(false)}
                     title="How rules work"
                   >
                     <HelpCircle className="w-4 h-4" />
                   </button>
                   {showRulesHelp && (
                     <div className="absolute top-full left-0 z-50 mt-2 w-[520px] rounded-md border border-white/10 bg-neutral-900 p-3 text-xs text-neutral-200 shadow-xl">
                       <div className="font-semibold mb-2">Rules: how they work</div>
                       <ul className="list-disc pl-4 space-y-1">
                         <li><span className="font-semibold">Pattern</span> matches fields. For table columns use <code className="bg-neutral-800 px-1 rounded">fieldName.column</code>. Use <code className="bg-neutral-800 px-1 rounded">*</code> as wildcard (be specific when possible).</li>
                         <li><span className="font-semibold">When Actual/Expected</span> lets you constrain the rule (empty/null/true/false/custom/any).</li>
                         <li><span className="font-semibold">Comparator</span>:
                           <ul className="list-disc pl-5 mt-1 space-y-1">
                             <li><b>Exact</b>: equality after normalization.</li>
                             <li><b>Levenshtein</b>: similarity threshold (0..1). Good for typos/names.</li>
                             <li><b>Contains</b>: substring or <b>fuzzy</b> contains when selected.</li>
                           </ul>
                         </li>
                         <li><span className="font-semibold">Ignore chars (rule)</span> removes chars before compare (e.g. <code className="bg-neutral-800 px-1 rounded">,$/()-</code>).</li>
                         <li><span className="font-semibold">Priority</span>: rules are evaluated in list order; the first rule whose conditions match decides the result (<code className="bg-neutral-800 px-1 rounded">treatAs</code>).</li>
                         <li><span className="font-semibold">When applied</span>: For tables, rows are matched first (Key/Similarity). Then rules run per cell during comparison.</li>
                         <li><span className="font-semibold">Pre-strip merging</span>: if multiple matching rules specify <code className="bg-neutral-800 px-1 rounded">removeChars</code>, their characters are merged and stripped before compare.</li>
                       </ul>
                       <div className="font-semibold mt-3 mb-1">Examples</div>
                       <ul className="list-disc pl-4 space-y-1">
                         <li><b>Currency</b>: set rule on <code className="bg-neutral-800 px-1 rounded">Table.Amount</code> with comparator <b>exact</b> or <b>levenshtein(1.0)</b> and <b>removeChars</b> <code className="bg-neutral-800 px-1 rounded">,$</code>.</li>
                         <li><b>Zero equals empty</b>: two rules on the same column:
                           <br/>Actual <b>custom</b> <code className="bg-neutral-800 px-1 rounded">0</code> + Expected <b>empty</b> → <b>treat as Match</b>
                           <br/>Actual <b>empty</b> + Expected <b>custom</b> <code className="bg-neutral-800 px-1 rounded">0</code> → <b>treat as Match</b>
                         </li>
                         <li><b>Name typos</b>: <b>levenshtein</b> threshold 0.9 on <code className="bg-neutral-800 px-1 rounded">Person.Name</code>.</li>
                       </ul>
                       <div className="font-semibold mt-3 mb-1">Best practices</div>
                       <ul className="list-disc pl-4 space-y-1">
                         <li>Prefer specific patterns (e.g., <code className="bg-neutral-800 px-1 rounded">Table.Amount</code>) over global <code className="bg-neutral-800 px-1 rounded">.*</code>.</li>
                         <li>Strip punctuation, not digits; avoid stripping <code className="bg-neutral-800 px-1 rounded">0</code> unless intentional.</li>
                         <li>Place your most specific rules at the top; first match wins.</li>
                       </ul>
                     </div>
                   )}
                 </div>
                 <div className="flex items-center gap-2">
                   <input
                     ref={rulesFileInputRef}
                     type="file"
                     accept=".json,application/json"
                     className="hidden"
                     onChange={async (e) => {
                       const f = e.target.files?.[0]
                       if (!f) return
                       try {
                         const text = await f.text()
                         const parsed = JSON.parse(text)
                         if (Array.isArray(parsed)) {
                           setLocalConfig(prev => ({ ...prev, rules: parsed }))
                         } else {
                           alert('Invalid rules file: expected an array')
                         }
                       } catch (err: any) {
                         alert(`Failed to import rules: ${err?.message || 'Unknown error'}`)
                       } finally {
                         if (rulesFileInputRef.current) rulesFileInputRef.current.value = ''
                       }
                     }}
                   />
                   <button
                     className="rounded border border-white/10 bg-neutral-800 px-2 py-1 text-xs text-neutral-200 hover:bg-neutral-700"
                     onClick={() => {
                       try {
                         const blob = new Blob([JSON.stringify(localConfig.rules || [], null, 2)], { type: 'application/json' })
                         const url = URL.createObjectURL(blob)
                         const a = document.createElement('a')
                         a.href = url
                         a.download = 'field-rules.json'
                         document.body.appendChild(a)
                         a.click()
                         document.body.removeChild(a)
                         URL.revokeObjectURL(url)
                       } catch {}
                     }}
                     title="Download rules as JSON"
                   >
                     Export JSON
                   </button>
                   <button
                     className="rounded border border-white/10 bg-neutral-800 px-2 py-1 text-xs text-neutral-200 hover:bg-neutral-700"
                     onClick={() => rulesFileInputRef.current?.click()}
                     title="Upload rules JSON"
                   >
                     Import JSON
                   </button>
                 </div>
               </div>
               <p className="text-xs text-neutral-400 mb-4">Define when specific field values should be treated as matches or mismatches.</p>
               <div className="space-y-3">
                <div className="space-y-4 p-4 rounded-lg border border-white/10 bg-neutral-800/30">
                  <div className="grid grid-cols-3 gap-4">
                    <div className="relative">
                      <Label className="text-sm text-neutral-300 mb-2 block">Field Pattern</Label>
                      <Input 
                        value={ruleFieldQuery} 
                        onChange={(e) => {
                          setRuleFieldQuery(e.target.value)
                          // Reset table field selection if manually editing
                          if (selectedTableField && !e.target.value.startsWith(selectedTableField)) {
                            setSelectedTableField('')
                            setSelectedColumn('*')
                          }
                        }} 
                        placeholder="e.g., firstName, *Address*, or *" 
                        className="bg-neutral-800/60 border-white/10" 
                        onFocus={() => {
                          if (availableFields.length > 0) {
                            const dropdown = document.getElementById('fieldSuggestions')
                            if (dropdown) dropdown.style.display = 'block'
                          }
                        }}
                        onBlur={() => {
                          setTimeout(() => {
                            const dropdown = document.getElementById('fieldSuggestions')
                            if (dropdown) dropdown.style.display = 'none'
                          }, 200)
                        }}
                      />
                      
                      {/* Autocomplete dropdown */}
                      <div 
                        id="fieldSuggestions"
                        className="absolute top-full left-0 right-0 z-50 mt-1 max-h-32 overflow-y-auto rounded border border-white/10 bg-neutral-800 shadow-lg text-sm"
                        style={{display: 'none'}}
                      >
                        <button 
                          type="button" 
                          className="w-full px-3 py-2 text-left hover:bg-neutral-700 text-neutral-200 border-b border-white/10"
                          onClick={() => {
                            setRuleFieldQuery('*')
                            const dropdown = document.getElementById('fieldSuggestions')
                            if (dropdown) dropdown.style.display = 'none'
                          }}
                        >
                          * (all fields)
                        </button>
                        
                        {/* Table field suggestions */}
                        {Object.keys(tableFieldsWithColumns).length > 0 && (
                          <>
                            <div className="px-3 py-1 text-xs text-purple-300 bg-purple-900/20 border-b border-white/10">
                              Table Fields
                            </div>
                            {Object.entries(tableFieldsWithColumns)
                              .filter(([fieldName]) => ruleFieldQuery === '' || fieldName.toLowerCase().includes(ruleFieldQuery.toLowerCase()))
                              .slice(0, 3)
                              .map(([fieldName, columns]) => (
                                <button
                                  key={fieldName}
                                  type="button"
                                  className="w-full px-3 py-2 text-left hover:bg-neutral-700 text-purple-200 border-b border-white/10"
                                  onClick={() => {
                                    setRuleFieldQuery(`${fieldName}.*`)
                                    setSelectedTableField(fieldName)
                                    setSelectedColumn('*')
                                    const dropdown = document.getElementById('fieldSuggestions')
                                    if (dropdown) dropdown.style.display = 'none'
                                  }}
                                >
                                  {fieldName}.* ({columns.length} columns)
                                </button>
                              ))}
                          </>
                        )}
                        
                        {/* Regular field suggestions */}
                        {availableFields
                          .filter(f => ruleFieldQuery === '' || f.toLowerCase().includes(ruleFieldQuery.toLowerCase()))
                          .filter(f => !Object.keys(tableFieldsWithColumns).includes(f)) // Exclude table fields
                          .slice(0, 6)
                          .map((field) => (
                            <button
                              key={field}
                              type="button"
                              className="w-full px-3 py-2 text-left hover:bg-neutral-700 text-neutral-200 border-b border-white/10 last:border-b-0"
                              onClick={() => {
                                setRuleFieldQuery(field)
                                setSelectedTableField('')
                                setSelectedColumn('*')
                                const dropdown = document.getElementById('fieldSuggestions')
                                if (dropdown) dropdown.style.display = 'none'
                              }}
                            >
                              {field}
                            </button>
                          ))}
                      </div>
                      
                      <div className="text-[11px] text-neutral-500">
                        💡 Use <code className="bg-neutral-700 px-1 rounded">fieldName.columnName</code> or the selectors below for table columns
                      </div>
                    </div>
                    
                    {/* Table Field Selector */}
                    <div>
                      <Label className="text-sm text-neutral-300 mb-2 block">Table Field (Optional)</Label>
                      <Select 
                        value={selectedTableField || '__none__'} 
                        onValueChange={(value: string) => {
                          const actualValue = value === '__none__' ? '' : value
                          setSelectedTableField(actualValue)
                          if (actualValue && selectedColumn !== '*') {
                            setRuleFieldQuery(`${actualValue}.${selectedColumn}`)
                          } else if (actualValue && selectedColumn === '*') {
                            setRuleFieldQuery(`${actualValue}.*`)
                          } else if (!actualValue) {
                            // Reset to manual input when "None" is selected
                            setSelectedColumn('*')
                          }
                        }}
                      >
                        <SelectTrigger className="bg-neutral-800/60 border-white/10">
                          <SelectValue placeholder="Select table field" />
                        </SelectTrigger>
                        <SelectContent className="bg-neutral-800 border-white/10">
                          <SelectItem value="__none__">None (regular fields)</SelectItem>
                          {Object.keys(tableFieldsWithColumns).map(fieldName => (
                            <SelectItem key={fieldName} value={fieldName}>
                              {fieldName} ({tableFieldsWithColumns[fieldName].length} columns)
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    
                    {/* Column Selector */}
                    <div>
                      <Label className="text-sm text-neutral-300 mb-2 block">Column (Optional)</Label>
                      <Select 
                        value={selectedColumn} 
                        onValueChange={(value: string) => {
                          setSelectedColumn(value)
                          if (selectedTableField) {
                            if (value === '*') {
                              setRuleFieldQuery(`${selectedTableField}.*`)
                            } else {
                              setRuleFieldQuery(`${selectedTableField}.${value}`)
                            }
                          }
                        }}
                        disabled={!selectedTableField}
                      >
                        <SelectTrigger className="bg-neutral-800/60 border-white/10">
                          <SelectValue placeholder="Select column" />
                        </SelectTrigger>
                        <SelectContent className="bg-neutral-800 border-white/10">
                          <SelectItem value="*">All columns</SelectItem>
                          {selectedTableField && tableFieldsWithColumns[selectedTableField]?.map(columnName => (
                            <SelectItem key={columnName} value={columnName}>
                              {columnName}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-sm text-neutral-300 mb-2 block">When to Apply</Label>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-xs text-neutral-400">Actual value is</Label>
                          <select className="w-full rounded border border-white/10 bg-neutral-800/60 px-2 py-2 text-sm mt-1" id="whenA" onChange={(e) => {
                            const customInput = document.getElementById('whenA_custom') as HTMLInputElement
                            if (customInput) customInput.style.display = e.target.value === 'custom' ? 'block' : 'none'
                          }}>
                            <option value="any">anything</option>
                            <option value="empty">empty</option>
                            <option value="null">null</option>
                            <option value="false">false</option>
                            <option value="true">true</option>
                            <option value="custom">custom value</option>
                          </select>
                          <Input id="whenA_custom" placeholder="Enter custom value" className="mt-1 bg-neutral-800/60 border-white/10 text-xs" style={{display: 'none'}} />
                        </div>
                        <div>
                          <Label className="text-xs text-neutral-400">Expected value is</Label>
                          <select className="w-full rounded border border-white/10 bg-neutral-800/60 px-2 py-2 text-sm mt-1" id="whenE" onChange={(e) => {
                            const customInput = document.getElementById('whenE_custom') as HTMLInputElement
                            if (customInput) customInput.style.display = e.target.value === 'custom' ? 'block' : 'none'
                          }}>
                            <option value="any">anything</option>
                            <option value="empty">empty</option>
                            <option value="null">null</option>
                            <option value="false">false</option>
                            <option value="true">true</option>
                            <option value="custom">custom value</option>
                          </select>
                          <Input id="whenE_custom" placeholder="Enter custom value" className="mt-1 bg-neutral-800/60 border-white/10 text-xs" style={{display: 'none'}} />
                        </div>
                      </div>
                    </div>
                  </div>
                  
                  <div className="grid grid-cols-3 gap-4 items-end">
                    <div>
                      <Label className="text-xs text-neutral-400 mb-1 block">Comparison method</Label>
                      <select className="w-full rounded border border-white/10 bg-neutral-800/60 px-2 py-2 text-sm" id="comparator" onChange={(e) => {
                        const thresholdInput = document.getElementById('threshold') as HTMLInputElement
                        const containsDir = document.getElementById('containsDir') as HTMLSelectElement
                        if (containsDir) {
                          containsDir.style.display = e.target.value === 'contains' ? 'block' : 'none'
                          // Check if fuzzy is selected and show threshold
                          if (e.target.value === 'contains' && thresholdInput) {
                            setTimeout(() => {
                              thresholdInput.style.display = containsDir.value === 'fuzzy' ? 'block' : 'none'
                            }, 0)
                          }
                        }
                        if (thresholdInput) {
                          thresholdInput.style.display = e.target.value === 'levenshtein' ? 'block' : 'none'
                        }
                      }}>
                        <option value="equals">Exact match</option>
                        <option value="regex">Regex pattern</option>
                        <option value="levenshtein">Similarity (Levenshtein)</option>
                        <option value="contains">Contains (substring)</option>
                      </select>
                      <Input id="threshold" type="number" min="0" max="1" step="0.01" placeholder="0.7" className="mt-1 bg-neutral-800/60 border-white/10 text-xs" style={{display: 'none'}} />
                      <select id="containsDir" className="mt-1 w-full rounded border border-white/10 bg-neutral-800/60 px-2 py-2 text-xs" style={{display: 'none'}} onChange={(e) => {
                        const thresholdInput = document.getElementById('threshold') as HTMLInputElement
                        if (thresholdInput) thresholdInput.style.display = e.target.value === 'fuzzy' ? 'block' : 'none'
                      }}>
                        <option value="either">Either contains the other</option>
                        <option value="expectedInActual">Actual contains expected</option>
                        <option value="actualInExpected">Expected contains actual</option>
                        <option value="fuzzy">Fuzzy substring (allows extra text)</option>
                      </select>
                    </div>
                    <div>
                      <Label className="text-xs text-neutral-400 mb-1 block">Then treat as</Label>
                      <select className="w-full rounded border border-white/10 bg-neutral-800/60 px-2 py-2 text-sm" id="treatAs">
                        <option value="match">✓ Match</option>
                        <option value="mismatch">✗ Mismatch</option>
                      </select>
                    </div>
                    <div className="flex justify-end">
                      <Button
                        className="bg-emerald-600 hover:bg-emerald-700 text-white px-6"
                        disabled={!ruleFieldQuery.trim()}
                        onClick={() => {
                          const wa = (document.getElementById('whenA') as HTMLSelectElement).value
                          const we = (document.getElementById('whenE') as HTMLSelectElement).value
                          const treatAs = (document.getElementById('treatAs') as HTMLSelectElement).value as FieldRule['treatAs']
                          const comparator = (document.getElementById('comparator') as HTMLSelectElement).value as FieldRule['comparator']
                          const thresholdStr = (document.getElementById('threshold') as HTMLInputElement).value
                          const threshold = thresholdStr ? Number(thresholdStr) : undefined
                          const containsDir = (document.getElementById('containsDir') as HTMLSelectElement).value as any
                          const removeChars = (document.getElementById('rule_remove_chars') as HTMLInputElement)?.value
                          const whenACustom = (document.getElementById('whenA_custom') as HTMLInputElement).value
                          const whenECustom = (document.getElementById('whenE_custom') as HTMLInputElement).value
                          const pattern = ruleFieldQuery.trim()
                          const next = [...(localConfig.rules || []), { 
                            pattern, 
                            whenActual: wa as any, 
                            andExpected: we as any, 
                            comparator,
                            threshold,
                            containsDirection: containsDir,
                            removeChars: removeChars || undefined,
                            actualCustom: whenACustom || undefined,
                            expectedCustom: whenECustom || undefined,
                            treatAs 
                          }]
                          setLocalConfig({ ...localConfig, rules: next })
                          setRuleFieldQuery('')
                        }}
                      >
                        Add Rule
                      </Button>
                    </div>
                  </div>
                <div className="mt-2">
                  <Label className="text-xs text-neutral-400 mb-1 block">Ignore characters (rule)</Label>
                  <Input id="rule_remove_chars" placeholder=",-/()" className="bg-neutral-800/60 border-white/10 text-xs" />
                </div>
                  
                  <div className="text-xs text-neutral-500">
                    {ruleFieldQuery && (
                      <>
                        Will apply to {
                          (() => {
                            // Special handling for table column patterns
                            if (ruleFieldQuery.includes('.')) {
                              const [fieldPart, columnPart] = ruleFieldQuery.split('.')
                              
                              if (fieldPart === '*') {
                                // *.columnName - count all tables that have this column
                                const matchingTables = Object.entries(tableFieldsWithColumns)
                                  .filter(([_, columns]) => columns.includes(columnPart))
                                  .length
                                return `"${columnPart}" column in ${matchingTables} table(s)`
                              } else if (columnPart === '*') {
                                // tableName.* - all columns in specific table
                                const columnCount = tableFieldsWithColumns[fieldPart]?.length || 0
                                return `all ${columnCount} columns in "${fieldPart}"`
                              } else {
                                // tableName.columnName - specific column
                                const hasColumn = tableFieldsWithColumns[fieldPart]?.includes(columnPart)
                                return hasColumn ? `"${columnPart}" column in "${fieldPart}"` : `"${ruleFieldQuery}" (not found)`
                              }
                            } else {
                              // Regular field pattern
                              try {
                                const pattern = ruleFieldQuery === '*' ? '.*' : ruleFieldQuery.replace(/\*/g, '.*')
                                const re = new RegExp(pattern, 'i')
                                const matchCount = availableFields.filter(f => re.test(f)).length
                                return `${matchCount} field(s)`
                              } catch {
                                const q = ruleFieldQuery.toLowerCase()
                                const matchCount = availableFields.filter(f => f.toLowerCase().includes(q)).length
                                return `${matchCount} field(s)`
                              }
                            }
                          })()
                        }
                      </>
                    )}
                  </div>
                </div>

                {/* Show active rules */}
                {(localConfig.rules || []).length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label className="text-sm text-neutral-300">Active Rules ({(localConfig.rules || []).length})</Label>
                      {ruleIssues.length > 0 && (
                        <span className="text-xs text-amber-300">Conflicts detected — fix to enable Save</span>
                      )}
                    </div>
                    {(localConfig.rules || []).map((r, i) => {
                      const isConflict = conflictRuleIndexes.has(i)
                      return (
                      <div key={i} className={`flex items-center justify-between rounded border ${isConflict ? 'border-rose-400/40' : 'border-white/10'} ${isConflict ? 'bg-rose-900/20' : 'bg-neutral-800/50'} px-3 py-2`}>
                        <div className="text-sm">
                          <span className="font-mono text-purple-300 bg-purple-900/30 px-2 py-1 rounded mr-2">{r.pattern}</span>
                          <span className="text-neutral-400">
                            when actual is <span className="text-blue-300">{r.whenActual === 'custom' ? `custom(${r.actualCustom})` : r.whenActual || 'any'}</span> and expected is <span className="text-blue-300">{r.andExpected === 'custom' ? `custom(${r.expectedCustom})` : r.andExpected || 'any'}</span>
                            {r.comparator && r.comparator !== 'equals' && (
                              <span className="text-cyan-300"> via {r.comparator}{r.threshold ? `(${r.threshold})` : ''}{r.comparator === 'contains' && r.containsDirection ? ` [${r.containsDirection}]` : ''}</span>
                            )}
                            {r.removeChars && (
                              <span className="text-purple-300"> strip[{r.removeChars}]</span>
                            )}
                            → <span className={r.treatAs === 'match' ? 'text-emerald-300' : 'text-red-300'}>{r.treatAs === 'match' ? '✓ Match' : '✗ Mismatch'}</span>
                            {isConflict && <span className="ml-2 text-rose-300">conflict</span>}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            className="text-neutral-300 hover:text-neutral-100 p-1 disabled:opacity-30"
                            onClick={() => moveRule(i, i - 1)}
                            disabled={i === 0}
                            title="Move up"
                          >
                            <ArrowUp size={16} />
                          </button>
                          <button
                            className="text-neutral-300 hover:text-neutral-100 p-1 disabled:opacity-30"
                            onClick={() => moveRule(i, i + 1)}
                            disabled={i === (localConfig.rules?.length || 1) - 1}
                            title="Move down"
                          >
                            <ArrowDown size={16} />
                          </button>
                          <button
                            className="text-blue-300 hover:text-blue-200 p-1"
                            onClick={() => editRuleAt(i)}
                            title="Edit rule"
                          >
                            <Pencil size={16} />
                          </button>
                          <button 
                            className="text-red-400 hover:text-red-300 p-1" 
                            onClick={() => setLocalConfig({ ...localConfig, rules: (localConfig.rules || []).filter((_, x) => x !== i) })}
                            title="Remove rule"
                          >
                            <Trash2 size={16}/>
                          </button>
                        </div>
                      </div>
                    )})}
                    {ruleIssues.length > 0 && (
                      <div className="rounded border border-amber-400/30 bg-amber-900/20 p-2 text-xs text-amber-200">
                        <div className="font-medium mb-1">Rule conflicts</div>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {ruleIssues.map((msg, idx) => (<li key={idx}>{msg}</li>))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
               </div>
            </div>

            {/* Summary */}
            <div className="bg-neutral-900/50 p-6 rounded-lg border border-white/10">
              <div className="flex items-center gap-3 mb-4">
                <FileCheck2 className="w-5 h-5 text-emerald-400"/>
                <h3 className="text-xl font-semibold text-neutral-100">Configuration Summary</h3>
              </div>
              <div className="grid grid-cols-3 gap-4 text-center">
                <div>
                  <p className="text-2xl font-bold text-red-400">{localConfig.ignoredFields.length}</p>
                  <p className="text-xs text-neutral-400">Ignored Fields</p>
                </div>
                <div>
                  <p className="text-2xl font-bold text-cyan-400">{Object.values(localConfig.normalizationOptions).filter(Boolean).length}/4</p>
                  <p className="text-xs text-neutral-400">Normalizations</p>
                </div>
                <div>
                  <p className="text-2xl font-bold text-purple-400">{(localConfig.rules || []).length}</p>
                  <p className="text-xs text-neutral-400">Custom Rules</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="flex-shrink-0 flex justify-end gap-3 p-4 border-t border-white/10 bg-neutral-950">
          <Button variant="outline" onClick={onClose} className="bg-neutral-800 text-neutral-100 hover:bg-neutral-700 border border-white/10 px-6">
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={ruleIssues.length > 0} className="bg-emerald-700 text-white hover:bg-emerald-600 disabled:opacity-50 disabled:cursor-not-allowed px-8 font-semibold">
            Save Configuration
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
