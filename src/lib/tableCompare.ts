import type { TableValue, TableValueRow, TableComparisonResult, TableCompareMode, RowMatchConfig, CellStatus, StringCompareConfig, FieldRule, TableValidationResult } from './types'
import { normalizeTableFormat } from './tableFormatConverter'

function normalizeValue(v: unknown): unknown {
  if (v === null || v === undefined) return ''
  if (typeof v === 'string') {
    const t = v.trim()
    // try number
    const n = Number(t)
    if (!Number.isNaN(n) && /^-?\d+(\.\d+)?$/.test(t)) return n
    return t
  }
  return v
}

function sortObjectDeep(value: any): any {
  if (Array.isArray(value)) return value.map(sortObjectDeep)
  if (value && typeof value === 'object') {
    return Object.keys(value)
      .sort()
      .reduce((acc: any, key: string) => {
        acc[key] = sortObjectDeep(value[key])
        return acc
      }, {})
  }
  return value
}

function toComparableString(v: unknown): string {
  const nv = normalizeValue(v)
  if (nv === '') return ''
  if (typeof nv === 'number' || typeof nv === 'boolean') return String(nv)
  if (typeof nv === 'string') return nv
  if (Array.isArray(nv) || (nv && typeof nv === 'object')) return JSON.stringify(sortObjectDeep(nv))
  return String(nv)
}

// Simple cache for deepNormalizeForCompare to avoid redundant work
const normalizeCache = new Map<string, any>()
const MAX_CACHE_SIZE = 10000

// Deep-normalize objects/arrays for comparison.
// - Treat null and undefined as empty string
// - Apply string normalization options
// - Sort object keys consistently
// - Normalize single-element arrays to their value for flexible comparison
// - Smart string-to-array matching: "Chris and Robin" matches ["Chris", "Robin"]
function deepNormalizeForCompare(value: any, stringCfg?: StringCompareConfig): any {
  // Quick cache check for primitives (most common case)
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    const cacheKey = JSON.stringify([value, stringCfg])
    const cached = normalizeCache.get(cacheKey)
    if (cached !== undefined) return cached
    
    const result = _deepNormalizeForCompareUncached(value, stringCfg)
    
    // Limit cache size to prevent memory issues
    if (normalizeCache.size < MAX_CACHE_SIZE) {
      normalizeCache.set(cacheKey, result)
    }
    return result
  }
  
  return _deepNormalizeForCompareUncached(value, stringCfg)
}

function _deepNormalizeForCompareUncached(value: any, stringCfg?: StringCompareConfig): any {
  const normalizeString = (s: string): string => {
    let out = s
    if (stringCfg?.trim) out = out.trim()
    if (stringCfg?.normalizeWhitespace) out = out.replace(/\s+/g, ' ')
    if (stringCfg?.caseInsensitive) out = out.toLowerCase()
    if (stringCfg?.ignoreChars && stringCfg.ignoreChars.length > 0) {
      const escape = (ch: string) => ch.replace(/[\\\]\[\-^]/g, (m) => `\\${m}`)
      const charClass = `[${Array.from(new Set(stringCfg.ignoreChars.split(''))).map(escape).join('')}]`
      out = out.replace(new RegExp(charClass, 'g'), '')
    }
    return out
  }
  
  // Helper to split a string into array based on common delimiters
  const splitNameString = (s: string): string[] => {
    // Try common delimiters: " and ", ", ", " & ", "/"
    // Priority order: " and " first, then ", " (comma+space), then " & ", then "/"
    let parts: string[] = []
    
    if (s.includes(' and ')) {
      parts = s.split(' and ')
    } else if (s.includes(', ')) {
      parts = s.split(', ')
    } else if (s.includes(' & ')) {
      parts = s.split(' & ')
    } else if (s.includes('/')) {
      parts = s.split('/')
    } else {
      return [s] // No delimiter found, return as single element
    }
    
    // Trim each part and filter out empty strings
    return parts.map(p => p.trim()).filter(p => p.length > 0)
  }
  
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') {
    const normalized = normalizeString(value)
    // Check if it looks like a multi-name string (contains delimiters)
    if (normalized.includes(' and ') || normalized.includes(', ') || 
        normalized.includes(' & ') || normalized.includes('/')) {
      // Split into array for flexible comparison with array values
      const splitResult = splitNameString(normalized).map(normalizeString)
      
      
      return splitResult
    }
    return normalized
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (Array.isArray(value)) {
    // Normalize single-element arrays to their value for comparison flexibility
    if (value.length === 1) {
      return _deepNormalizeForCompareUncached(value[0], stringCfg)
    }
    return value.map(v => _deepNormalizeForCompareUncached(v, stringCfg))
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort()
    const out: Record<string, any> = {}
    for (const k of keys) out[k] = _deepNormalizeForCompareUncached(value[k], stringCfg)
    return out
  }
  return value
}

// Levenshtein similarity (1 - normalized distance)
function levenshteinSimilarity(a: string, b: string): number {
  const m = a.length, n = b.length
  if (m === 0 && n === 0) return 1
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0))
  for (let i = 0; i <= m; i++) dp[i][0] = i
  for (let j = 0; j <= n; j++) dp[0][j] = j
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      )
    }
  }
  const dist = dp[m][n]
  const maxLen = Math.max(1, m, n)
  return 1 - dist / maxLen
}

// Find longest common substring between two strings
function longestCommonSubstring(a: string, b: string): { length: number; ratio: number } {
  const m = a.length, n = b.length
  if (m === 0 || n === 0) return { length: 0, ratio: 0 }
  
  let maxLen = 0
  
  // Use dynamic programming to find longest common substring
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0))
  
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1
        if (dp[i][j] > maxLen) {
          maxLen = dp[i][j]
        }
      } else {
        dp[i][j] = 0
      }
    }
  }
  
  // Calculate ratio: how much of the shorter string is covered by the common substring
  const minLen = Math.min(m, n)
  const ratio = minLen > 0 ? maxLen / minLen : 0
  
  return { length: maxLen, ratio }
}

// Token-based fuzzy matching: split by whitespace and check word overlap
function tokenOverlapRatio(a: string, b: string): number {
  const tokensA = new Set(a.toLowerCase().split(/\s+/).filter(t => t.length > 0))
  const tokensB = new Set(b.toLowerCase().split(/\s+/).filter(t => t.length > 0))
  
  if (tokensA.size === 0 && tokensB.size === 0) return 1
  if (tokensA.size === 0 || tokensB.size === 0) return 0
  
  let intersect = 0
  for (const token of tokensA) {
    if (tokensB.has(token)) intersect++
  }
  
  const union = tokensA.size + tokensB.size - intersect
  return union > 0 ? intersect / union : 0
}

// Fuzzy substring matching: checks if a significant portion of one string appears in another
// Returns true if the match quality meets the threshold
function fuzzyContains(needle: string, haystack: string, threshold: number = 0.7): boolean {
  if (needle.length === 0) return haystack.length === 0
  if (haystack.length === 0) return false
  
  // Exact substring match
  if (haystack.includes(needle)) return true
  
  // Check longest common substring
  const lcs = longestCommonSubstring(needle, haystack)
  const minLen = Math.min(needle.length, haystack.length)
  
  // If common substring covers a significant portion of the needle, it's a match
  // We use both absolute length and ratio to handle short strings correctly
  const commonRatio = needle.length > 0 ? lcs.length / needle.length : 0
  const minLengthRatio = minLen > 0 ? lcs.length / minLen : 0
  
  // Use the better of the two ratios, but require minimum absolute length
  const matchRatio = Math.max(commonRatio, minLengthRatio)
  const hasMinLength = lcs.length >= Math.max(3, needle.length * 0.5) // At least 50% of needle or 3 chars
  
  if (matchRatio >= threshold && hasMinLength) return true
  
  // Also check token overlap for word-based matching
  const tokenRatio = tokenOverlapRatio(needle, haystack)
  const significantTokens = needle.split(/\s+/).filter(t => t.length > 2).length
  const matchedTokens = Math.floor(tokenRatio * significantTokens)
  
  // Match if token overlap meets threshold AND we have at least 2 significant words matched
  if (tokenRatio >= threshold && matchedTokens >= Math.min(2, significantTokens)) return true
  
  return false
}

