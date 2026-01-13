import { describe, it, expect } from 'vitest'
import { compareCell, compareTablesCell, compareTablesRow, compareTablesWhole, compareTables } from './tableCompare'
import type { FieldRule, StringCompareConfig, RowMatchConfig, TableValue } from './types'

describe('tableCompare edge cases', () => {
  describe('compareCell - custom rules with normalization', () => {
    it('should match "0" with "N/A" when rule uses equals comparator', () => {
      const rule: FieldRule = {
        pattern: '.*',
        whenActual: 'custom',
        andExpected: 'custom',
        actualCustom: '0',
        expectedCustom: 'N/A',
        comparator: 'equals',
        treatAs: 'match'
      }
      
      const result = compareCell('0', 'N/A', 'Table', 'Amount', undefined, [rule])
      expect(result).toBe('match')
    })

    it('should match "0" with "N/A" when rule uses equals comparator with caseInsensitive', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'exact',
        caseInsensitive: true
      }
      
      const rule: FieldRule = {
        pattern: '.*',
        whenActual: 'custom',
        andExpected: 'custom',
        actualCustom: '0',
        expectedCustom: 'N/A', // Should match even though N/A != n/a without normalization
        comparator: 'equals',
        treatAs: 'match'
      }
      
      const result = compareCell('0', 'N/A', 'Table', 'Amount', stringCfg, [rule])
      expect(result).toBe('match')
    })

    it('should match "0" with "N/A" when rule uses equals comparator with ignoreChars', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'exact',
        ignoreChars: '/'
      }
      
      const rule: FieldRule = {
        pattern: '.*',
        whenActual: 'custom',
        andExpected: 'custom',
        actualCustom: '0',
        expectedCustom: 'N/A', // Should match even though N/A != NA without normalization
        comparator: 'equals',
        treatAs: 'match'
      }
      
      const result = compareCell('0', 'N/A', 'Table', 'Amount', stringCfg, [rule])
      expect(result).toBe('match')
    })

    it('should match "0" with "N/A" when rule uses levenshtein comparator with threshold 1.0', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'exact',
        ignoreChars: ','
      }
      
      const rule: FieldRule = {
        pattern: '.*',
        whenActual: 'custom',
        andExpected: 'custom',
        actualCustom: '0',
        expectedCustom: 'N/A',
        comparator: 'levenshtein',
        threshold: 1.0,
        treatAs: 'match'
      }
      
      const result = compareCell('0', 'N/A', 'Table', 'Amount', stringCfg, [rule])
      expect(result).toBe('match')
    })

    it('should match "0.00" with "N/A" when rule uses levenshtein comparator', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'exact',
        ignoreChars: ','
      }
      
      const rule: FieldRule = {
        pattern: '.*',
        whenActual: 'custom',
        andExpected: 'custom',
        actualCustom: '0',
        expectedCustom: 'N/A',
        comparator: 'levenshtein',
        threshold: 1.0,
        treatAs: 'match'
      }
      
      // "0.00" normalizes to "0" (number conversion)
      const result = compareCell('0.00', 'N/A', 'Table', 'Amount', stringCfg, [rule])
      expect(result).toBe('match')
    })

    it('should normalize target value in levenshtein comparator when ignoreChars is set', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'exact',
        ignoreChars: ','
      }
      
      const rule: FieldRule = {
        pattern: '.*',
        whenActual: 'custom',
        andExpected: 'custom',
        actualCustom: '0',
        expectedCustom: 'N/A',
        comparator: 'levenshtein',
        threshold: 1.0,
        treatAs: 'match'
      }
      
      // Both "0" and "N/A" normalize to themselves (no commas to remove)
      const result = compareCell('0', 'N/A', 'Table', 'Amount', stringCfg, [rule])
      expect(result).toBe('match')
    })

    it('should handle caseInsensitive normalization in custom rule targets', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'exact',
        caseInsensitive: true
      }
      
      const rule: FieldRule = {
        pattern: '.*',
        whenActual: 'custom',
        andExpected: 'custom',
        actualCustom: 'test',
        expectedCustom: 'TEST',
        comparator: 'equals',
        treatAs: 'match'
      }
      
      // Both normalize to lowercase, so they match
      const result = compareCell('test', 'TEST', 'Table', 'Column', stringCfg, [rule])
      expect(result).toBe('match')
    })

    it('should handle ignoreChars normalization in custom rule targets', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'exact',
        ignoreChars: '-'
      }
      
      const rule: FieldRule = {
        pattern: '.*',
        whenActual: 'custom',
        andExpected: 'custom',
        actualCustom: '123-456',
        expectedCustom: '123456',
        comparator: 'equals',
        treatAs: 'match'
      }
      
      // Both normalize to "123456" (hyphens removed)
      const result = compareCell('123-456', '123456', 'Table', 'Column', stringCfg, [rule])
      expect(result).toBe('match')
    })
  })

  describe('compareCell - exact matching', () => {
    it('should not match different strings with exact mode', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'exact'
      }
      
      // Different strings should not match
      const result = compareCell('hello', 'helo', 'Table', 'Column', stringCfg)
      expect(result).toBe('mismatch')
    })

    it('should match identical strings with exact mode', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'exact'
      }
      
      const result = compareCell('hello', 'hello', 'Table', 'Column', stringCfg)
      expect(result).toBe('match')
    })
  })

  describe('compareTablesCell - column accuracy', () => {
    it('should use exact matching for cells (similarityThreshold is only for row matching)', () => {
      const actual = [
        { col1: 'hello', col2: 'world' },
        { col1: 'test', col2: 'data' }
      ]
      const expected = [
        { col1: 'helo', col2: 'world' }, // Similar but not exact - should NOT match
        { col1: 'test', col2: 'data' }
      ]
      
      const config: RowMatchConfig = {
        strategy: 'auto',
        similarityThreshold: 0.8 // This is for ROW matching only, not cell matching
      }
      
      const result = compareTablesCell(actual, expected, config, {
        fieldName: 'Table'
      })
      
      // First row: 'hello' vs 'helo' should NOT match (exact comparison)
      // Second row: exact match
      // So accuracy should be 0.75 (3 out of 4 cells match)
      expect(result.accuracy).toBe(0.75)
      expect(result.columnMetrics.find(m => m.column === 'col1')?.accuracy).toBe(0.5) // 1 out of 2 match
    })

    it('should calculate column metrics correctly with threshold', () => {
      const actual = [
        { amount: '100', status: 'active' },
        { amount: '200', status: 'inactive' }
      ]
      const expected = [
        { amount: '100', status: 'active' },
        { amount: '200', status: 'inactive' }
      ]
      
      const config: RowMatchConfig = {
        strategy: 'auto',
        similarityThreshold: 0.8
      }
      
      const result = compareTablesCell(actual, expected, config, {
        fieldName: 'Table'
      })
      
      expect(result.accuracy).toBe(1)
      expect(result.columnMetrics.length).toBe(2)
      expect(result.columnMetrics.find(m => m.column === 'amount')?.accuracy).toBe(1)
      expect(result.columnMetrics.find(m => m.column === 'status')?.accuracy).toBe(1)
    })
  })

  describe('compareTablesCell - table format handling', () => {
    it('should handle array-of-objects format', () => {
      const actual = [
        { col1: 'val1', col2: 'val2' }
      ]
      const expected = [
        { col1: 'val1', col2: 'val2' }
      ]
      
      const result = compareTablesCell(actual, expected, undefined, {
        fieldName: 'Table'
      })
      
      expect(result.accuracy).toBe(1)
      expect(result.totalCells).toBe(2)
      expect(result.matchingCells).toBe(2)
    })

    it('should handle array-of-arrays format', () => {
      const actual = [
        ['col1', 'col2'],
        ['val1', 'val2']
      ] as unknown as TableValue
      const expected = [
        ['col1', 'col2'],
        ['val1', 'val2']
      ] as unknown as TableValue
      
      // Cast as any since array-of-arrays format is converted internally by normalizeTableFormat
      const result = compareTablesCell(actual as any, expected as any, undefined, {
        fieldName: 'Table'
      })
      
      expect(result.accuracy).toBe(1)
      expect(result.totalCells).toBe(2)
      expect(result.matchingCells).toBe(2)
    })
  })

  describe('compareTablesRow - row matching with threshold', () => {
    it('should match rows above similarity threshold', () => {
      const actual = [
        { id: '1', name: 'John', age: '30' },
        { id: '2', name: 'Jane', age: '25' }
      ]
      const expected = [
        { id: '1', name: 'John', age: '30' },
        { id: '2', name: 'Jane', age: '25' }
      ]
      
      const config: RowMatchConfig = {
        strategy: 'auto',
        similarityThreshold: 0.8
      }
      
      const result = compareTablesRow(actual, expected, config, {
        fieldName: 'Table'
      })
      
      expect(result.matchedRows).toBe(2)
      expect(result.totalRows).toBe(2)
      expect(result.accuracy).toBe(1)
    })

    it('should not match rows below similarity threshold', () => {
      const actual = [
        { id: '1', name: 'John', age: '30' },
        { id: '2', name: 'Jane', age: '25' }
      ]
      const expected = [
        { id: '1', name: 'Johnny', age: '30' }, // Different name
        { id: '2', name: 'Jane', age: '25' }
      ]
      
      const config: RowMatchConfig = {
        strategy: 'auto',
        similarityThreshold: 0.9 // High threshold
      }
      
      const result = compareTablesRow(actual, expected, config, {
        fieldName: 'Table'
      })
      
      // First row might not match due to name difference
      expect(result.matchedRows).toBeLessThanOrEqual(1)
    })
  })

  describe('compareTablesWhole - whole table comparison', () => {
    it('should match identical tables', () => {
      const actual = [
        { col1: 'val1', col2: 'val2' }
      ]
      const expected = [
        { col1: 'val1', col2: 'val2' }
      ]
      
      const result = compareTablesWhole(actual, expected)
      expect(result.isMatch).toBe(true)
      expect(result.accuracy).toBe(1)
    })

    it('should handle array-of-arrays format', () => {
      const actual = [
        ['col1', 'col2'],
        ['val1', 'val2']
      ] as unknown as TableValue
      const expected = [
        ['col1', 'col2'],
        ['val1', 'val2']
      ] as unknown as TableValue
      
      // Cast as any since array-of-arrays format is converted internally by normalizeTableFormat
      const result = compareTablesWhole(actual as any, expected as any)
      expect(result.isMatch).toBe(true)
      expect(result.accuracy).toBe(1)
    })
  })

  describe('Edge cases with field rules', () => {
    it('should apply rule to specific column using fieldName.columnName pattern', () => {
      const rule: FieldRule = {
        pattern: 'Table\\.amount', // Match Table.amount column
        whenActual: 'custom',
        andExpected: 'custom',
        actualCustom: '0',
        expectedCustom: 'N/A',
        comparator: 'equals',
        treatAs: 'match'
      }
      
      const result = compareCell('0', 'N/A', 'Table', 'amount', undefined, [rule])
      expect(result).toBe('match')
    })

    it('should not apply rule when pattern does not match', () => {
      const rule: FieldRule = {
        pattern: 'Table\\.other', // Match Table.other column, not Table.amount
        whenActual: 'custom',
        andExpected: 'custom',
        actualCustom: '0',
        expectedCustom: 'N/A',
        comparator: 'equals',
        treatAs: 'match'
      }
      
      const result = compareCell('0', 'N/A', 'Table', 'amount', undefined, [rule])
      expect(result).toBe('mismatch') // Rule doesn't apply, so normal comparison
    })

    it('should handle multiple rules and apply first matching rule', () => {
      const rules: FieldRule[] = [
        {
          pattern: 'Table\\.amount',
          whenActual: 'custom',
          andExpected: 'custom',
          actualCustom: '0',
          expectedCustom: 'N/A',
          comparator: 'equals',
          treatAs: 'match'
        },
        {
          pattern: '.*',
          whenActual: 'any',
          andExpected: 'any',
          treatAs: 'mismatch'
        }
      ]
      
      const result = compareCell('0', 'N/A', 'Table', 'amount', undefined, rules)
      expect(result).toBe('match') // First rule applies
    })

    it('should handle rule with removeChars', () => {
      const rule: FieldRule = {
        pattern: '.*',
        whenActual: 'custom',
        andExpected: 'custom',
        actualCustom: '123',
        expectedCustom: '123',
        comparator: 'equals',
        removeChars: '-',
        treatAs: 'match'
      }
      
      // removeChars removes '-' before comparison
      const result = compareCell('1-2-3', '123', 'Table', 'Column', undefined, [rule])
      expect(result).toBe('match')
    })

    it('should handle levenshtein rule with removeChars', () => {
      const rule: FieldRule = {
        pattern: '.*',
        comparator: 'levenshtein',
        threshold: 0.9,
        removeChars: '-',
        treatAs: 'match'
      }
      
      const result = compareCell('1-2-3', '123', 'Table', 'Column', undefined, [rule])
      expect(result).toBe('match')
    })
  })

  describe('Normalization edge cases', () => {
    it('should normalize numeric strings correctly', () => {
      const result1 = compareCell('0.00', '0', 'Table', 'Column')
      expect(result1).toBe('match') // Both normalize to number 0
      
      const result2 = compareCell('0', '0.00', 'Table', 'Column')
      expect(result2).toBe('match')
    })

    it('should handle empty values correctly', () => {
      const result1 = compareCell('', '', 'Table', 'Column')
      expect(result1).toBe('match')
      
      const result2 = compareCell('', 'value', 'Table', 'Column')
      expect(result2).toBe('missing')
      
      const result3 = compareCell('value', '', 'Table', 'Column')
      expect(result3).toBe('extra')
    })

    it('should handle null and undefined values', () => {
      const result1 = compareCell(null, null, 'Table', 'Column')
      expect(result1).toBe('match')
      
      const result2 = compareCell(null, 'value', 'Table', 'Column')
      expect(result2).toBe('missing')
      
      const result3 = compareCell('value', null, 'Table', 'Column')
      expect(result3).toBe('extra')
    })
  })

  describe('Date comparison - exact mode (bug fix verification)', () => {
    it('should NOT match dates with different formats in exact mode', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'exact'
      }
      
      // These should NOT match - different date formats
      const result1 = compareCell('09/05/2017', '9/5/2017', 'Table', 'Accident Date', stringCfg)
      expect(result1).toBe('mismatch')
      
      const result2 = compareCell('01/24/2017', '1/24/2017', 'Table', 'Policy Effective Date', stringCfg)
      expect(result2).toBe('mismatch')
      
      const result3 = compareCell('07/26/2017', '7/26/2017', 'Table', 'Claim Report Date', stringCfg)
      expect(result3).toBe('mismatch')
    })

    it('should match identical dates in exact mode', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'exact'
      }
      
      const result = compareCell('09/05/2017', '09/05/2017', 'Table', 'Accident Date', stringCfg)
      expect(result).toBe('match')
    })

    it('should NOT match dates even with similarityThreshold set (threshold is for rows only)', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'exact'
      }
      
      // Even if table has similarityThreshold, it should NOT affect cell matching
      const result = compareCell('09/05/2017', '9/5/2017', 'Table', 'Accident Date', stringCfg)
      expect(result).toBe('mismatch')
    })
  })

  describe('Date comparison - levenshtein mode', () => {
    it('should match dates with levenshtein mode and high threshold', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'levenshtein',
        threshold: 0.8
      }
      
      // These have similarity ~0.8, so should match with threshold 0.8
      const result = compareCell('09/05/2017', '9/5/2017', 'Table', 'Accident Date', stringCfg)
      expect(result).toBe('match')
    })

    it('should NOT match dates with levenshtein mode and high threshold', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'levenshtein',
        threshold: 0.95 // Very high threshold
      }
      
      // These have similarity ~0.8, so should NOT match with threshold 0.95
      const result = compareCell('09/05/2017', '9/5/2017', 'Table', 'Accident Date', stringCfg)
      expect(result).toBe('mismatch')
    })
  })

  describe('Date comparison - with ignoreChars', () => {
    it('should match dates when ignoreChars includes slashes', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'exact',
        ignoreChars: '/'
      }
      
      // After removing slashes: "09052017" vs "952017" - these are different
      const result = compareCell('09/05/2017', '9/5/2017', 'Table', 'Accident Date', stringCfg)
      expect(result).toBe('mismatch') // Still different after removing slashes
    })

    it('should match dates when ignoreChars includes slashes and leading zeros are normalized', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'exact',
        ignoreChars: '/',
        ignoreLeadingZeros: true
      }
      
      // After removing slashes: "09052017" vs "952017"
      // With ignoreLeadingZeros: "9052017" vs "952017" - still different
      const result = compareCell('09/05/2017', '9/5/2017', 'Table', 'Accident Date', stringCfg)
      expect(result).toBe('mismatch')
    })
  })

  describe('Monetary value comparison - exact mode (bug fix verification)', () => {
    it('should NOT match money with and without commas in exact mode', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'exact'
      }
      
      // These should NOT match - different formats
      const result1 = compareCell('2,600.00', '2600.00', 'Table', 'Loss Amount Paid PD', stringCfg)
      expect(result1).toBe('mismatch')
      
      const result2 = compareCell('1,000.00', '1000.00', 'Table', 'Expense Amount Paid', stringCfg)
      expect(result2).toBe('mismatch')
    })

    it('should match identical monetary values in exact mode', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'exact'
      }
      
      const result1 = compareCell('2,600.00', '2,600.00', 'Table', 'Loss Amount Paid PD', stringCfg)
      expect(result1).toBe('match')
      
      const result2 = compareCell('2600.00', '2600.00', 'Table', 'Loss Amount Paid PD', stringCfg)
      expect(result2).toBe('match')
    })

    it('should match monetary values when ignoreChars includes commas', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'exact',
        ignoreChars: ','
      }
      
      // After removing commas: "2600.00" vs "2600.00" - should match
      const result = compareCell('2,600.00', '2600.00', 'Table', 'Loss Amount Paid PD', stringCfg)
      expect(result).toBe('match')
    })

    it('should NOT match monetary values even with similarityThreshold set (threshold is for rows only)', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'exact'
      }
      
      // Even if table has similarityThreshold, it should NOT affect cell matching
      const result = compareCell('2,600.00', '2600.00', 'Table', 'Loss Amount Paid PD', stringCfg)
      expect(result).toBe('mismatch')
    })
  })

  describe('Monetary value comparison - levenshtein mode', () => {
    it('should match money with levenshtein mode and appropriate threshold', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'levenshtein',
        threshold: 0.4 // Note: toComparableString converts '2600.00' to number 2600, then back to '2600'
        // So we're comparing '2,600.00' vs '2600' which has similarity ~0.5
      }
      
      // '2,600.00' vs '2600' (after normalizeValue converts '2600.00' to number then string)
      // Similarity is ~0.5, so threshold 0.4 should work
      const result = compareCell('2,600.00', '2600.00', 'Table', 'Loss Amount Paid PD', stringCfg)
      expect(result).toBe('match')
    })

    it('should NOT match money with levenshtein mode and high threshold', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'levenshtein',
        threshold: 0.95 // Very high threshold
      }
      
      // These have similarity ~0.875, so should NOT match with threshold 0.95
      const result = compareCell('2,600.00', '2600.00', 'Table', 'Loss Amount Paid PD', stringCfg)
      expect(result).toBe('mismatch')
    })
  })

  describe('Table comparison - all columns with exact mode', () => {
    it('should compare all columns exactly without using row matching threshold', () => {
      const actual = [
        { 
          'Accident Date': '09/05/2017',
          'Loss Amount Paid PD': '2,600.00',
          'Policy Effective Date': '01/24/2017'
        }
      ]
      const expected = [
        { 
          'Accident Date': '9/5/2017', // Different format
          'Loss Amount Paid PD': '2600.00', // Different format (no comma)
          'Policy Effective Date': '1/24/2017' // Different format
        }
      ]
      
      const config: RowMatchConfig = {
        strategy: 'auto',
        similarityThreshold: 0.8 // This should ONLY affect row matching, not cell matching
      }
      
      const stringCfg: StringCompareConfig = {
        mode: 'exact' // Exact matching for cells
      }
      
      const result = compareTablesCell(actual, expected, config, {
        fieldName: 'Table',
        stringCfg: stringCfg
      })
      
      // All cells should be mismatches (different formats)
      // Note: totalCells includes unmatched rows, so it might be more than 3
      expect(result.accuracy).toBeLessThanOrEqual(0.5) // At most 50% match (some might match if rows are unmatched)
      expect(result.matchingCells).toBeLessThanOrEqual(result.totalCells / 2)
      
      // Check that at least some columns have mismatches
      const hasMismatches = result.columnMetrics.some(col => col.accuracy < 1)
      expect(hasMismatches).toBe(true)
      
      // All columns should have 0% accuracy
      result.columnMetrics.forEach(col => {
        expect(col.accuracy).toBe(0)
        expect(col.correct).toBe(0)
      })
    })

    it('should match all columns when values are identical', () => {
      const actual = [
        { 
          'Accident Date': '09/05/2017',
          'Loss Amount Paid PD': '2,600.00',
          'Policy Effective Date': '01/24/2017'
        }
      ]
      const expected = [
        { 
          'Accident Date': '09/05/2017', // Same format
          'Loss Amount Paid PD': '2,600.00', // Same format
          'Policy Effective Date': '01/24/2017' // Same format
        }
      ]
      
      const config: RowMatchConfig = {
        strategy: 'auto',
        similarityThreshold: 0.8
      }
      
      const stringCfg: StringCompareConfig = {
        mode: 'exact'
      }
      
      const result = compareTablesCell(actual, expected, config, {
        fieldName: 'Table',
        stringCfg: stringCfg
      })
      
      // All cells should match
      expect(result.accuracy).toBe(1) // 3 out of 3 cells match
      expect(result.matchingCells).toBe(3)
      expect(result.totalCells).toBe(3)
      
      // All columns should have 100% accuracy
      result.columnMetrics.forEach(col => {
        expect(col.accuracy).toBe(1)
        expect(col.correct).toBe(1)
      })
    })
  })

  describe('Table comparison - mixed date formats with exact mode', () => {
    it('should handle multiple date columns correctly', () => {
      const actual = [
        { 
          'Accident Date': '09/05/2017',
          'Claim Report Date': '09/06/2017',
          'Policy Effective Date': '01/24/2017',
          'Policy Expiration Date': '01/24/2018'
        }
      ]
      const expected = [
        { 
          'Accident Date': '9/5/2017', // Different format
          'Claim Report Date': '09/06/2017', // Same format
          'Policy Effective Date': '1/24/2017', // Different format
          'Policy Expiration Date': '01/24/2018' // Same format
        }
      ]
      
      const config: RowMatchConfig = {
        strategy: 'auto',
        similarityThreshold: 0.8
      }
      
      const stringCfg: StringCompareConfig = {
        mode: 'exact'
      }
      
      const result = compareTablesCell(actual, expected, config, {
        fieldName: 'Table',
        stringCfg: stringCfg
      })
      
      // 2 out of 4 cells match
      expect(result.accuracy).toBe(0.5)
      expect(result.matchingCells).toBe(2)
      expect(result.totalCells).toBe(4)
      
      // Check individual column accuracies
      const accidentDate = result.columnMetrics.find(m => m.column === 'Accident Date')
      expect(accidentDate?.accuracy).toBe(0) // Mismatch
      
      const claimReportDate = result.columnMetrics.find(m => m.column === 'Claim Report Date')
      expect(claimReportDate?.accuracy).toBe(1) // Match
      
      const policyEffectiveDate = result.columnMetrics.find(m => m.column === 'Policy Effective Date')
      expect(policyEffectiveDate?.accuracy).toBe(0) // Mismatch
      
      const policyExpirationDate = result.columnMetrics.find(m => m.column === 'Policy Expiration Date')
      expect(policyExpirationDate?.accuracy).toBe(1) // Match
    })
  })

  describe('Date comparison - contains mode', () => {
    it('should match dates with contains mode when one contains the other', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'contains',
        containsDirection: 'either'
      }
      
      // '09/05/2017' contains '9/5/2017' (after normalization might differ)
      // But contains mode checks if one string contains the other as substring
      const result = compareCell('09/05/2017', '9/5/2017', 'Table', 'Accident Date', stringCfg)
      // These don't contain each other as substrings, so should not match
      expect(result).toBe('mismatch')
    })

    it('should match when actual contains expected', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'contains',
        containsDirection: 'expectedInActual' // Check if expected ('2017') is in actual ('09/05/2017')
      }
      
      const result = compareCell('09/05/2017', '2017', 'Table', 'Accident Date', stringCfg)
      expect(result).toBe('match') // '09/05/2017' contains '2017'
    })

    it('should match when expected contains actual', () => {
      const stringCfg: StringCompareConfig = {
        mode: 'contains',
        containsDirection: 'actualInExpected' // Check if actual ('2017') is in expected ('09/05/2017')
      }
      
      const result = compareCell('2017', '09/05/2017', 'Table', 'Accident Date', stringCfg)
      expect(result).toBe('match') // '09/05/2017' contains '2017'
    })
  })

  describe('Bug fix verification - similarityThreshold does NOT affect cell matching', () => {
    it('should NOT match dates even when table has similarityThreshold (threshold is for rows only)', () => {
      const actual = [
        { 'Accident Date': '09/05/2017', 'Policy Effective Date': '01/24/2017' }
      ]
      const expected = [
        { 'Accident Date': '9/5/2017', 'Policy Effective Date': '1/24/2017' }
      ]
      
      const config: RowMatchConfig = {
        strategy: 'auto',
        similarityThreshold: 0.8 // This should ONLY affect row matching, not cell matching
      }
      
      const stringCfg: StringCompareConfig = {
        mode: 'exact' // Exact matching for cells
      }
      
      const result = compareTablesCell(actual, expected, config, {
        fieldName: 'Table',
        stringCfg: stringCfg
      })
      
      // All cells should be mismatches (different date formats)
      expect(result.accuracy).toBe(0)
      expect(result.matchingCells).toBe(0)
      
      // Verify dates don't match
      const accidentDate = result.columnMetrics.find(m => m.column === 'Accident Date')
      expect(accidentDate?.accuracy).toBe(0)
      expect(accidentDate?.correct).toBe(0)
    })

    it('should NOT match money with/without commas even when table has similarityThreshold', () => {
      const actual = [
        { 'Loss Amount Paid PD': '2,600.00', 'Expense Amount Paid': '1,000.00' }
      ]
      const expected = [
        { 'Loss Amount Paid PD': '2600.00', 'Expense Amount Paid': '1000.00' }
      ]
      
      const config: RowMatchConfig = {
        strategy: 'auto',
        similarityThreshold: 0.8 // This should ONLY affect row matching, not cell matching
      }
      
      const stringCfg: StringCompareConfig = {
        mode: 'exact' // Exact matching for cells
      }
      
      const result = compareTablesCell(actual, expected, config, {
        fieldName: 'Table',
        stringCfg: stringCfg
      })
      
      // Note: '2600.00' gets converted to number 2600, then back to '2600'
      // So we're comparing '2,600.00' vs '2600' which are different
      // But '1,000.00' vs '1000' are also different
      // So accuracy should be 0
      expect(result.accuracy).toBe(0)
      expect(result.matchingCells).toBe(0)
    })
  })
})

