export type AppConfig = {
  runIds: string[] // Support multiple run IDs
  goldenRunIds?: string[] // Support golden run IDs instead of Excel
  useGoldenRuns?: boolean // Whether to use golden run IDs or Excel
  documentsFolder: string
  goldensPath: string
  baseUrl?: string
  token?: string
  ibContext?: string // IB-Context header for Instabase API
  includeConfidence?: boolean
  includeValidation?: boolean
  includeSourceInfo?: boolean
  runtimeConfigJson?: string
  // UI level filters
  ignoredDocuments?: string[]
  // Table comparison settings
  tableCompareMode?: TableCompareMode
  tableCompareConfig?: RowMatchConfig
  tableMetricsGranularity?: 'field' | 'auto' // 'field' = 1 table = 1 unit, 'auto' = count cells/rows based on mode
  // List comparison settings
  listCompareMode?: ListCompareMode // 'whole' = compare list as single unit, 'element' = compare each element with dot notation
  listCompareConfig?: ListCompareConfig
  // String/Scalar comparison settings
  stringCompare?: StringCompareConfig
  // Per-field/column rules
  fieldRules?: FieldRule[]
}

export type ValueType = 'string' | 'number' | 'list' | 'json' | 'table'

export type DocumentClass = 'W2' | 'Paystub' | '1099' | 'Schedule_C' | 'Driver_License' | 'Wage_And_Tax_Statement' | 'Other'

export type DocumentSplit = {
  splitId: string
  documentKey: string
  className: string // Raw class name from API
  normalizedClass: DocumentClass // Normalized class
  pageNumbers: number[]
  pageRange: string // "1-2", "3-5"
  fields: Record<string, unknown>
  validations?: Record<string, boolean>
}

export type GoldenField = {
  documentKey: string
  splitId?: string // Optional split association
  fieldName: string
  valueType: ValueType
  expected: unknown
}

export type RunField = {
  documentKey: string
  splitId: string // Required for splits
  fieldName: string
  valueType: ValueType
  actual: unknown
  confidence?: number
  validations?: Record<string, boolean>
}

export type FieldComparisonStatus = 'match' | 'mismatch' | 'missing' | 'extra'

export type SplitComparisonStatus = 'correct' | 'incorrect' | 'missing' | 'extra'

export type FieldComparison = {
  documentKey: string
  splitId?: string
  fieldName: string
  valueType: ValueType
  status: FieldComparisonStatus
  diff?: unknown
  actual?: unknown
  expected?: unknown
  confidence?: number
  // Split-level context
  splitStatus?: SplitComparisonStatus
  classStatus?: SplitComparisonStatus
}

export type SplitComparison = {
  documentKey: string
  actualSplit?: DocumentSplit
  expectedSplit?: DocumentSplit
  
  // Three-tier validation
  splitValidation: boolean    // Page range correct?
  classValidation: boolean    // Class correct (only if split correct)?
  fieldValidations: Record<string, boolean>
  
  // Derived status
  splitStatus: SplitComparisonStatus
  classStatus: SplitComparisonStatus
  overallStatus: Confusion
  fieldComparisons: FieldComparison[]
}

export type Confusion = 'TP' | 'TN' | 'FP' | 'FN'

export type AccuracyMetrics = {
  splitAccuracy: number
  classAccuracy: number
  fieldAccuracy: number
  totalSplits: number
  totalClasses: number
  totalFields: number
}

// Table comparison types
export type TableValueRow = Record<string, unknown>
export type TableValue = TableValueRow[]

export type TableCompareMode = 'whole' | 'cell' | 'row'
export type RowMatchStrategy = 'key' | 'auto' | 'similarity'

export type RowMatchConfig = {
  strategy: RowMatchStrategy
  keyColumns?: string[]
  similarityColumns?: string[]
  similarityThreshold?: number // 0..1
}

export type CellStatus = 'match' | 'mismatch' | 'missing' | 'extra'

export type TableRowPair = {
  actual?: TableValueRow
  expected?: TableValueRow
  cells: Array<{ column: string; status: CellStatus }>
}

export type ColumnMetric = {
  total: number
  correct: number
  fp: number
  fn: number
  tn: number
}

export type TableValidationResult = {
  isValid: boolean
  structureValid: boolean // Table structure is valid (array of objects)
  schemaValid: boolean // Expected columns exist
  dataTypeValid: boolean // Data types are consistent
  issues: string[] // List of validation issues
}

export type TableComparisonResult = {
  mode: TableCompareMode
  config: RowMatchConfig
  columns: string[]
  validation: {
    actual: TableValidationResult
    expected: TableValidationResult
    comparison: TableValidationResult // Overall comparison validation
  }
  summary: {
    rowsTotal: number
    rowsMatched: number
    cellsTotal: number
    cellsCorrect: number
    cellsFp?: number // False positives (wrong values in actual)
    cellsFn?: number // False negatives (missing values in actual)
  }
  rowPairs: TableRowPair[]
  unmatchedActual: TableValueRow[]
  unmatchedExpected: TableValueRow[]
  columnMetrics: Record<string, ColumnMetric>
  explanations: string[]
}

// List comparison config
export type ListCompareMode = 'whole' | 'element'

export type ListCompareConfig = {
  mode: ListCompareMode
  // Whether to use dot notation for multilevel lists (default: true)
  useDotNotation?: boolean
  // Maximum depth for nested list comparison (default: 10)
  maxDepth?: number
}

// String comparison config
export type StringCompareMode = 'exact' | 'levenshtein' | 'contains'

export type StringCompareConfig = {
  mode: StringCompareMode
  threshold?: number // 0..1 similarity threshold for levenshtein
  caseInsensitive?: boolean
  trim?: boolean
  normalizeWhitespace?: boolean
  ignoreLeadingZeros?: boolean
  // For mode === 'contains': which side may contain the other
  // 'either' means treat as match if either actual contains expected or expected contains actual
  // 'fuzzy' means use fuzzy substring matching (allows extra text around matched portion)
  containsDirection?: 'actualInExpected' | 'expectedInActual' | 'either' | 'fuzzy'
  // Characters to remove from strings before comparing (treated as a character set)
  // Example: ",-/()" will strip commas, dashes, slashes and parentheses
  ignoreChars?: string
}

// Per-field/column rule allowing alternative correctness conditions
export type FieldRule = {
  // Glob-like or regex-as-string to match fields; for table columns use fieldName.column
  pattern: string
  whenActual?: 'empty' | 'null' | 'false' | 'true' | 'any' | 'custom'
  andExpected?: 'empty' | 'null' | 'false' | 'true' | 'any' | 'custom'
  // Used when whenActual/andExpected === 'custom'
  actualCustom?: string
  expectedCustom?: string
  comparator?: 'equals' | 'regex' | 'levenshtein' | 'contains'
  threshold?: number // for levenshtein custom comparator
  // For comparator === 'contains'
  containsDirection?: 'actualInExpected' | 'expectedInActual' | 'either' | 'fuzzy'
  // Optional per-rule additional characters to remove before evaluating this rule
  removeChars?: string
  treatAs?: 'match' | 'mismatch'
}