export function compareCell(
  a: unknown,
  b: unknown,
  fieldName?: string,
  columnName?: string,
  stringCfg?: StringCompareConfig,
  fieldRules?: FieldRule[]
): CellStatus {
  // Optional debug logging controlled via global flag to avoid noisy logs in production
  const debugRules = (() => {
    try {
      const cfg: any = (typeof window !== 'undefined') ? (window as any).accuracyToolConfig : undefined
      return Boolean(cfg?.debugRules)
    } catch {
      return false
    }
  })()
  const dbg = (...args: any[]) => { if (debugRules) { try { console.debug('[compareCell]', ...args) } catch {} } }

  // Try to parse JSON strings into objects first
  const tryParseJson = (v: unknown): unknown => {
    if (typeof v !== 'string') return v
    const trimmed = v.trim()
    if (!trimmed) return v
    const first = trimmed[0]
    const last = trimmed[trimmed.length - 1]
    if (!((first === '{' && last === '}') || (first === '[' && last === ']'))) return v
    try {
      return JSON.parse(trimmed)
    } catch {
      return v
    }
  }
  
  a = tryParseJson(a)
  b = tryParseJson(b)
  
  
  // Apply rule overrides first when available
  if (fieldRules && fieldRules.length > 0 && fieldName) {
    const nameKey = columnName ? `${fieldName}.${columnName}` : fieldName
    // Merge removeChars across ALL matching rules before normalization
    // This ensures multiple targeted rules (e.g., one for '$' and one for '0') are both applied.
    let preStripChars = ''
    if (fieldRules && fieldRules.length > 0) {
      const charSet = new Set<string>()
      for (const rule of fieldRules) {
        try {
          if (rule.removeChars && rule.pattern && new RegExp(rule.pattern).test(nameKey)) {
            for (const ch of rule.removeChars.split('')) charSet.add(ch)
          }
        } catch {}
      }
      preStripChars = Array.from(charSet).join('')
    }
    if (preStripChars) dbg('preStripChars', { nameKey, preStripChars })
    const normalize = (v: unknown): string => {
      let s = String(v ?? '')
      // Strip rule chars before normalization to ensure consistent numeric conversion
      if (preStripChars && preStripChars.length > 0) {
        const escape = (ch: string) => ch.replace(/[\\\]\[\-^]/g, (m) => `\\${m}`)
        const charClass = `[${Array.from(new Set(preStripChars.split(''))).map(escape).join('')}]`
        s = s.replace(new RegExp(charClass, 'g'), '')
      }
      const nv = normalizeValue(s)
      const str = nv === '' ? '' : (typeof nv === 'number' || typeof nv === 'boolean' ? String(nv) : (typeof nv === 'string' ? nv : (Array.isArray(nv) || (nv && typeof nv === 'object') ? JSON.stringify(sortObjectDeep(nv)) : String(nv))))
      if (!stringCfg) return str
      let out = str
      if (stringCfg.trim) out = out.trim()
      if (stringCfg.normalizeWhitespace) out = out.replace(/\s+/g, ' ')
      if (stringCfg.caseInsensitive) out = out.toLowerCase()
      if (stringCfg.ignoreChars && stringCfg.ignoreChars.length > 0) {
        const escape = (ch: string) => ch.replace(/[\\\]\[\-^]/g, (m) => `\\${m}`)
        const charClass = `[${Array.from(new Set(stringCfg.ignoreChars.split(''))).map(escape).join('')}]`
        out = out.replace(new RegExp(charClass, 'g'), '')
      }
      return out
    }
    let aNorm = normalize(a)
    let eNorm = normalize(b)
    dbg('normalized', { nameKey, aNorm, eNorm })
    // Fast path for 'contains' comparator which depends on both sides
    for (const rule of fieldRules) {
      try {
        if (rule.comparator === 'levenshtein' && !rule.actualCustom && !rule.expectedCustom && (!rule.whenActual || rule.whenActual === 'any') && (!rule.andExpected || rule.andExpected === 'any')) {
          const re = new RegExp(rule.pattern)
          if (!re.test(nameKey)) continue
          if (rule.removeChars && rule.removeChars.length > 0) {
            const escape = (ch: string) => ch.replace(/[\\\]\[\-^]/g, (m) => `\\${m}`)
            const charClass = `[${Array.from(new Set(rule.removeChars.split(''))).map(escape).join('')}]`
            const rx = new RegExp(charClass, 'g')
            aNorm = aNorm.replace(rx, '')
            eNorm = eNorm.replace(rx, '')
          }
          // Check for empty values before Levenshtein comparison
          if (aNorm === '' && eNorm === '') return 'match'
          if (aNorm === '' && eNorm !== '') return 'missing'
          if (aNorm !== '' && eNorm === '') return 'extra'
          // If strings are identical after stripping, always match (optimization)
          if (aNorm === eNorm) {
            return rule.treatAs === 'mismatch' ? 'mismatch' : 'match'
          }
          const thr = rule.threshold ?? (stringCfg?.threshold ?? 0.9)
          const sim = levenshteinSimilarity(aNorm, eNorm)
          if (sim >= thr) {
            return rule.treatAs === 'mismatch' ? 'mismatch' : 'match'
          }
          // If rule pattern matches but similarity is too low, return mismatch (rule is definitive for this field)
          return 'mismatch'
        }
        if (rule.comparator !== 'contains') continue
        const re = new RegExp(rule.pattern)
        if (!re.test(nameKey)) continue
        const direction = rule.containsDirection || 'either'
        let aFor = aNorm, eFor = eNorm
        if (rule.removeChars && rule.removeChars.length > 0) {
          const escape = (ch: string) => ch.replace(/[\\\]\[\-^]/g, (m) => `\\${m}`)
          const charClass = `[${Array.from(new Set(rule.removeChars.split(''))).map(escape).join('')}]`
          const rx = new RegExp(charClass, 'g')
          aFor = aFor.replace(rx, '')
          eFor = eFor.replace(rx, '')
        }
        let ok = false
        if (direction === 'fuzzy') {
          // Fuzzy substring matching: check if significant portion appears in either direction
          const threshold = rule.threshold ?? (stringCfg?.threshold ?? 0.7)
          ok = fuzzyContains(aFor, eFor, threshold) || fuzzyContains(eFor, aFor, threshold)
        } else {
          const aInB = eFor.includes(aFor)
          const bInA = aFor.includes(eFor)
          ok = direction === 'actualInExpected' ? aInB : direction === 'expectedInActual' ? bInA : (aInB || bInA)
        }
        if (ok) {
          return rule.treatAs === 'mismatch' ? 'mismatch' : 'match'
        }
      } catch {}
    }
    const aStr = aNorm === '' ? 'empty' : aNorm
    const eStr = eNorm === '' ? 'empty' : eNorm
    for (const rule of fieldRules) {
      try {
        const re = new RegExp(rule.pattern)
        if (!re.test(nameKey)) continue
        const evalCond = (side: 'actual' | 'expected'): boolean => {
          const kind = side === 'actual' ? rule.whenActual : rule.andExpected
          const val = side === 'actual' ? aStr : eStr
          let norm = side === 'actual' ? aNorm : eNorm
          if (rule.removeChars && rule.removeChars.length > 0) {
            const escape = (ch: string) => ch.replace(/[\\\]\[\-^]/g, (m) => `\\${m}`)
            const charClass = `[${Array.from(new Set(rule.removeChars.split(''))).map(escape).join('')}]`
            norm = norm.replace(new RegExp(charClass, 'g'), '')
          }
          if (!kind || kind === 'any') return true
          if (kind === 'empty') return val === 'empty'
          if (kind === 'null') return (side === 'actual' ? a : b) === null
          if (kind === 'false') return val === 'false' || val === '0'
          if (kind === 'true') return val === 'true' || val === '1'
          if (kind === 'custom') {
            const comparator = rule.comparator || 'equals'
            const target = (side === 'actual' ? rule.actualCustom : rule.expectedCustom) ?? ''
            // Normalize target the same way as norm to ensure consistent comparison
            const normalizeTarget = (t: string): string => {
              if (!stringCfg) return t
              let out = t
              if (stringCfg.trim) out = out.trim()
              if (stringCfg.normalizeWhitespace) out = out.replace(/\s+/g, ' ')
              if (stringCfg.caseInsensitive) out = out.toLowerCase()
              if (stringCfg.ignoreChars && stringCfg.ignoreChars.length > 0) {
                const escape = (ch: string) => ch.replace(/[\\\]\[\-^]/g, (m) => `\\${m}`)
                const charClass = `[${Array.from(new Set(stringCfg.ignoreChars.split(''))).map(escape).join('')}]`
                out = out.replace(new RegExp(charClass, 'g'), '')
              }
              return out
            }
            if (comparator === 'regex') {
              try { return new RegExp(String(target)).test(norm) } catch { return false }
            }
            if (comparator === 'levenshtein') {
              const thr = rule.threshold ?? (stringCfg?.threshold ?? 0.9)
              // Normalize target the same way as norm to ensure consistent comparison
              // (especially important when ignoreChars is set)
              const normalizedTarget = normalizeTarget(String(target))
              return levenshteinSimilarity(norm, normalizedTarget) >= thr
            }
            if (comparator === 'contains') {
              const t = String(target)
              return norm.includes(t)
            }
            // Normalize target before comparison to match normalized norm
            const normalizedTarget = normalizeTarget(String(target))
            return norm === normalizedTarget
          }
          return false
        }
        const okA = evalCond('actual')
        const okE = evalCond('expected')
        if (okA && okE) {
          // For 'contains' comparator, also verify the contains direction logic
          if (rule.comparator === 'contains') {
            const direction = rule.containsDirection || 'either'
            let aFor = aNorm, eFor = eNorm
            if (rule.removeChars && rule.removeChars.length > 0) {
              const escape = (ch: string) => ch.replace(/[\\\]\[\-^]/g, (m) => `\\${m}`)
              const charClass = `[${Array.from(new Set(rule.removeChars.split(''))).map(escape).join('')}]`
              const rx = new RegExp(charClass, 'g')
              aFor = aFor.replace(rx, '')
              eFor = eFor.replace(rx, '')
            }
            let containsOk = false
            if (direction === 'fuzzy') {
              // Fuzzy substring matching: check if significant portion appears in either direction
              const threshold = rule.threshold ?? (stringCfg?.threshold ?? 0.7)
              containsOk = fuzzyContains(aFor, eFor, threshold) || fuzzyContains(eFor, aFor, threshold)
            } else {
              const aInB = eFor.includes(aFor)
              const bInA = aFor.includes(eFor)
              containsOk = direction === 'actualInExpected' ? aInB : direction === 'expectedInActual' ? bInA : (aInB || bInA)
            }
            if (!containsOk) {
              // Contains check failed, continue to next rule
              continue
            }
          }
          // Rule applied (logs removed for performance)
          return rule.treatAs === 'mismatch' ? 'mismatch' : 'match'
        }
      } catch {}
    }
  }

  // If either side is an object/array, perform deep normalization that
  // treats null and empty string equivalently and sorts keys before compare.
  const aIsObj = Array.isArray(a) || (a && typeof a === 'object')
  const bIsObj = Array.isArray(b) || (b && typeof b === 'object')
  if (aIsObj || bIsObj) {
    const na = deepNormalizeForCompare(a, stringCfg)
    const nb = deepNormalizeForCompare(b, stringCfg)
    const saObj = JSON.stringify(na)
    const sbObj = JSON.stringify(nb)
    
    
    if (saObj === sbObj) return 'match'
    // If both normalize to empty primitives, treat as match; otherwise mismatch
    if ((saObj === '""' || saObj === 'null') && (sbObj === '""' || sbObj === 'null')) return 'match'
    return 'mismatch'
  }

  let sa = toComparableString(a)
  let sb = toComparableString(b)
  // Optional string config: apply normalization and fuzzy compare
  if (stringCfg) {
    const applyNorm = (s: string) => {
      let out = s
      if (stringCfg.trim) out = out.trim()
      if (stringCfg.normalizeWhitespace) out = out.replace(/\s+/g, ' ')
      if (stringCfg.caseInsensitive) out = out.toLowerCase()
      if (stringCfg.ignoreChars && stringCfg.ignoreChars.length > 0) {
        const escape = (ch: string) => ch.replace(/[\\\]\[\-^]/g, (m) => `\\${m}`)
        const charClass = `[${Array.from(new Set(stringCfg.ignoreChars.split(''))).map(escape).join('')}]`
        out = out.replace(new RegExp(charClass, 'g'), '')
      }
      return out
    }
    sa = applyNorm(sa)
    sb = applyNorm(sb)
    
    
    if (stringCfg.mode === 'levenshtein') {
      const sim = levenshteinSimilarity(sa, sb)
      const threshold = typeof stringCfg.threshold === 'number' ? stringCfg.threshold : 0.9
      if (sa === '' && sb === '') return 'match'
      if (sa === '' && sb !== '') return 'missing'
      if (sa !== '' && sb === '') return 'extra'
      return sim >= threshold ? 'match' : 'mismatch'
    }
    if (stringCfg.mode === 'contains') {
      const direction = stringCfg.containsDirection || 'either'
      if (sa === '' && sb === '') return 'match'
      if (sa === '' && sb !== '') return 'missing'
      if (sa !== '' && sb === '') return 'extra'
      let ok = false
      if (direction === 'fuzzy') {
        // Fuzzy substring matching: check if significant portion appears in either direction
        const threshold = typeof stringCfg.threshold === 'number' ? stringCfg.threshold : 0.7
        ok = fuzzyContains(sa, sb, threshold) || fuzzyContains(sb, sa, threshold)
      } else {
        const aInB = sb.includes(sa)
        const bInA = sa.includes(sb)
        ok = direction === 'actualInExpected' ? aInB : direction === 'expectedInActual' ? bInA : (aInB || bInA)
      }
      return ok ? 'match' : 'mismatch'
    }
  }
  if (sa === '' && sb === '') return 'match'
  if (sa === '' && sb !== '') return 'missing'
  if (sa !== '' && sb === '') return 'extra'
  
  // Numeric-safe compare: if both sides parse as numbers after normalization, compare numerically with tiny tolerance
  {
    const numRe = /^-?\d+(?:\.\d+)?$/
    if (numRe.test(sa) && numRe.test(sb)) {
      const na = Number(sa)
      const nb = Number(sb)
      const tol = 1e-9
      if (Math.abs(na - nb) <= tol) return 'match'
    }
  }
  return sa === sb ? 'match' : 'mismatch'
}