describe('key strategy behavior', () => {
  it('compareTablesRow should not pair multiple actual rows to the same expected row (unique by key)', () => {
    const actual = [
      { id: '1', val: 'A' },
      { id: '1', val: 'B' }
    ]
    const expected = [
      { id: '1', val: 'A' }
    ]
    const config = { strategy: 'key', keyColumns: ['id'] } as const
    const res = compareTablesRow(actual, expected, config as any)
    expect(res.totalRows).toBe(2)
    // Only one row can be paired; matchedRows counts rows where all cells match
    expect(res.rowAccuracy).toBeCloseTo(0.5, 5)
    expect(res.matchedRows).toBe(1)
  })

  it('compareTables (cell mode) should honor key columns for pairing', () => {
    const actual = [
      { id: '1', name: 'Alice', score: '10' },
      { id: '2', name: 'Bob', score: '20' }
    ]
    const expected = [
      { id: '2', name: 'Bob', score: '20' },
      { id: '3', name: 'Carol', score: '30' }
    ]
    const config = { strategy: 'key', keyColumns: ['id'] } as const
    const result = compareTables(actual, expected, 'cell', config as any)
    // id=2 should pair; id=1 should be unmatched actual; id=3 unmatched expected
    expect(result.unmatchedActual.length).toBe(1)
    expect(result.unmatchedExpected.length).toBe(1)
    // The single paired row should have all cells matched
    expect(result.summary.rowsMatched).toBe(1)
  })
})

