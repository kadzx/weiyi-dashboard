import path from 'node:path'

export function editAssetReferences(content: string, transform: (asset: string) => string) {
  let fence: string | undefined
  return content.split(/(\r?\n)/).map(line => {
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined
      return line
    }
    if (marker) { fence = marker[1]; return line }
    return line.replace(/(\x60+).*?\1|(?<![\w:/])(?:\.\.?\/)*assets\/[^\s"'<>()[\]]+/g,
      (value, code: string | undefined) => code ? value : transform(value))
  }).join('')
}

export function assetReferences(content: string) {
  const refs = new Set<string>()
  editAssetReferences(content, value => {
    refs.add(value)
    return value
  })
  return [...refs]
}

export function assetSource(rootRelativeNote: string, reference: string) {
  const clean = decodeURIComponent(reference)
  return path.posix.normalize(path.posix.join(path.posix.dirname(rootRelativeNote), clean))
}
