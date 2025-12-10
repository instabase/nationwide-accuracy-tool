import type { FieldComparison, Confusion } from '@/lib/types'

type Props = {
  rows: FieldComparison[]
  classify: (r: FieldComparison) => Confusion
}

export function ResultsTable({ rows, classify }: Props) {
  return (
    <div className="h-full overflow-auto rounded-md border border-white/10">
      <table className="w-full text-left text-sm text-neutral-200 table-fixed">
        <thead className="sticky top-0 bg-neutral-900/60 text-xs uppercase text-neutral-400">
          <tr>
            <th className="px-3 py-2 w-48 resize-x overflow-hidden">Field</th>
            <th className="px-3 py-2 w-96 resize-x overflow-hidden">Actual Data</th>
            <th className="px-3 py-2 w-96 resize-x overflow-hidden">Ground Truth</th>
            <th className="px-3 py-2 w-24 resize-x overflow-hidden">Status</th>
          </tr>
        </thead>
        <tbody className="align-top">
          {rows.map((r, idx) => (
            <tr key={idx} className="border-t border-white/10">
              <td className="px-3 py-2 font-medium text-neutral-300 break-words">{r.fieldName}</td>
              <td className="px-3 py-2 border-r border-white/10 break-words">
                {renderValue(r.actual)}
              </td>
              <td className="px-3 py-2 break-words">
                {r.expected !== undefined ? (
                  renderValue(r.expected)
                ) : (
                  <span className="text-neutral-500 italic">No golden</span>
                )}
              </td>
              <td className="px-3 py-2">
                <span className={confusionClass(classify(r))}>{classify(r)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function renderValue(v: unknown) {
  if (v === undefined || v === null) return <span className="text-neutral-500">null</span>
  
  // Try to parse JSON strings first
  let parsed = v
  if (typeof v === 'string') {
    try {
      parsed = JSON.parse(v)
    } catch {
      // Not JSON, keep as string
      parsed = v
    }
  }
  
  // Check if it's an array of objects (table-like data)
  if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === 'object' && parsed[0] !== null) {
    const headers = Object.keys(parsed[0])
    return (
      <div className="w-full overflow-auto">
        <table className="w-full text-xs border border-neutral-600 rounded">
          <thead className="bg-neutral-700">
            <tr>
              {headers.map((h, i) => (
                <th key={i} className="px-2 py-1 text-left border-r border-neutral-600 last:border-r-0 whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {parsed.map((row: any, i: number) => (
              <tr key={i} className="border-t border-neutral-600">
                {headers.map((h, j) => (
                  <td key={j} className="px-2 py-1 border-r border-neutral-600 last:border-r-0 break-words">{String(row[h] || '')}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }
  
  // Check if it's a single object (show as key-value table)
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const entries = Object.entries(parsed)
    return (
      <div className="w-full overflow-auto">
        <table className="w-full text-xs border border-neutral-600 rounded">
          <thead className="bg-neutral-700">
            <tr>
              <th className="px-2 py-1 text-left border-r border-neutral-600 w-1/3">Key</th>
              <th className="px-2 py-1 text-left w-2/3">Value</th>
            </tr>
          </thead>
          <tbody>
            {entries.map(([key, value], i) => (
              <tr key={i} className="border-t border-neutral-600">
                <td className="px-2 py-1 border-r border-neutral-600 font-medium break-words">{key}</td>
                <td className="px-2 py-1 break-words">{String(value || '')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }
  
  // For simple values
  if (typeof parsed === 'string' || typeof parsed === 'number' || typeof parsed === 'boolean') {
    return <code className="rounded bg-neutral-800 px-1 py-0.5 text-neutral-100">{String(parsed)}</code>
  }
  
  // For complex objects/arrays (fallback)
  try {
    return <code className="rounded bg-neutral-800 px-1 py-0.5 text-neutral-100 text-xs">{JSON.stringify(parsed, null, 1)}</code>
  } catch {
    return <code className="rounded bg-neutral-800 px-1 py-0.5 text-neutral-100">{String(v)}</code>
  }
}

function confusionClass(confusion: Confusion) {
  const base = 'inline-flex items-center rounded px-2 py-0.5 text-xs font-medium'
  switch (confusion) {
    case 'TP':
      return base + ' bg-emerald-900/60 text-emerald-200'
    case 'FP':
      return base + ' bg-rose-900/60 text-rose-200'
    case 'FN':
      return base + ' bg-amber-900/60 text-amber-200'
    case 'TN':
      return base + ' bg-neutral-700/60 text-neutral-300'
  }
}



