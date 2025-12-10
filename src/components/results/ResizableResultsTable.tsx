import type { FieldComparison, Confusion } from '@/lib/types'
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from '@/components/ui/resizable'

interface Props {
  rows: FieldComparison[]
  classify: (r: FieldComparison) => Confusion
}

export function ResizableResultsTable({ rows, classify }: Props) {
  return (
    <div className="h-full overflow-hidden rounded-md border border-white/10">
      <div className="h-full flex flex-col">
        {/* Header */}
        <div className="sticky top-0 bg-neutral-900/60 text-xs uppercase text-neutral-400 border-b border-white/10">
          <ResizablePanelGroup direction="horizontal" className="h-10">
            <ResizablePanel defaultSize={20} minSize={10}>
              <div className="px-3 py-2 h-full flex items-center">Field</div>
            </ResizablePanel>
            <ResizableHandle />
            <ResizablePanel defaultSize={35} minSize={15}>
              <div className="px-3 py-2 h-full flex items-center">Actual Data</div>
            </ResizablePanel>
            <ResizableHandle />
            <ResizablePanel defaultSize={35} minSize={15}>
              <div className="px-3 py-2 h-full flex items-center">Ground Truth</div>
            </ResizablePanel>
            <ResizableHandle />
            <ResizablePanel defaultSize={10} minSize={8}>
              <div className="px-3 py-2 h-full flex items-center">Status</div>
            </ResizablePanel>
          </ResizablePanelGroup>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto">
          {rows.map((r, idx) => (
            <div key={idx} className="border-t border-white/10 text-sm text-neutral-200">
              <ResizablePanelGroup direction="horizontal" className="min-h-12">
                <ResizablePanel defaultSize={20} minSize={10}>
                  <div className="px-3 py-2 font-medium text-neutral-300 break-words h-full flex items-start">
                    {r.fieldName}
                  </div>
                </ResizablePanel>
                <ResizableHandle />
                <ResizablePanel defaultSize={35} minSize={15}>
                  <div className="px-3 py-2 break-words border-r border-white/10 h-full">
                    {renderValue(r.actual)}
                  </div>
                </ResizablePanel>
                <ResizableHandle />
                <ResizablePanel defaultSize={35} minSize={15}>
                  <div className="px-3 py-2 break-words h-full">
                    {r.expected !== undefined ? (
                      renderValue(r.expected)
                    ) : (
                      <span className="text-neutral-500 italic">No golden</span>
                    )}
                  </div>
                </ResizablePanel>
                <ResizableHandle />
                <ResizablePanel defaultSize={10} minSize={8}>
                  <div className="px-3 py-2 h-full flex items-start">
                    <span className={confusionClass(classify(r))}>{classify(r)}</span>
                  </div>
                </ResizablePanel>
              </ResizablePanelGroup>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function renderValue(v: unknown) {
  if (v === undefined || v === null) return <span className="text-neutral-500">null</span>
  
  // Try to parse as JSON if it's a string
  let parsed = v
  if (typeof v === 'string') {
    try {
      parsed = JSON.parse(v)
    } catch {
      // If parsing fails, keep the original string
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
  
  // Fallback: stringify complex objects
  return <code className="rounded bg-neutral-800 px-1 py-0.5 text-neutral-100">{JSON.stringify(parsed)}</code>
}

function confusionClass(c: Confusion): string {
  switch (c) {
    case 'TP': return 'inline-flex items-center rounded bg-emerald-900/50 px-1 py-0.5 text-xs text-emerald-200'
    case 'TN': return 'inline-flex items-center rounded bg-blue-900/50 px-1 py-0.5 text-xs text-blue-200'
    case 'FP': return 'inline-flex items-center rounded bg-rose-900/50 px-1 py-0.5 text-xs text-rose-200'
    case 'FN': return 'inline-flex items-center rounded bg-amber-900/50 px-1 py-0.5 text-xs text-amber-200'
    default: return 'inline-flex items-center rounded bg-neutral-700 px-1 py-0.5 text-xs text-neutral-300'
  }
}
