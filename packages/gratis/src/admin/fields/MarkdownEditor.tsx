// Rich text for a Markdown field: Lexical edits a document, and the field
// stores it as Markdown, which the renderer turns into the same HTML in the
// build and in the editor's browser.

import { CodeNode } from '@lexical/code'
import { $isLinkNode, LinkNode, TOGGLE_LINK_COMMAND } from '@lexical/link'
import {
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  ListItemNode,
  ListNode,
} from '@lexical/list'
import {
  $convertFromMarkdownString,
  $convertToMarkdownString,
  BOLD_ITALIC_STAR,
  BOLD_STAR,
  CODE,
  HEADING,
  INLINE_CODE,
  ITALIC_STAR,
  LINK,
  ORDERED_LIST,
  QUOTE,
  STRIKETHROUGH,
  UNORDERED_LIST,
} from '@lexical/markdown'
import { LexicalComposer } from '@lexical/react/LexicalComposer'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { ContentEditable } from '@lexical/react/LexicalContentEditable'
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary'
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin'
import { LinkPlugin } from '@lexical/react/LexicalLinkPlugin'
import { ListPlugin } from '@lexical/react/LexicalListPlugin'
import { MarkdownShortcutPlugin } from '@lexical/react/LexicalMarkdownShortcutPlugin'
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin'
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin'
import {
  $createHeadingNode,
  $createQuoteNode,
  HeadingNode,
  QuoteNode,
} from '@lexical/rich-text'
import { $setBlocksType } from '@lexical/selection'
import {
  $createParagraphNode,
  $getSelection,
  $isRangeSelection,
  FORMAT_TEXT_COMMAND,
  type ElementNode,
  type LexicalEditor,
} from 'lexical'
import { useRef, type ReactNode } from 'react'

const TRANSFORMERS = [
  HEADING,
  QUOTE,
  UNORDERED_LIST,
  ORDERED_LIST,
  CODE,
  BOLD_ITALIC_STAR,
  BOLD_STAR,
  ITALIC_STAR,
  STRIKETHROUGH,
  INLINE_CODE,
  LINK,
]

const theme = {
  heading: {
    h1: 'text-2xl font-bold',
    h2: 'text-xl font-bold',
    h3: 'text-lg font-semibold',
  },
  quote: 'border-l-4 border-gray-300 pl-3 text-gray-600 dark:text-gray-300',
  list: {
    ul: 'list-disc pl-6',
    ol: 'list-decimal pl-6',
  },
  link: 'text-blue-600 underline',
  code: 'block rounded bg-gray-100 p-2 font-mono text-sm dark:bg-gray-800',
  text: {
    bold: 'font-bold',
    italic: 'italic',
    strikethrough: 'line-through',
    code: 'rounded bg-gray-100 px-1 font-mono text-sm dark:bg-gray-800',
  },
}

export function MarkdownEditor({
  id,
  value,
  onChange,
  ...aria
}: {
  id: string
  value: string
  onChange(markdown: string): void
  'aria-invalid'?: boolean
  'aria-describedby'?: string
}) {
  // What the editor last reported: the document's own Markdown, which may be
  // written differently from the stored text, like `-` for `*`, without being
  // an edit.
  const last = useRef<string | null>(null)
  return (
    <LexicalComposer
      initialConfig={{
        namespace: 'gratis',
        theme,
        nodes: [
          HeadingNode,
          QuoteNode,
          ListNode,
          ListItemNode,
          CodeNode,
          LinkNode,
        ],
        onError: (error) => {
          throw error
        },
        editorState: () => {
          $convertFromMarkdownString(value, TRANSFORMERS)
          last.current = $convertToMarkdownString(TRANSFORMERS)
        },
      }}
    >
      <div className="rounded-md border border-gray-300 bg-white focus-within:border-blue-600 dark:border-gray-600 dark:bg-gray-900">
        <Toolbar />
        <div className="relative">
          <RichTextPlugin
            contentEditable={
              <ContentEditable
                id={id}
                // A label's `for` names only form controls, not this div.
                aria-labelledby={`${id}-label`}
                className="grid min-h-32 gap-2 px-2.5 py-2 outline-none"
                {...aria}
              />
            }
            ErrorBoundary={LexicalErrorBoundary}
          />
        </div>
      </div>
      <HistoryPlugin />
      <ListPlugin />
      <LinkPlugin />
      <MarkdownShortcutPlugin transformers={TRANSFORMERS} />
      <OnChangePlugin
        ignoreSelectionChange
        onChange={(state) => {
          const markdown = state.read(() =>
            $convertToMarkdownString(TRANSFORMERS),
          )
          if (markdown !== last.current) {
            last.current = markdown
            onChange(markdown)
          }
        }}
      />
    </LexicalComposer>
  )
}

function blockType(editor: LexicalEditor, create: () => ElementNode) {
  editor.update(() => {
    const selection = $getSelection()
    if ($isRangeSelection(selection)) $setBlocksType(selection, create)
  })
}

function Toolbar() {
  const [editor] = useLexicalComposerContext()
  const button = (label: string, title: string, run: () => void): ReactNode => (
    <button
      type="button"
      title={title}
      aria-label={title}
      // Keeps the selection in the editor.
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
      className="min-w-8 rounded px-1.5 py-0.5 text-sm hover:bg-gray-100 dark:hover:bg-gray-800"
    >
      {label}
    </button>
  )
  const link = () => {
    let current: string | null = null
    editor.getEditorState().read(() => {
      const selection = $getSelection()
      const node = $isRangeSelection(selection)
        ? selection.anchor.getNode().getParent()
        : null
      if ($isLinkNode(node)) current = node.getURL()
    })
    const url = prompt(
      'Link to (empty to remove the link)',
      current ?? 'https://',
    )
    if (url === null) return
    editor.dispatchCommand(TOGGLE_LINK_COMMAND, url.trim() || null)
  }
  return (
    <div
      role="toolbar"
      className="flex flex-wrap gap-0.5 border-b border-gray-200 p-1 dark:border-gray-700"
    >
      {button('B', 'Bold', () =>
        editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold'),
      )}
      {button('I', 'Italic', () =>
        editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'italic'),
      )}
      {button('🔗', 'Link', link)}
      {button('¶', 'Paragraph', () =>
        blockType(editor, () => $createParagraphNode()),
      )}
      {button('H2', 'Heading', () =>
        blockType(editor, () => $createHeadingNode('h2')),
      )}
      {button('H3', 'Subheading', () =>
        blockType(editor, () => $createHeadingNode('h3')),
      )}
      {button('•', 'Bulleted list', () =>
        editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined),
      )}
      {button('1.', 'Numbered list', () =>
        editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined),
      )}
      {button('❝', 'Quote', () => blockType(editor, () => $createQuoteNode()))}
    </div>
  )
}
