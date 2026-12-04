import { Extension, type ChainedCommands, type Editor, type Range } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import Suggestion from '@tiptap/suggestion'
import { allowNoteSuggestion, createSuggestionRenderer, type SuggestionOption, type SuggestionPopupState } from './SuggestionBridge'

interface Command extends SuggestionOption {
  keywords: string
  inTable?: boolean
  run: (chain: ChainedCommands) => boolean
}

interface Hooks {
  state: SuggestionPopupState
  openMath: (inline: boolean) => void
  openTable: () => void
  openMedia: () => void
  collections: () => { id: string; name: string }[]
}

export function slashCommands(hooks: Hooks) {
  const command = (id: string, label: string, icon: string, keywords: string, run: Command['run'], inTable?: boolean): Command =>
    ({ id, label, icon, keywords, run, inTable, payload: id })

  function commands(editor: Editor) {
    const choices = [
      command('heading1', '一级标题', 'H1', 'heading h1 title biaoti', c => c.setHeading({ level: 1 }).run()),
      command('heading2', '二级标题', 'H2', 'heading h2 title biaoti', c => c.setHeading({ level: 2 }).run()),
      command('heading3', '三级标题', 'H3', 'heading h3 title biaoti', c => c.setHeading({ level: 3 }).run()),
      command('bold', '加粗', 'B', 'bold jiacu', c => c.toggleBold().run(), true),
      command('italic', '斜体', 'I', 'italic xieti', c => c.toggleItalic().run(), true),
      command('bullet', '无序列表', '•', 'bullet list liebiao', c => c.toggleBulletList().run()),
      command('ordered', '有序列表', '1.', 'ordered number list liebiao', c => c.toggleOrderedList().run()),
      command('task', '待办列表', '☑', 'todo task checklist daiban', c => c.toggleTaskList().run()),
      command('quote', '引用块', '❞', 'quote blockquote yinyong', c => c.toggleBlockquote().run()),
      command('code', '代码块', '</>', 'code pre daima', c => c.toggleCodeBlock().run()),
      command('table', '插入表格', '▦', 'table biao biaoge', c => {
        if (!c.run()) return false
        hooks.openTable()
        return true
      }),
      command('math', 'LaTeX 公式块', '∑', 'math latex equation formula gongshi', c => {
        if (!c.run()) return false
        hooks.openMath(false)
        return true
      }),
      command('math-inline', 'LaTeX 行内公式', 'ƒ', 'math latex inline formula gongshi', c => {
        if (!c.run()) return false
        hooks.openMath(true)
        return true
      }, true),
      command('link', '引用笔记', '↗', 'link note reference wiki yinyong', c => c.insertContent('[[').run(), true),
      command('block', '引用其他块', '↪', 'block reference yinyong', c => c.insertContent('((').run(), true),
      command('milestone', '插入正数日', '◷', 'milestone day jiniannri', c => c.insertContent('{{day:').run(), true),
      command('media', '插入图片或视频', '▣', 'image video media tupian', c => {
        if (!c.run()) return false
        hooks.openMedia()
        return true
      }),
      command('rule', '分隔线', '—', 'line divider separator fenge', c => c.setHorizontalRule().run()),
      ...hooks.collections().map(item => command(item.id, item.name, '≡', 'collection list qingdan',
        c => c.insertContent({ type: 'collectionBlock', attrs: { collectionId: item.id } }).run()))
    ]
    return editor.isActive('table') ? choices.filter(item => item.inTable) : choices
  }

  function run(editor: Editor, range: Range, item: Command) {
    item.run(editor.chain().focus().deleteRange(range))
  }

  return Extension.create({
    name: 'slashCommands',
    addProseMirrorPlugins() {
      return [Suggestion<Command>({
        editor: this.editor,
        pluginKey: new PluginKey('slashCommands'),
        char: '/',
        allowedPrefixes: null,
        allow: ({ editor, state, range }) => {
          if (!editor.isEditable || !allowNoteSuggestion({ state })) return false
          const start = state.doc.resolve(range.from)
          const prefix = start.parent.textBetween(0, start.parentOffset, '', '\uFFFC')
          if (/(?:\[\[[^\]\n]*|\(\([^)\n]*|\{\{[^}\n]*)$/.test(prefix)) return false
          const preceding = prefix.at(-1)
          return !preceding || /[\s\p{Script=Han}，。！？：；]/u.test(preceding)
        },
        items: ({ editor, query }) => {
          const needle = query.toLocaleLowerCase()
          const items = commands(editor)
          const exact = items.find(item => item.id === needle)
          const matches = items.filter(item => (item.label + ' ' + item.keywords).toLocaleLowerCase().includes(needle))
          return exact ? [exact, ...matches.filter(item => item.id !== exact.id)] : matches
        },
        command: ({ editor, range, props }) => run(editor, range, props),
        render: createSuggestionRenderer<Command>(hooks.state, 'slash')
      })]
    }
  })
}
