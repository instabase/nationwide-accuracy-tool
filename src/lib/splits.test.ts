import { describe, it, expect } from 'vitest'
import { compareSplits } from './splits'
import type { DocumentSplit } from './types'

describe('scalar comparison normalization and rules', () => {
  function makeSplit(fields: Record<string, unknown>, id: string): DocumentSplit {
    return {
      splitId: id,
      documentKey: `doc_${id}`,
      className: 'Other',
      normalizedClass: 'Other',
      pageNumbers: [1],
      pageRange: '1',
      fields,
    }
  }

  it('normalizes whitespace and case', () => {
    const a = makeSplit({ name: '  Hello   World  ' }, 'a')
    const e = makeSplit({ name: 'hello world' }, 'e')
    const comps = compareSplits([a], [e], 'cell', { strategy: 'auto' }, {
      mode: 'exact',
      caseInsensitive: true,
      trim: true,
      normalizeWhitespace: true,
    })
    const fc = comps[0].fieldComparisons.find(f => f.fieldName === 'name')!
    expect(fc.status).toBe('match')
  })

  it('ignores leading zeros', () => {
    const a = makeSplit({ code: '0007' }, 'a1')
    const e = makeSplit({ code: '7' }, 'e1')
    const comps = compareSplits([a], [e], 'cell', { strategy: 'auto' }, {
      mode: 'exact',
      trim: true,
      normalizeWhitespace: true,
      ignoreLeadingZeros: true,
    })
    const fc = comps[0].fieldComparisons.find(f => f.fieldName === 'code')!
    expect(fc.status).toBe('match')
  })

  it('applies rule: custom levenshtein', () => {
    const a = makeSplit({ city: 'San Fransisco' }, 'a2')
    const e = makeSplit({ city: 'San Francisco' }, 'e2')
    const comps = compareSplits([a], [e], 'cell', { strategy: 'auto' }, { mode: 'exact', threshold: 0.9 }, [
      { pattern: 'city', whenActual: 'custom', actualCustom: 'San Francisco', comparator: 'levenshtein', threshold: 0.8, andExpected: 'any', treatAs: 'match' }
    ])
    const fc = comps[0].fieldComparisons.find(f => f.fieldName === 'city')!
    expect(fc.status).toBe('match')
  })
})