function unionColumns(a: TableValue, b: TableValue): string[] {
  const s = new Set<string>()
  for (const r of a) Object.keys(r).forEach(k => s.add(k))
  for (const r of b) Object.keys(r).forEach(k => s.add(k))
  return Array.from(s).sort() // Sort for deterministic column order
}

/**
 * Try to parse a JSON string into an object
 */
function tryParseJsonString(v: unknown): unknown {
  if (typeof v !== 'string') return v
  const trimmed = v.trim()
  if (!trimmed) return v
  const first = trimmed[0]
  const last = trimmed[trimmed.length - 1]
  if (!((first === '{' && last === '}') || (first === '[' && last === ']'))) return v
  try {
    return JSON.parse(trimmed)
  } catch {
    return v
  }
}

/**
 * Flatten a nested object into dot-notation paths
 * e.g., { firstName: "John", lastName: "Doe" } -> { "firstName": "John", "lastName": "Doe" }
 * e.g., { name: { first: "John" } } -> { "name.first": "John" }
 */
function flattenObjectToPaths(obj: unknown, prefix = '', maxDepth = 10): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  
  if (maxDepth <= 0 || obj === null || obj === undefined) {
    if (prefix) result[prefix] = obj
    return result
  }
  
  if (typeof obj !== 'object') {
    if (prefix) result[prefix] = obj
    return result
  }
  
  if (Array.isArray(obj)) {
    if (prefix) result[prefix] = obj
    return result
  }
  
  const entries = Object.entries(obj as Record<string, unknown>)
  if (entries.length === 0 && prefix) {
    result[prefix] = obj
    return result
  }
  
  for (const [key, value] of entries) {
    const newKey = prefix ? `${prefix}.${key}` : key
    
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(result, flattenObjectToPaths(value, newKey, maxDepth - 1))
    } else {
      result[newKey] = value
    }
  }
  
  return result
}