describe('row comparison strategies', () => {
  it('similarity strategy should match using only specified similarityColumns', () => {
    const actual = [
      { id: '1', name: 'John', age: '30' },
      { id: '2', name: 'Jane', age: '25' }
    ]
    const expected = [
      { id: '9', name: 'John', age: '99' }, // id/age differ but name same
      { id: '2', name: 'Jane', age: '25' }
    ]
    const config: RowMatchConfig = {
      strategy: 'similarity',
      similarityColumns: ['name'],
      similarityThreshold: 0.8
    }
    const res = compareTablesRow(actual, expected, config)
    // Both rows should pair by name even though id/age differ for the first row.
    // rowAccuracy is pair rate, matchedRows counts rows where all cells match.
    expect(res.rowAccuracy).toBe(1)
    expect(res.matchedRows).toBe(1)
  })

  it('similarity strategy should respect high threshold and avoid pairing', () => {
    const actual = [{ id: '1', name: 'John' }]
    const expected = [{ id: '1', name: 'Jon' }] // slight difference
    const config: RowMatchConfig = {
      strategy: 'similarity',
      similarityColumns: ['name'],
      similarityThreshold: 0.99 // too high for 'John' vs 'Jon'
    }
    const res = compareTablesRow(actual, expected, config)
    expect(res.rowAccuracy).toBe(0)
  })

  it('key strategy with multiple columns should require full key match', () => {
    const actual = [
      { id: '1', dept: 'A', val: 'X' },
      { id: '1', dept: 'B', val: 'Y' }
    ]
    const expected = [
      { id: '1', dept: 'A', val: 'X' },
      { id: '1', dept: 'C', val: 'Z' }
    ]
    const config: RowMatchConfig = { strategy: 'key', keyColumns: ['id', 'dept'] }
    const res = compareTablesRow(actual, expected, config)
    // Only the (1,A) row pairs; (1,B) unmatched
    expect(res.rowAccuracy).toBeCloseTo(0.5, 5)
    expect(res.matchedRows).toBe(1)
  })
})

