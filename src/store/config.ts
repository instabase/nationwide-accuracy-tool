import { useEffect, useState } from 'react'
import type { AppConfig } from '@/lib/types'

const STORAGE_KEY = 'accuracy_tool_config_v1'

const defaultConfig: AppConfig = {
  runIds: [],
  goldenRunIds: [],
  useGoldenRuns: false,
  documentsFolder: '',
  goldensPath: '',
  baseUrl: '',
  token: '',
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
}

export function useConfig() {
  const [config, setConfig] = useState<AppConfig>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      return raw ? { ...defaultConfig, ...JSON.parse(raw) } : defaultConfig
    } catch {
      return defaultConfig
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config))
    } catch {
      /* ignore */
    }
  }, [config])

  return { config, setConfig }
}