/**
 * Check if a cell value is a JSON string that contains an object with nested fields
 * Note: Kept for potential future use in nested JSON cell detection
 */
function _isNestedJsonCell(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return false
  try {
    const parsed = JSON.parse(trimmed)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) && Object.keys(parsed).length > 0
  } catch {
    return false
  }
}
void _isNestedJsonCell // Suppress unused warning

export function validateTable(table: TableValue, expectedColumns?: string[]): TableValidationResult {
  const issues: string[] = []
  
  // Check structure validation
  const structureValid = Array.isArray(table)
  if (!structureValid) {
    issues.push('Table is not an array')
    return {
      isValid: false,
      structureValid: false,
      schemaValid: false,
      dataTypeValid: false,
      issues
    }
  }
  
  if (table.length === 0) {
    return {
      isValid: true,
      structureValid: true,
      schemaValid: true,
      dataTypeValid: true,
      issues: ['Table is empty but valid']
    }
  }
  
  // Check if all rows are objects
  const allRowsAreObjects = table.every(row => row && typeof row === 'object' && !Array.isArray(row))
  if (!allRowsAreObjects) {
    issues.push('Some rows are not valid objects')
  }
  
  // Check schema validation (expected columns exist)
  let schemaValid = true
  if (expectedColumns && expectedColumns.length > 0) {
    const actualColumns = new Set<string>()
    for (const row of table) {
      Object.keys(row).forEach(col => actualColumns.add(col))
    }
    
    const missingColumns = expectedColumns.filter(col => !actualColumns.has(col))
    if (missingColumns.length > 0) {
      schemaValid = false
      issues.push(`Missing expected columns: ${missingColumns.join(', ')}`)
    }
  }
  
  // Check data type consistency within columns
  const columnTypes: Record<string, Set<string>> = {}
  let dataTypeValid = true
  
  for (const row of table) {
    for (const [col, value] of Object.entries(row)) {
      if (!columnTypes[col]) {
        columnTypes[col] = new Set()
      }
      
      const valueType = value === null || value === undefined ? 'null' : typeof value
      columnTypes[col].add(valueType)
    }
  }
  
  // Check for columns with inconsistent types
  for (const [col, types] of Object.entries(columnTypes)) {
    if (types.size > 2 || (types.size === 2 && !types.has('null'))) {
      dataTypeValid = false
      issues.push(`Column '${col}' has inconsistent data types: ${Array.from(types).join(', ')}`)
    }
  }
  
  const isValid = structureValid && allRowsAreObjects && schemaValid && dataTypeValid
  
  return {
    isValid,
    structureValid: structureValid && allRowsAreObjects,
    schemaValid,
    dataTypeValid,
    issues
  }
}

// Removed valueSimilarity: callers now inline optimized similarity to avoid extra conversions

function greedyMatch(actual: TableValue, expected: TableValue, cols: string[], threshold: number): Array<[number, number]> {
  // Precompute normalized strings for each row/column to avoid repeated work
  const normActual: string[][] = Array.from({ length: actual.length }, () => Array(cols.length))
  const normExpected: string[][] = Array.from({ length: expected.length }, () => Array(cols.length))

  for (let i = 0; i < actual.length; i++) {
    const row = actual[i]
    for (let k = 0; k < cols.length; k++) {
      const c = cols[k]
      normActual[i][k] = toComparableString(row?.[c])
    }
  }
  for (let j = 0; j < expected.length; j++) {
    const row = expected[j]
    for (let k = 0; k < cols.length; k++) {
      const c = cols[k]
      normExpected[j][k] = toComparableString(row?.[c])
    }
  }

  const matches: Array<[number, number, number]> = []
  for (let i = 0; i < actual.length; i++) {
    for (let j = 0; j < expected.length; j++) {
      let simSum = 0
      let nonEmptyCols = 0
      // Early-exit bound: if even perfect remaining columns can't reach threshold, break
      for (let k = 0; k < cols.length; k++) {
        const aStr = normActual[i][k]
        const bStr = normExpected[j][k]
        const bothEmpty = aStr === '' && bStr === ''
        // Only count columns where at least one side is non-empty for row matching
        if (!bothEmpty) {
          nonEmptyCols++
          if (aStr === bStr) {
            simSum += 1
          } else if (aStr === '' || bStr === '') {
            // One side is empty: give a small penalty (0.3) instead of 0, so it doesn't completely kill the match
            simSum += 0.3
          } else {
            // Use fast similarity that avoids Levenshtein for long strings
            const maxLen = Math.max(aStr.length, bStr.length)
            if (maxLen > 64) {
              // Jaccard on tokens for long strings
              const ta = aStr.split(/\s+/).slice(0, 32)
              const tb = bStr.split(/\s+/).slice(0, 32)
              let sim = 1
              if (ta.length === 0 && tb.length === 0) {
                sim = 1
              } else {
                const setA = new Set<string>(ta)
                let intersect = 0
                let union = setA.size
                const seen = new Set<string>(setA)
                for (const tok of tb) {
                  if (setA.has(tok)) intersect++
                  else if (!seen.has(tok)) { union++; seen.add(tok) }
                }
                sim = union === 0 ? 1 : intersect / union
              }
              // Apply minimum similarity floor for row matching
              const minSim = 0.25
              sim = Math.max(sim, minSim)
              simSum += sim
            } else {
              let sim = levenshteinSimilarity(aStr, bStr)
              // Apply minimum similarity floor for row matching: if most columns match, don't let one bad column kill the match
              // This ensures rows with mostly matching columns can still match even with one severe mismatch
              const minSim = 0.25
              sim = Math.max(sim, minSim)
              simSum += sim
            }
          }
        }
        const colsProcessed = k + 1
        // Use fixed early-exit threshold (0.8) independent of matching threshold
        // This allows optimization for high thresholds while ensuring accuracy for low thresholds
        const earlyExitThreshold = 0.8
        const maxPossibleAvg = (simSum + (cols.length - colsProcessed)) / Math.max(1, cols.length)
        if (maxPossibleAvg < earlyExitThreshold) {
          // Can't reach early-exit threshold even if remaining columns were perfect
          // This optimizes computation while still allowing accurate matching at lower thresholds
          break
        }
      }
      // Average only over non-empty columns (columns where at least one side has data)
      const avg = nonEmptyCols > 0 ? simSum / nonEmptyCols : 1
      if (avg >= threshold) matches.push([i, j, avg])
    }
  }
  matches.sort((x, y) => y[2] - x[2])
  const usedA = new Set<number>()
  const usedB = new Set<number>()
  const out: Array<[number, number]> = []
  for (const [i, j] of matches) {
    if (usedA.has(i) || usedB.has(j)) continue
    usedA.add(i); usedB.add(j); out.push([i, j])
  }
  return out
}

