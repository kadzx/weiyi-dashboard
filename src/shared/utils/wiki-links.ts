const documentId = /^\d{14}-[a-z0-9]{7}$/

export function wikiTarget(value: string) {
  const separator = value.indexOf('|')
  const id = value.slice(0, separator).trim()
  if (separator !== -1 && documentId.test(id)) {
    return { target: id, label: value.slice(separator + 1).trim() }
  }
  return { target: value.trim(), label: '' }
}

export function wikiReference(id: string, title: string) {
  const label = title.replace(/[\]\r\n]/g, ' ').trim()
  return label ? id + '|' + label : id
}