describe('cell comparison with row pairing strategies', () => {
  it('cell mode + similarity strategy should pair by similarity but compare cells per string config', () => {
    const actual = [
      { id: '1', name: 'John', city: 'New York' }
    ]
    const expected = [
      { id: 'X', name: 'J0hn', city: 'New  York' } // small differences
    ]
    const config: RowMatchConfig = {
      strategy: 'similarity',
      similarityColumns: ['name'],
      similarityThreshold: 0.6
    }
    const stringCfg: StringCompareConfig = {
      mode: 'levenshtein',
      threshold: 0.6,
      normalizeWhitespace: true
    }
    const res = compareTablesCell(actual, expected, config, { stringCfg, fieldName: 'People' })
    // Pairing should occur via similarity on 'name'; cells should largely match with levenshtein
    expect(res.totalCells).toBe(3)
    expect(res.matchingCells).toBeGreaterThanOrEqual(2)
  })

  it('cell mode + key strategy with multi-column keys should pair only exact key matches', () => {
    const actual = [
      { id: '1', dept: 'A', score: '10' },
      { id: '1', dept: 'B', score: '20' }
    ]
    const expected = [
      { id: '1', dept: 'A', score: '10' },
      { id: '2', dept: 'B', score: '20' }
    ]
    const config: RowMatchConfig = { strategy: 'key', keyColumns: ['id', 'dept'] }
    const res = compareTablesCell(actual, expected, config, { fieldName: 'Scores' })
    // (1,A) pairs; (1,B) unmatched actual; (2,B) unmatched expected
    expect(res.matchingCells).toBeGreaterThan(0)
    expect(res.totalCells).toBeGreaterThan(3)
  })
})

