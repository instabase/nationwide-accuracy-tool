import { createContext, useContext, useMemo, useRef } from 'react'
import type { ReactNode } from 'react'
import { useResults } from './results'
import { useConfig } from './config'
import type { TableCompareMode, RowMatchConfig, StringCompareConfig, FieldRule } from '@/lib/types'

// Type for the results hook return value
export type UseResultsReturn = ReturnType<typeof useResults>

const ResultsContext = createContext<UseResultsReturn | null>(null)

type ResultsProviderProps = {
  children: ReactNode
}

/**
 * Provider component that creates a single shared instance of useResults.
 * All child components will share the same state, eliminating the need for
 * manual synchronization.
 */
export function ResultsProvider({ children }: ResultsProviderProps) {
  const { config } = useConfig()
  
  // Get config values with defaults and memoize to prevent unnecessary recomputations
  const tableCompareMode: TableCompareMode = config.tableCompareMode || 'cell'
  
  // Memoize array joins to avoid creating new strings on every render
  const keyColumnsKey = useMemo(() => {
    return config.tableCompareConfig?.keyColumns?.join(',') ?? ''
  }, [config.tableCompareConfig?.keyColumns])
  
  const similarityColumnsKey = useMemo(() => {
    return config.tableCompareConfig?.similarityColumns?.join(',') ?? ''
  }, [config.tableCompareConfig?.similarityColumns])
  
  // Memoize tableCompareConfig to avoid creating new object references when content is unchanged
  const tableCompareConfig: RowMatchConfig | undefined = useMemo(() => {
    return config.tableCompareConfig
  }, [
    config.tableCompareConfig?.strategy,
    config.tableCompareConfig?.similarityThreshold,
    keyColumnsKey,
    similarityColumnsKey
  ])
  
  // Memoize stringCompare to avoid creating new object references when content is unchanged
  const stringCompare: StringCompareConfig | undefined = useMemo(() => {
    return config.stringCompare
  }, [
    config.stringCompare?.mode,
    config.stringCompare?.threshold,
    config.stringCompare?.caseInsensitive,
    config.stringCompare?.trim,
    config.stringCompare?.normalizeWhitespace,
    config.stringCompare?.ignoreLeadingZeros,
    config.stringCompare?.containsDirection,
    config.stringCompare?.ignoreChars
  ])
  
  // Memoize fieldRules array to avoid creating new array references when content is unchanged
  // Use a ref to store the previous array and its stringified version for comparison
  const fieldRulesRef = useRef<{ array: FieldRule[] | undefined; string: string }>({
    array: config.fieldRules,
    string: config.fieldRules ? JSON.stringify(config.fieldRules) : ''
  })
  
  const fieldRules: FieldRule[] | undefined = useMemo(() => {
    const currentString = config.fieldRules ? JSON.stringify(config.fieldRules) : ''
    
    // If content is the same, return the previous array reference to maintain stability
    if (currentString === fieldRulesRef.current.string) {
      return fieldRulesRef.current.array
    }
    
    // Content changed, update ref and return new array
    fieldRulesRef.current = {
      array: config.fieldRules,
      string: currentString
    }
    return config.fieldRules
  }, [config.fieldRules])
  
  const tableMetricsGranularity: 'field' | 'auto' = config.tableMetricsGranularity || 'auto'
  const listCompareMode = config.listCompareMode || 'element'

  // Create single instance of useResults - this will be shared across all components
  const results = useResults(
    tableCompareMode,
    tableCompareConfig,
    stringCompare,
    fieldRules,
    tableMetricsGranularity,
    listCompareMode
  )

  return (
    <ResultsContext.Provider value={results}>
      {children}
    </ResultsContext.Provider>
  )
}

/**
 * Hook to access the shared results state.
 * Must be used within a ResultsProvider.
 */
export function useResultsContext(): UseResultsReturn {
  const context = useContext(ResultsContext)
  if (!context) {
    throw new Error('useResultsContext must be used within ResultsProvider')
  }
  return context
}

