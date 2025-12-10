// Web Worker to run heavy comparisons off the main thread
// Note: Vite supports module workers; paths use the @ alias defined in vite.config.ts

import type { DocumentSplit, SplitComparison, TableCompareMode, RowMatchConfig } from '@/lib/types'
import { compareSplits, calculateAccuracyMetrics } from '@/lib/splits'

type Job = {
  id: number
  actualSplits: DocumentSplit[]
  expectedSplits: DocumentSplit[]
  tableCompareMode: TableCompareMode
  tableCompareConfig: RowMatchConfig
  stringCompare?: import('@/lib/types').StringCompareConfig
  fieldRules?: import('@/lib/types').FieldRule[]
  tableMetricsGranularity?: 'field' | 'auto'
  listCompareMode?: import('@/lib/types').ListCompareMode
}

type Result = {
  id: number
  splitComparisons: SplitComparison[]
  metrics: ReturnType<typeof calculateAccuracyMetrics>
}

self.onmessage = (ev: MessageEvent<Job>) => {
  try {
    const {
      id,
      actualSplits,
      expectedSplits,
      tableCompareMode,
      tableCompareConfig,
      stringCompare,
      fieldRules,
      tableMetricsGranularity,
      listCompareMode
    } = ev.data

    const splitComparisons = compareSplits(
      actualSplits,
      expectedSplits,
      tableCompareMode,
      tableCompareConfig,
      stringCompare,
      fieldRules,
      tableMetricsGranularity || 'auto',
      listCompareMode || 'element'
    )

    const metrics = calculateAccuracyMetrics(splitComparisons, tableMetricsGranularity || 'auto')
    const out: Result = { id, splitComparisons, metrics }
    ;(self as any).postMessage(out)
  } catch (e) {
    // In case of an error, still respond to allow main thread to recover
    try {
      ;(self as any).postMessage({ id: ev.data?.id, error: (e as Error)?.message || 'worker_error' })
    } catch {}
  }
}


