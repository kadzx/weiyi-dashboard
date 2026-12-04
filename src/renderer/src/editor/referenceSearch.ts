import type { DocumentInfo } from '../../../shared/ipc-channels'
import { wikiReference } from '../../../shared/utils/wiki-links'
import type { SuggestionOption } from './extensions/SuggestionBridge'

const normalize = (value: string) => value.normalize('NFKC').replaceAll('\\', '/').toLowerCase()

export function findReferenceDocuments(
  documents: readonly DocumentInfo[], query: string, sourceId?: string
): SuggestionOption[] {
  const term = normalize(query.trim())
  const words = term.split(/[\s/]+/).filter(Boolean)

  return documents
    .filter(doc => doc.id !== sourceId)
    .flatMap(doc => {
      const title = normalize(doc.title)
      const path = normalize(doc.relPath)
      const matches = words.every(word => title.includes(word) || path.includes(word) || doc.id.includes(word))
      if (!matches) return []
      const score = term && title === term ? 0 :
        term && title.startsWith(term) ? 1 : term && title.includes(term) ? 2 : 3
      return [{ doc, score }]
    })
    .sort((a, b) => a.score - b.score || a.doc.relPath.localeCompare(b.doc.relPath, 'zh-CN'))
    .slice(0, 30)
    .map(({ doc }) => ({
      id: doc.id,
      label: doc.title,
      subtitle: doc.relPath,
      payload: wikiReference(doc.id, doc.title)
    }))
}
