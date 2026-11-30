export function makePreviewHeadingId(text: string, index: number): string {
  let normalized = String(text || '')
  try { normalized = decodeURIComponent(normalized) } catch {}
  const base = normalized
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\u4e00-\u9fa5\s-]/gi, '')
    .replace(/\s+/g, '-')
    .slice(0, 64)
  return base || `toc-${index}`
}

export function ensurePreviewHeadingIds(root: ParentNode): void {
  try {
    const used = new Set<string>()
    const heads = Array.from(root.querySelectorAll('h1,h2,h3,h4,h5,h6')) as HTMLElement[]
    heads.forEach((heading, index) => {
      let id = String(heading.getAttribute('id') || '').trim()
      if (!id) id = makePreviewHeadingId(heading.textContent || '', index)
      const base = id
      let suffix = 1
      while (used.has(id)) id = `${base}-${suffix++}`
      used.add(id)
      if (heading.getAttribute('id') !== id) heading.setAttribute('id', id)
    })
  } catch {}
}

export function findPreviewHeadingById(root: ParentNode, id: string): HTMLElement | null {
  if (!id) return null
  try {
    const heads = root.querySelectorAll('h1,h2,h3,h4,h5,h6')
    for (const heading of Array.from(heads) as HTMLElement[]) {
      if (heading.getAttribute('id') === id) return heading
    }
  } catch {}
  return null
}