export function normalizeTable(table: TableValue): TableValue {
  if (!Array.isArray(table) || table.length === 0) return []
  
  // Get all unique columns
  const allColumns = new Set<string>()
  for (const row of table) {
    Object.keys(row).forEach(col => allColumns.add(col))
  }
  
  // Normalize each row to have all columns
  return table.map(row => {
    const normalizedRow: TableValueRow = {}
    for (const col of allColumns) {
      normalizedRow[col] = row[col] ?? null
    }
    return normalizedRow
  })
}

export function compareTablesWhole(actual: TableValue, expected: TableValue): { isMatch: boolean; accuracy: number } {
  // Normalize input to ensure array-of-objects format (handles both formats)
  const normalizedActual = normalizeTableFormat(actual) || []
  const normalizedExpected = normalizeTableFormat(expected) || []
  const safeActual = Array.isArray(normalizedActual) ? normalizedActual : []
  const safeExpected = Array.isArray(normalizedExpected) ? normalizedExpected : []
  
  // Normalize and compare as JSON strings
  const na = JSON.stringify(safeActual.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, normalizeValue(v)]))))
  const nb = JSON.stringify(safeExpected.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, normalizeValue(v)]))))
  const isMatch = na === nb
  
  return {
    isMatch,
    accuracy: isMatch ? 1 : 0
  }
}

export type NestedColumnMetric = {
  path: string;
  accuracy: number;
  total: number;
  correct: number;
  fp: number;
  fn: number;
  tn: number;
}

export type ColumnMetricWithNested = {
  column: string;
  accuracy: number;
  total: number;
  correct: number;
  fp: number;
  fn: number;
  tn: number;
  nestedMetrics?: NestedColumnMetric[];
}

