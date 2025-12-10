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
    
    if (Array.isArray(json.files)) allFiles.push(...json.files)
    if (!json.has_more || !json.files?.length) break
    
    fileOffset += json.files.length
    // Removed verbose log
  }
  return { files: allFiles }
}


