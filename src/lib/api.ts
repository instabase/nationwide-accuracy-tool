type FetchRunOptions = {
  baseUrl: string
  token: string
  runId: string
  ibContext?: string
  includeConfidence?: boolean
  includeValidation?: boolean
  includeSourceInfo?: boolean
}

export async function fetchRunResults(opts: FetchRunOptions) {
  const url = new URL(`/api/v2/apps/runs/${encodeURIComponent(opts.runId)}/results`, opts.baseUrl)
  if (opts.includeConfidence) url.searchParams.set('include_confidence_scores', 'true')
  if (opts.includeValidation) url.searchParams.set('include_validation_results', 'true')
  if (opts.includeSourceInfo) url.searchParams.set('include_source_info', 'true')

  const headers: Record<string, string> = {
    Authorization: `Bearer ${opts.token}`,
  }
  
  if (opts.ibContext) {
    headers['IB-Context'] = opts.ibContext
  }

  const res = await fetch(url.toString(), { headers })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Failed to fetch run results: ${res.status} ${res.statusText} ${text}`)
  }
  return res.json()
}

// Pagination helper - batch fetch to reduce calls
export async function fetchAllRunResults(opts: FetchRunOptions) {
  let fileOffset = 0
  const allFiles: any[] = []
  const batchSize = 100 // Fetch more at once to reduce calls
  let caseInfo: CaseManagementResult | null = null
  
  for (;;) {
    const url = new URL(`/api/v2/apps/runs/${encodeURIComponent(opts.runId)}/results`, opts.baseUrl)
    url.searchParams.set('file_offset', String(fileOffset))
    url.searchParams.set('limit', String(batchSize)) // Request larger batches
    if (opts.includeConfidence) url.searchParams.set('include_confidence_scores', 'true')
    if (opts.includeValidation) url.searchParams.set('include_validation_results', 'true')
    if (opts.includeSourceInfo) url.searchParams.set('include_source_info', 'true')
    
    const headers: Record<string, string> = {
      Authorization: `Bearer ${opts.token}`
    }
    
    if (opts.ibContext) {
      headers['IB-Context'] = opts.ibContext
    }
    
    const res = await fetch(url.toString(), { headers })
    if (!res.ok) throw new Error(`Failed to fetch run results: ${res.status}`)
    const json = await res.json()
    
    // Extract case_info from the first response (it's at root level, not paginated)
    if (fileOffset === 0 && json.case_info && json.case_info.fields) {
      caseInfo = {
        fields: json.case_info.fields,
        ...json.case_info
      }
    }
    
    if (Array.isArray(json.files)) allFiles.push(...json.files)
    if (!json.has_more || !json.files?.length) break
    
    fileOffset += json.files.length
    // Removed verbose log
  }
  return { files: allFiles, caseInfo }
}

// Case Management Results
type FetchCaseManagementOptions = {
  baseUrl: string
  token: string
  runId: string
  ibContext?: string
  includeReviewResults?: boolean
}

export type CaseManagementField = {
  name: string
  value: unknown
  edit_history?: Array<{
    timestamp?: string
    user?: string
    value?: unknown
    [key: string]: unknown
  }>
  [key: string]: unknown
}

export type CaseManagementResult = {
  fields: CaseManagementField[]
  [key: string]: unknown
}

/**
 * Fetches case management (case_info) results from the API
 * Case management fields are Cross Class fields located in 'case_info' -> 'fields'
 */
export async function fetchCaseManagementResults(opts: FetchCaseManagementOptions): Promise<CaseManagementResult | null> {
  const url = new URL(`/api/v2/apps/runs/${encodeURIComponent(opts.runId)}/results`, opts.baseUrl)
  
  // Optionally include review results to get edit history
  if (opts.includeReviewResults) {
    url.searchParams.set('include_review_results', 'true')
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${opts.token}`,
  }
  
  if (opts.ibContext) {
    headers['IB-Context'] = opts.ibContext
  }

  const res = await fetch(url.toString(), { headers })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Failed to fetch case management results: ${res.status} ${res.statusText} ${text}`)
  }
  
  const data = await res.json()
  const caseInfo = data.case_info

  if (!caseInfo || !caseInfo.fields) {
    return null
  }

  return {
    fields: caseInfo.fields,
    ...caseInfo
  }
}

/**
 * Fetches case management results for multiple run IDs
 * Returns a map of runId -> case management result
 */
export async function fetchAllCaseManagementResults(
  opts: Omit<FetchCaseManagementOptions, 'runId'> & { runIds: string[] }
): Promise<Record<string, CaseManagementResult | null>> {
  const results: Record<string, CaseManagementResult | null> = {}
  
  for (const runId of opts.runIds) {
    try {
      const result = await fetchCaseManagementResults({
        ...opts,
        runId
      })
      results[runId] = result
      
      // Add small delay to avoid rate limits
      if (opts.runIds.indexOf(runId) < opts.runIds.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 500))
      }
    } catch (error) {
      console.error(`Failed to fetch case management for run ${runId}:`, error)
      results[runId] = null
    }
  }
  
  return results
}