export function compareTablesCell(
  actual: TableValue, 
  expected: TableValue, 
  config?: RowMatchConfig,
  opts?: { fieldName?: string; stringCfg?: StringCompareConfig; fieldRules?: FieldRule[] }
): {
  accuracy: number;
  totalCells: number;
  matchingCells: number;
  columnMetrics: Array<ColumnMetricWithNested>;
} {
  // Normalize input to ensure array-of-objects format (handles both formats)
  const normalizedActual = normalizeTableFormat(actual) || []
  const normalizedExpected = normalizeTableFormat(expected) || []
  const safeActual = Array.isArray(normalizedActual) ? normalizedActual : []
  const safeExpected = Array.isArray(normalizedExpected) ? normalizedExpected : []
  
  if (safeActual.length === 0 && safeExpected.length === 0) {
    return { accuracy: 1, totalCells: 0, matchingCells: 0, columnMetrics: [] }
  }
  
  // Start with union of columns and apply ignored-column patterns
  let columns = unionColumns(safeActual, safeExpected)
  try {
    const cfg: any = (typeof window !== 'undefined') ? (window as any).accuracyToolConfig : undefined
    const ignored: string[] | undefined = cfg?.ignoredTableColumns?.[opts?.fieldName || '']
    if (ignored && ignored.length > 0) {
      const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const matches = (col: string) => ignored.some(p => {
        if (p === '*' || p === '.*') return true
        if (p.includes('*')) {
          const re = new RegExp('^' + p.split('*').map(escape).join('.*') + '$', 'i')
          return re.test(col)
        }
        return col.toLowerCase() === p.toLowerCase()
      })
      columns = columns.filter(c => !matches(c))
    }
  } catch {}
  
  let totalCells = 0
  let matchingCells = 0
  const colMetrics: Record<string, { total: number; correct: number; fp: number; fn: number; tn: number }> = {}
  // Track nested metrics for columns with JSON string values
  const nestedColMetrics: Record<string, Record<string, { total: number; correct: number; fp: number; fn: number; tn: number }>> = {}
  
  // Initialize column metrics
  for (const col of columns) {
    colMetrics[col] = { total: 0, correct: 0, fp: 0, fn: 0, tn: 0 }
  }
  
  // Perform row matching if config is provided, otherwise use index-based matching
  let rowPairs: Array<[number, number]> = []
  let unmatchedActual: number[] = []
  let unmatchedExpected: number[] = []
  
  if (config) {
    // Use row matching logic (same as row mode)
    const threshold = config.similarityThreshold ?? 0.8
    
    if (config.strategy === 'key' && config.keyColumns && config.keyColumns.length > 0) {
      // Key-based matching
      const key = (r: TableValueRow) => config.keyColumns!.map(k => String(normalizeValue(r?.[k]))).join('||')
      const mapE = new Map<string, number>()
      for (let j = 0; j < safeExpected.length; j++) mapE.set(key(safeExpected[j]), j)
      
      const usedExpected = new Set<number>()
      for (let i = 0; i < safeActual.length; i++) {
        const j = mapE.get(key(safeActual[i]))
        if (j !== undefined && !usedExpected.has(j)) {
          rowPairs.push([i, j])
          usedExpected.add(j)
        } else {
          unmatchedActual.push(i)
        }
      }
      
      // Find unmatched expected rows
      for (let j = 0; j < safeExpected.length; j++) {
        if (!usedExpected.has(j)) unmatchedExpected.push(j)
      }
    } else {
      // Similarity-based matching
      const cols = config.similarityColumns && config.similarityColumns.length > 0 ? config.similarityColumns : columns
      rowPairs = greedyMatch(safeActual, safeExpected, cols, threshold)
      
      const usedActual = new Set(rowPairs.map(p => p[0]))
      const usedExpected = new Set(rowPairs.map(p => p[1]))
      
      for (let i = 0; i < safeActual.length; i++) {
        if (!usedActual.has(i)) unmatchedActual.push(i)
      }
      for (let j = 0; j < safeExpected.length; j++) {
        if (!usedExpected.has(j)) unmatchedExpected.push(j)
      }
    }
  } else {
    // Index-based matching (legacy behavior when no config provided)
    const maxRows = Math.max(safeActual.length, safeExpected.length)
    for (let i = 0; i < maxRows; i++) {
      if (i < safeActual.length && i < safeExpected.length) {
        rowPairs.push([i, i])
      } else if (i < safeActual.length) {
        unmatchedActual.push(i)
      } else {
        unmatchedExpected.push(i)
      }
    }
  }
  
  // Compare matched row pairs cell-by-cell
  // Note: similarityThreshold from config is ONLY for row matching, not cell matching
  // Cell matching uses stringCfg settings (exact, levenshtein with stringCfg.threshold, etc.)
  
  for (const [i, j] of rowPairs) {
    const actualRow = safeActual[i]
    const expectedRow = safeExpected[j]
    
    for (const col of columns) {
      const actualValue = actualRow?.[col]
      const expectedValue = expectedRow?.[col]
      const status = compareCell(actualValue, expectedValue, opts?.fieldName, col, opts?.stringCfg, opts?.fieldRules)
      
      totalCells++
      colMetrics[col].total++
      
      // Determine if values are empty/null
      const actualEmpty = actualValue === null || actualValue === undefined || toComparableString(actualValue) === ''
      const expectedEmpty = expectedValue === null || expectedValue === undefined || toComparableString(expectedValue) === ''
      
      if (status === 'match') {
        matchingCells++
        colMetrics[col].correct++
        // If both are empty, it's a true negative
        if (actualEmpty && expectedEmpty) {
          colMetrics[col].tn++
        }
      } else if (status === 'missing') {
        colMetrics[col].fn++
      } else if (status === 'extra') {
        colMetrics[col].fp++
      } else if (status === 'mismatch') {
        // For mismatch, we need to determine if it's FP or FN
        // If expected is empty but actual is not, it's FP
        // If actual is empty but expected is not, it's FN
        // If both are non-empty but different, it's considered FP (actual present when expected different)
        if (expectedEmpty && !actualEmpty) {
          colMetrics[col].fp++
        } else if (actualEmpty && !expectedEmpty) {
          colMetrics[col].fn++
        } else {
          colMetrics[col].fp++
        }
      }
      
      // Track nested metrics for JSON string columns
      const actualParsed = tryParseJsonString(actualValue)
      const expectedParsed = tryParseJsonString(expectedValue)
      const actualIsNestedJson = actualParsed !== actualValue && typeof actualParsed === 'object' && actualParsed !== null && !Array.isArray(actualParsed)
      const expectedIsNestedJson = expectedParsed !== expectedValue && typeof expectedParsed === 'object' && expectedParsed !== null && !Array.isArray(expectedParsed)
      
      if (actualIsNestedJson || expectedIsNestedJson) {
        // Initialize nested metrics for this column if not already done
        if (!nestedColMetrics[col]) {
          nestedColMetrics[col] = {}
        }
        
        // Flatten both to paths
        const actualFlat = actualIsNestedJson ? flattenObjectToPaths(actualParsed) : {}
        const expectedFlat = expectedIsNestedJson ? flattenObjectToPaths(expectedParsed) : {}
        
        // Get all unique paths
        const allPaths = new Set([...Object.keys(actualFlat), ...Object.keys(expectedFlat)])
        
        for (const path of allPaths) {
          if (!nestedColMetrics[col][path]) {
            nestedColMetrics[col][path] = { total: 0, correct: 0, fp: 0, fn: 0, tn: 0 }
          }
          
          nestedColMetrics[col][path].total++
          
          const av = actualFlat[path]
          const ev = expectedFlat[path]
          
          // Compare the values at this nested path
          const pathStatus = compareCell(av, ev, opts?.fieldName, `${col}.${path}`, opts?.stringCfg, opts?.fieldRules)
          
          const avEmpty = av === null || av === undefined || String(av).trim() === ''
          const evEmpty = ev === null || ev === undefined || String(ev).trim() === ''
          
          if (pathStatus === 'match') {
            nestedColMetrics[col][path].correct++
            if (avEmpty && evEmpty) {
              nestedColMetrics[col][path].tn++
            }
          } else if (pathStatus === 'missing') {
            nestedColMetrics[col][path].fn++
          } else if (pathStatus === 'extra') {
            nestedColMetrics[col][path].fp++
          } else {
            if (evEmpty && !avEmpty) {
              nestedColMetrics[col][path].fp++
            } else if (avEmpty && !evEmpty) {
              nestedColMetrics[col][path].fn++
            } else {
              nestedColMetrics[col][path].fp++
            }
          }
        }
      }
    }
  }
  
  // Process unmatched actual rows (all cells are FP - extra data)
  for (const i of unmatchedActual) {
    const actualRow = safeActual[i]
    for (const col of columns) {
      const actualValue = actualRow?.[col]
      const actualEmpty = actualValue === null || actualValue === undefined || toComparableString(actualValue) === ''
      
      totalCells++
      colMetrics[col].total++
      
      if (!actualEmpty) {
        colMetrics[col].fp++ // Extra data in actual
      } else {
        // Empty cell in unmatched row - still counts but no penalty
        colMetrics[col].tn++
      }
    }
  }
  
  // Process unmatched expected rows (all cells are FN - missing data)
  for (const j of unmatchedExpected) {
    const expectedRow = safeExpected[j]
    for (const col of columns) {
      const expectedValue = expectedRow?.[col]
      const expectedEmpty = expectedValue === null || expectedValue === undefined || toComparableString(expectedValue) === ''
      
      totalCells++
      colMetrics[col].total++
      
      if (!expectedEmpty) {
        colMetrics[col].fn++ // Missing data from actual
      } else {
        // Empty cell in unmatched row - still counts but no penalty
        colMetrics[col].tn++
      }
    }
  }
  
  const columnMetrics: ColumnMetricWithNested[] = columns.map(col => {
    const base: ColumnMetricWithNested = {
      column: col,
      accuracy: colMetrics[col].total > 0 ? colMetrics[col].correct / colMetrics[col].total : 0,
      total: colMetrics[col].total,
      correct: colMetrics[col].correct,
      fp: colMetrics[col].fp,
      fn: colMetrics[col].fn,
      tn: colMetrics[col].tn
    }
    
    // Add nested metrics if this column has JSON string values
    if (nestedColMetrics[col]) {
      base.nestedMetrics = Object.entries(nestedColMetrics[col])
        .map(([path, metrics]) => ({
          path,
          accuracy: metrics.total > 0 ? metrics.correct / metrics.total : 0,
          total: metrics.total,
          correct: metrics.correct,
          fp: metrics.fp,
          fn: metrics.fn,
          tn: metrics.tn
        }))
        .sort((a, b) => a.path.localeCompare(b.path))
    }
    
    return base
  })
  
  return {
    accuracy: totalCells > 0 ? matchingCells / totalCells : 1,
    totalCells,
    matchingCells,
    columnMetrics
  }
}

