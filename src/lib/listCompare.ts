import type { CellStatus, StringCompareConfig, FieldRule } from './types'
import { compareCell } from './tableCompare'

/**
 * Represents a flattened list item with its dot-notation path
 */
export type FlattenedListItem = {
  path: string           // Dot notation path (e.g., "items.0.name", "items.1.subitems.0")
  value: unknown         // The actual value at this path
  depth: number          // Nesting depth
  isLeaf: boolean        // Whether this is a leaf value (not a container)
  parentPath: string     // Path to the parent (e.g., "items.0" for "items.0.name")
  index?: number         // Array index if this is an array element
}

/**
 * Represents the result of comparing two multilevel lists
 */
export type ListComparisonResult = {
  totalItems: number           // Total number of leaf items compared
  matchingItems: number        // Number of matching leaf items
  accuracy: number             // Overall accuracy (matchingItems / totalItems)
  itemPairs: ListItemPair[]    // Detailed comparison of each item
  missingPaths: string[]       // Paths that exist in expected but not in actual
  extraPaths: string[]         // Paths that exist in actual but not in expected
  pathMetrics: Record<string, PathMetric>  // Metrics grouped by parent path
}

/**
 * Metrics for a specific path prefix
 */
export type PathMetric = {
  total: number
  correct: number
  fp: number
  fn: number
}

/**
 * A pair of actual and expected values at the same path
 */
export type ListItemPair = {
  path: string
  actual?: unknown
  expected?: unknown
  status: CellStatus
}

/**
 * Flattens a nested structure (object or array) into dot-notation paths
 * 
 * @example
 * flattenToPathsArray(["a", "b"])
 * // Returns: [{ path: "0", value: "a" }, { path: "1", value: "b" }]
 * 
 * @example
 * flattenToPathsArray([{ name: "A", items: ["x", "y"] }])
 * // Returns: [
 * //   { path: "0.name", value: "A" },
 * //   { path: "0.items.0", value: "x" },
 * //   { path: "0.items.1", value: "y" }
 * // ]
 */
export function flattenToPaths(
  value: unknown,
  prefix: string = '',
  depth: number = 0,
  maxDepth: number = 10
): FlattenedListItem[] {
  const results: FlattenedListItem[] = []
  
  // Prevent infinite recursion
  if (depth > maxDepth) {
    return [{
      path: prefix || '(root)',
      value: value,
      depth,
      isLeaf: true,
      parentPath: getParentPath(prefix)
    }]
  }
  
  // Handle null/undefined
  if (value === null || value === undefined) {
    if (prefix) {
      results.push({
        path: prefix,
        value: value,
        depth,
        isLeaf: true,
        parentPath: getParentPath(prefix)
      })
    }
    return results
  }
  
  // Handle primitives (strings, numbers, booleans)
  if (typeof value !== 'object') {
    results.push({
      path: prefix || '(root)',
      value: value,
      depth,
      isLeaf: true,
      parentPath: getParentPath(prefix)
    })
    return results
  }
  
  // Handle arrays
  if (Array.isArray(value)) {
    if (value.length === 0) {
      // Empty array is a leaf
      results.push({
        path: prefix || '(root)',
        value: [],
        depth,
        isLeaf: true,
        parentPath: getParentPath(prefix)
      })
      return results
    }
    
    for (let i = 0; i < value.length; i++) {
      const childPath = prefix ? `${prefix}.${i}` : `${i}`
      const childResults = flattenToPaths(value[i], childPath, depth + 1, maxDepth)
      for (const item of childResults) {
        if (item.index === undefined && item.path === childPath) {
          item.index = i
        }
      }
      results.push(...childResults)
    }
    return results
  }
  
  // Handle objects
  const keys = Object.keys(value as object).sort()
  if (keys.length === 0) {
    // Empty object is a leaf
    results.push({
      path: prefix || '(root)',
      value: {},
      depth,
      isLeaf: true,
      parentPath: getParentPath(prefix)
    })
    return results
  }
  
  for (const key of keys) {
    const childPath = prefix ? `${prefix}.${key}` : key
    const childValue = (value as Record<string, unknown>)[key]
    const childResults = flattenToPaths(childValue, childPath, depth + 1, maxDepth)
    results.push(...childResults)
  }
  
  return results
}

/**
 * Gets the parent path from a dot-notation path
 */
function getParentPath(path: string): string {
  const lastDot = path.lastIndexOf('.')
  return lastDot > 0 ? path.substring(0, lastDot) : ''
}

/**
 * Compares two values at a given path and returns the cell status
 */
function compareListItem(
  actual: unknown,
  expected: unknown,
  basePath: string,
  stringCfg?: StringCompareConfig,
  fieldRules?: FieldRule[]
): CellStatus {
  // Use the existing compareCell function which handles all value types
  return compareCell(actual, expected, basePath, undefined, stringCfg, fieldRules)
}

/**
 * Compares two multilevel lists using dot notation
 * 
 * @param actual - The actual list value
 * @param expected - The expected list value  
 * @param fieldName - Base field name for this comparison
 * @param stringCfg - String comparison configuration
 * @param fieldRules - Field-level rules for comparison
 * @returns Detailed comparison result with path-level metrics
 */
