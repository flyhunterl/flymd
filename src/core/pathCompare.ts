export function normalizePathForCompare(path: string): string {
  let normalized = String(path || '').trim().replace(/[\\/]+/g, '/')
  if (normalized.length > 1) normalized = normalized.replace(/\/+$/, '')
  return normalized.toLowerCase()
}

export function samePathLoose(left: string, right: string): boolean {
  return normalizePathForCompare(left) === normalizePathForCompare(right)
}

export function isPathInside(root: string, path: string): boolean {
  const normalizedRoot = normalizePathForCompare(root)
  const normalizedPath = normalizePathForCompare(path)
  if (!normalizedRoot || !normalizedPath || normalizedRoot === normalizedPath) return false
  const prefix = normalizedRoot === '/' ? '/' : `${normalizedRoot}/`
  return normalizedPath.startsWith(prefix)
}