export function compareTablesRow(
  actual: TableValue, 
  expected: TableValue, 
  config: RowMatchConfig,
  opts?: { fieldName?: string; stringCfg?: StringCompareConfig; fieldRules?: FieldRule[] }
): {
  accuracy: number;
  matchedRows: number;
  totalRows: number;
  rowAccuracy: number;
} {
  // Normalize input to ensure array-of-objects format (handles both formats)
  const normalizedActual = normalizeTableFormat(actual) || []
  const normalizedExpected = normalizeTableFormat(expected) || []
  const safeActual = Array.isArray(normalizedActual) ? normalizedActual : []
  const safeExpected = Array.isArray(normalizedExpected) ? normalizedExpected : []
  let columns = unionColumns(safeActual, safeExpected)
  try {
    const cfg: any = (typeof window !== 'undefined') ? (window as any).accuracyToolConfig : undefined
    const ignored: string[] | undefined = cfg?.ignoredTableColumns?.[opts?.fieldName || '']
    if (ignored && ignored.length > 0) {
      const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const matches = (col: string) => ignored.some(p => {
        if (p === '*' || p === '.*') return true
        if (p.includes('*')) {
          const re = new RegExp('^' + p.split('*').map(escape).join('.*') + '$', 'i')
          return re.test(col)
        }
        return col.toLowerCase() === p.toLowerCase()
      })
      columns = columns.filter(c => !matches(c))
    }
  } catch {}
  
  const threshold = config.similarityThreshold ?? 0.8
  let pairs: Array<[number, number]> = []
  
  if (config.strategy === 'key' && config.keyColumns && config.keyColumns.length > 0) {
    const key = (r: TableValueRow) => config.keyColumns!.map(k => String(normalizeValue(r?.[k]))).join('||')
    const mapE = new Map<string, number>()
    for (let j = 0; j < safeExpected.length; j++) mapE.set(key(safeExpected[j]), j)
    const usedExpected = new Set<number>()
    for (let i = 0; i < safeActual.length; i++) {
      const j = mapE.get(key(safeActual[i]))
      if (j !== undefined && !usedExpected.has(j)) {
        pairs.push([i, j])
        usedExpected.add(j)
      }
    }
  } else {
    const cols = config.similarityColumns && config.similarityColumns.length > 0 ? config.similarityColumns : columns
    pairs = greedyMatch(safeActual, safeExpected, cols, threshold)
  }
  
  let cellsCorrect = 0
  let cellsTotal = 0
  let rowsWithAllCellsMatched = 0
  
  for (const [i, j] of pairs) {
    const actualRow = safeActual[i]
    const expectedRow = safeExpected[j]
    let allCellsMatch = true
    
    for (const col of columns) {
      const status = compareCell(actualRow?.[col], expectedRow?.[col], opts?.fieldName, col, opts?.stringCfg, opts?.fieldRules)
      cellsTotal++
      if (status === 'match') {
        cellsCorrect++
      } else {
        allCellsMatch = false
      }
    }
    
    if (allCellsMatch) {
      rowsWithAllCellsMatched++
    }
  }
  
  return {
    accuracy: cellsTotal > 0 ? cellsCorrect / cellsTotal : 1,
    matchedRows: rowsWithAllCellsMatched, // Rows where ALL cells match
    totalRows: safeActual.length,
    rowAccuracy: safeActual.length > 0 ? pairs.length / safeActual.length : 1 // Pairing rate
  }
}

