type Props = { src?: string }

export function DocumentPane({ src }: Props) {
  const isPdf = src?.startsWith('data:application/pdf') || src?.toLowerCase()?.endsWith('.pdf')
  return (
    <div className="flex h-full items-center justify-center bg-neutral-900">
      {src ? (
        isPdf ? <iframe src={src} className="h-full w-full" /> : <img src={src} alt="document" className="max-h-full max-w-full object-contain" />
      ) : (
        <div className="text-neutral-400">No document selected</div>
      )}
    </div>
  )
}