export function compareMultilevelLists(
  actual: unknown,
  expected: unknown,
  fieldName: string,
  stringCfg?: StringCompareConfig,
  fieldRules?: FieldRule[]
): ListComparisonResult {
  // Flatten both values to dot-notation paths
  const actualFlattened = flattenToPaths(actual)
  const expectedFlattened = flattenToPaths(expected)
  
  // Create maps for quick lookup
  const actualMap = new Map<string, FlattenedListItem>()
  const expectedMap = new Map<string, FlattenedListItem>()
  
  for (const item of actualFlattened) {
    actualMap.set(item.path, item)
  }
  for (const item of expectedFlattened) {
    expectedMap.set(item.path, item)
  }
  
  // Get all unique paths
  const allPaths = new Set([...actualMap.keys(), ...expectedMap.keys()])
  
  const itemPairs: ListItemPair[] = []
  const missingPaths: string[] = []
  const extraPaths: string[] = []
  const pathMetrics: Record<string, PathMetric> = {}
  
  let totalItems = 0
  let matchingItems = 0
  
  // Initialize path metrics
  const updatePathMetric = (path: string, status: CellStatus) => {
    // Get the parent path (or root)
    const parentPath = getParentPath(path) || '(root)'
    
    if (!pathMetrics[parentPath]) {
      pathMetrics[parentPath] = { total: 0, correct: 0, fp: 0, fn: 0 }
    }
    
    pathMetrics[parentPath].total++
    
    if (status === 'match') {
      pathMetrics[parentPath].correct++
    } else if (status === 'missing') {
      pathMetrics[parentPath].fn++
    } else if (status === 'extra') {
      pathMetrics[parentPath].fp++
    } else {
      pathMetrics[parentPath].fp++ // mismatch counts as FP
    }
  }
  
  // Compare each path
  for (const path of allPaths) {
    const actualItem = actualMap.get(path)
    const expectedItem = expectedMap.get(path)
    
    const actualValue = actualItem?.value
    const expectedValue = expectedItem?.value
    
    // Build the full path name for field rules
    const fullPath = fieldName ? `${fieldName}.${path}` : path
    
    let status: CellStatus
    
    if (actualItem && expectedItem) {
      // Both exist - compare values
      status = compareListItem(actualValue, expectedValue, fullPath, stringCfg, fieldRules)
    } else if (!actualItem && expectedItem) {
      // Missing in actual
      status = 'missing'
      missingPaths.push(path)
    } else {
      // Extra in actual
      status = 'extra'
      extraPaths.push(path)
    }
    
    itemPairs.push({
      path,
      actual: actualValue,
      expected: expectedValue,
      status
    })
    
    totalItems++
    if (status === 'match') {
      matchingItems++
    }
    
    updatePathMetric(path, status)
  }
  
  // Sort item pairs by path for consistent ordering
  itemPairs.sort((a, b) => {
    // Parse paths to sort numerically where possible
    const partsA = a.path.split('.')
    const partsB = b.path.split('.')
    
    for (let i = 0; i < Math.min(partsA.length, partsB.length); i++) {
      const numA = parseInt(partsA[i])
      const numB = parseInt(partsB[i])
      
      if (!isNaN(numA) && !isNaN(numB)) {
        if (numA !== numB) return numA - numB
      } else {
        const cmp = partsA[i].localeCompare(partsB[i])
        if (cmp !== 0) return cmp
      }
    }
    
    return partsA.length - partsB.length
  })
  
  return {
    totalItems,
    matchingItems,
    accuracy: totalItems > 0 ? matchingItems / totalItems : 1,
    itemPairs,
    missingPaths,
    extraPaths,
    pathMetrics
  }
}

/**
 * Detects if a value is a list (array) that should use multilevel comparison
 * Returns true for arrays that are not tables (arrays of plain objects)
 */
export function isMultilevelList(value: unknown): boolean {
  if (!Array.isArray(value)) return false
  if (value.length === 0) return true // Empty array is valid list
  
  // Check if it looks like a table (array of flat objects with same keys)
  // Tables have array of objects where each object has primitive values
  const firstItem = value[0]
  
  if (firstItem === null || typeof firstItem !== 'object' || Array.isArray(firstItem)) {
    // First item is primitive or array - it's a multilevel list
    return true
  }
  
  // Check if all items are flat objects (no nested arrays/objects)
  const hasNestedStructure = value.some(item => {
    if (typeof item !== 'object' || item === null) return true // Not an object
    
    // Check for nested arrays or objects in the item
    for (const val of Object.values(item)) {
      if (Array.isArray(val) || (val !== null && typeof val === 'object')) {
        return true // Has nested structure
      }
    }
    return false
  })
  
  return hasNestedStructure
}

/**
 * Gets all unique path prefixes from a list comparison result
 * Useful for displaying hierarchical metrics
 */
export function getPathHierarchy(result: ListComparisonResult): string[] {
  const prefixes = new Set<string>()
  
  for (const pair of result.itemPairs) {
    const parts = pair.path.split('.')
    let current = ''
    
    for (let i = 0; i < parts.length - 1; i++) {
      current = current ? `${current}.${parts[i]}` : parts[i]
      prefixes.add(current)
    }
  }
  
  return Array.from(prefixes).sort((a, b) => {
    const partsA = a.split('.')
    const partsB = b.split('.')
    
    for (let i = 0; i < Math.min(partsA.length, partsB.length); i++) {
      const numA = parseInt(partsA[i])
      const numB = parseInt(partsB[i])
      
      if (!isNaN(numA) && !isNaN(numB)) {
        if (numA !== numB) return numA - numB
      } else {
        const cmp = partsA[i].localeCompare(partsB[i])
        if (cmp !== 0) return cmp
      }
    }
    
    return partsA.length - partsB.length
  })
}