export function compareTables(
  actual: TableValue,
  expected: TableValue,
  mode: TableCompareMode,
  config: RowMatchConfig,
  opts?: { fieldName?: string; stringCfg?: StringCompareConfig; fieldRules?: FieldRule[] }
): TableComparisonResult {
  // Normalize input to ensure array-of-objects format (handles both formats)
  const normalizedActual = normalizeTableFormat(actual) || []
  const normalizedExpected = normalizeTableFormat(expected) || []
  const safeActual = Array.isArray(normalizedActual) ? normalizedActual : []
  const safeExpected = Array.isArray(normalizedExpected) ? normalizedExpected : []
  let columns = unionColumns(safeActual, safeExpected)
  try {
    const cfg: any = (typeof window !== 'undefined') ? (window as any).accuracyToolConfig : undefined
    const ignored: string[] | undefined = cfg?.ignoredTableColumns?.[opts?.fieldName || '']
    if (ignored && ignored.length > 0) {
      const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const matches = (col: string) => ignored.some(p => {
        if (p === '*' || p === '.*') return true
        if (p.includes('*')) {
          const re = new RegExp('^' + p.split('*').map(escape).join('.*') + '$', 'i')
          return re.test(col)
        }
        return col.toLowerCase() === p.toLowerCase()
      })
      columns = columns.filter(c => !matches(c))
    }
  } catch {}

  // Perform table-level validation
  const expectedColumns = safeExpected.length > 0 ? Object.keys(safeExpected[0]) : []
  const actualValidation = validateTable(safeActual, expectedColumns)
  const expectedValidation = validateTable(safeExpected)
  
  // Comparison-level validation
  const comparisonIssues: string[] = []
  let comparisonValid = true
  
  if (!actualValidation.isValid) {
    comparisonIssues.push('Actual table has validation issues')
    comparisonValid = false
  }
  
  if (!expectedValidation.isValid) {
    comparisonIssues.push('Expected table has validation issues')  
    comparisonValid = false
  }
  
  // Check for major structural differences
  const actualColumns = safeActual.length > 0 ? Object.keys(safeActual[0]) : []
  const expectedColumnsFromTable = safeExpected.length > 0 ? Object.keys(safeExpected[0]) : []
  
  if (actualColumns.length === 0 && expectedColumnsFromTable.length > 0) {
    comparisonIssues.push('Actual table is empty but expected table has data')
    comparisonValid = false
  } else if (actualColumns.length > 0 && expectedColumnsFromTable.length === 0) {
    comparisonIssues.push('Expected table is empty but actual table has data')
    comparisonValid = false
  }
  
  const comparisonValidation: TableValidationResult = {
    isValid: comparisonValid,
    structureValid: actualValidation.structureValid && expectedValidation.structureValid,
    schemaValid: actualValidation.schemaValid && expectedValidation.schemaValid,
    dataTypeValid: actualValidation.dataTypeValid && expectedValidation.dataTypeValid,
    issues: comparisonIssues
  }

  const validation = {
    actual: actualValidation,
    expected: expectedValidation,
    comparison: comparisonValidation
  }

  if (mode === 'whole') {
    // naive deep string compare after normalization
    const na = JSON.stringify(safeActual.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, normalizeValue(v)]))))
    const nb = JSON.stringify(safeExpected.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, normalizeValue(v)]))))
    const match = na === nb
    return {
      mode, config, columns, validation,
      summary: {
        rowsTotal: Math.max(safeActual.length, safeExpected.length),
        rowsMatched: match ? Math.max(safeActual.length, safeExpected.length) : 0,
        cellsTotal: 0,
        cellsCorrect: 0
      },
      rowPairs: [], unmatchedActual: [], unmatchedExpected: [], columnMetrics: {}, explanations: [match ? 'Tables identical' : 'Tables differ']
    }
  }

  if (mode === 'cell') {
    // Use the dedicated compareTablesCell function which handles row matching
    const cellResult = compareTablesCell(safeActual, safeExpected, config, opts)
    
    // Build rowPairs for UI display - need to reconstruct from the comparison
    // Perform row matching to build pairs
    let rowPairs: Array<[number, number]> = []
    let unmatchedActualIndices: number[] = []
    let unmatchedExpectedIndices: number[] = []
    
    if (config) {
      const threshold = config.similarityThreshold ?? 0.8
      
      if (config.strategy === 'key' && config.keyColumns && config.keyColumns.length > 0) {
        const key = (r: TableValueRow) => config.keyColumns!.map(k => String(normalizeValue(r?.[k]))).join('||')
        const mapE = new Map<string, number>()
        for (let j = 0; j < safeExpected.length; j++) mapE.set(key(safeExpected[j]), j)
        
        const usedExpected = new Set<number>()
        for (let i = 0; i < safeActual.length; i++) {
          const j = mapE.get(key(safeActual[i]))
          if (j !== undefined && !usedExpected.has(j)) {
            rowPairs.push([i, j])
            usedExpected.add(j)
          } else {
            unmatchedActualIndices.push(i)
          }
        }
        
        for (let j = 0; j < safeExpected.length; j++) {
          if (!usedExpected.has(j)) unmatchedExpectedIndices.push(j)
        }
      } else {
        const cols = config.similarityColumns && config.similarityColumns.length > 0 ? config.similarityColumns : columns
        rowPairs = greedyMatch(safeActual, safeExpected, cols, threshold)
        
        const usedActual = new Set(rowPairs.map(p => p[0]))
        const usedExpected = new Set(rowPairs.map(p => p[1]))
        
        for (let i = 0; i < safeActual.length; i++) {
          if (!usedActual.has(i)) unmatchedActualIndices.push(i)
        }
        for (let j = 0; j < safeExpected.length; j++) {
          if (!usedExpected.has(j)) unmatchedExpectedIndices.push(j)
        }
      }
    } else {
      // Index-based matching
      const maxRows = Math.max(safeActual.length, safeExpected.length)
      for (let i = 0; i < maxRows; i++) {
        if (i < safeActual.length && i < safeExpected.length) {
          rowPairs.push([i, i])
        } else if (i < safeActual.length) {
          unmatchedActualIndices.push(i)
        } else {
          unmatchedExpectedIndices.push(i)
        }
      }
    }
    
    // Build row pairs with cell statuses for UI
    const rowPairsResult = [] as TableComparisonResult['rowPairs']
    let rowsMatched = 0
    
    for (const [i, j] of rowPairs) {
      const a = safeActual[i]
      const e = safeExpected[j]
      const cells = [] as TableComparisonResult['rowPairs'][number]['cells']
      let allMatch = true
      
      for (const c of columns) {
        const actualValue = a?.[c]
        const expectedValue = e?.[c]
        const st = compareCell(actualValue, expectedValue, opts?.fieldName, c, opts?.stringCfg, opts?.fieldRules)
        cells.push({ column: c, status: st })
        if (st !== 'match') allMatch = false
      }
      
      if (allMatch) rowsMatched++
      rowPairsResult.push({ actual: a, expected: e, cells })
    }
    
    const unmatchedActual = unmatchedActualIndices.map(i => safeActual[i])
    const unmatchedExpected = unmatchedExpectedIndices.map(j => safeExpected[j])
    
    // Convert column metrics format
    const colMetrics: Record<string, any> = {}
    for (const metric of cellResult.columnMetrics) {
      colMetrics[metric.column] = {
        total: metric.total,
        correct: metric.correct,
        fp: metric.fp,
        fn: metric.fn,
        tn: metric.tn
      }
    }
    
    // Calculate total FP and FN from column metrics
    const totalFp = cellResult.columnMetrics.reduce((sum, cm) => sum + cm.fp, 0)
    const totalFn = cellResult.columnMetrics.reduce((sum, cm) => sum + cm.fn, 0)
    
    return { 
      mode, 
      config, 
      columns, 
      validation, 
      summary: { 
        rowsTotal: Math.max(safeActual.length, safeExpected.length), 
        rowsMatched, 
        cellsTotal: cellResult.totalCells, 
        cellsCorrect: cellResult.matchingCells,
        cellsFp: totalFp,
        cellsFn: totalFn
      }, 
      rowPairs: rowPairsResult, 
      unmatchedActual, 
      unmatchedExpected, 
      columnMetrics: colMetrics, 
      explanations: [] 
    }
  }

  // mode === 'row'
  const threshold = config.similarityThreshold ?? 0.8
  let pairs: Array<[number, number]> = []
  if (config.strategy === 'key' && config.keyColumns && config.keyColumns.length > 0) {
    const key = (r: TableValueRow) => config.keyColumns!.map(k => String(normalizeValue(r?.[k]))).join('||')
    const mapE = new Map<string, number>()
    for (let j = 0; j < safeExpected.length; j++) mapE.set(key(safeExpected[j]), j)
    const usedExpected = new Set<number>()
    for (let i = 0; i < safeActual.length; i++) {
      const j = mapE.get(key(safeActual[i]))
      if (j !== undefined && !usedExpected.has(j)) {
        pairs.push([i, j])
        usedExpected.add(j)
      }
    }
  } else {
    const cols = config.similarityColumns && config.similarityColumns.length > 0 ? config.similarityColumns : columns
    pairs = greedyMatch(safeActual, safeExpected, cols, threshold)
  }

  const usedA = new Set(pairs.map(p => p[0]))
  const usedB = new Set(pairs.map(p => p[1]))
  const unmatchedActual = safeActual.filter((_, i) => !usedA.has(i))
  const unmatchedExpected = safeExpected.filter((_, j) => !usedB.has(j))

  const rowPairs = [] as TableComparisonResult['rowPairs']
  const colMetrics: Record<string, any> = {}
  let rowsMatched = 0, cellsTotal = 0, cellsCorrect = 0
  
  // Initialize column metrics
  for (const c of columns) {
    colMetrics[c] = { total: 0, correct: 0, fp: 0, fn: 0, tn: 0 }
  }
  
  for (const [i, j] of pairs) {
    const a = safeActual[i]
    const e = safeExpected[j]
    const cells = [] as TableComparisonResult['rowPairs'][number]['cells']
    let allMatch = true
    for (const c of columns) {
      const actualValue = a?.[c]
      const expectedValue = e?.[c]
      const st = compareCell(actualValue, expectedValue, opts?.fieldName, c, opts?.stringCfg, opts?.fieldRules)
      cells.push({ column: c, status: st })
      cellsTotal++
      
      // Determine if values are empty/null
      const actualEmpty = actualValue === null || actualValue === undefined || toComparableString(actualValue) === ''
      const expectedEmpty = expectedValue === null || expectedValue === undefined || toComparableString(expectedValue) === ''
      
      if (st === 'match') { 
        cellsCorrect++; 
        colMetrics[c].correct++;
        // If both are empty, it's a true negative
        if (actualEmpty && expectedEmpty) {
          colMetrics[c].tn++
        }
      } else {
        if (st === 'missing') {
          colMetrics[c].fn++
        } else if (st === 'extra') {
          colMetrics[c].fp++
        } else if (st === 'mismatch') {
          // For mismatch, determine if it's FP or FN
          if (expectedEmpty && !actualEmpty) {
            colMetrics[c].fp++
          } else if (actualEmpty && !expectedEmpty) {
            colMetrics[c].fn++
          } else {
            colMetrics[c].fp++
          }
        }
        allMatch = false
      }
      colMetrics[c].total++
    }
    if (allMatch) rowsMatched++
    rowPairs.push({ actual: a, expected: e, cells })
  }

  // account column totals for unmatched rows (treat as FN/FP)
  for (let i = 0; i < unmatchedExpected.length; i++) {
    for (const c of columns) {
      colMetrics[c].total++
      colMetrics[c].fn++
    }
  }
  for (let i = 0; i < unmatchedActual.length; i++) {
    for (const c of columns) {
      colMetrics[c].total++
      colMetrics[c].fp++
    }
  }

  return {
    mode,
    config,
    columns,
    validation,
    summary: {
      rowsTotal: Math.max(safeActual.length, safeExpected.length),
      rowsMatched,
      cellsTotal,
      cellsCorrect
    },
    rowPairs,
    unmatchedActual,
    unmatchedExpected,
    columnMetrics: colMetrics,
    explanations: []
  }
}


