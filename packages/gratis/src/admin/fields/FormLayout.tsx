import { useState, type ReactNode } from 'react'

import type { Collection, LayoutNode } from '../../core/schema.ts'

/**
 * The collection's fields in its layout: rows side by side, sections under a
 * heading, and tabs, whose hidden panels stay mounted so their drafts and
 * editors survive switching. A tab with an error is marked.
 */
export function FormLayout({
  collection,
  field,
  errors,
}: {
  collection: Collection
  field(name: string): ReactNode
  errors: Record<string, string>
}) {
  const nodes = collection.layout ?? Object.keys(collection.fields)
  return (
    <>
      {nodes.map((node, i) => (
        <Node key={i} node={node} field={field} errors={errors} />
      ))}
    </>
  )
}

const names = (node: LayoutNode): string[] =>
  typeof node === 'string'
    ? [node]
    : node.type === 'tabs'
      ? node.tabs.flatMap((tab) => tab.children.flatMap(names))
      : node.children.flatMap(names)

function Node({
  node,
  field,
  errors,
}: {
  node: LayoutNode
  field(name: string): ReactNode
  errors: Record<string, string>
}) {
  const children = (nodes: LayoutNode[]) =>
    nodes.map((child, i) => (
      <Node key={i} node={child} field={field} errors={errors} />
    ))
  if (typeof node === 'string') return field(node)
  if (node.type === 'row')
    return (
      <div className="grid gap-4 sm:auto-cols-fr sm:grid-flow-col sm:items-start">
        {children(node.children)}
      </div>
    )
  if (node.type === 'section')
    return (
      <fieldset className="grid gap-4 rounded-lg border border-gray-200 p-4 dark:border-gray-700">
        <legend className="px-1 font-semibold">{node.label}</legend>
        {children(node.children)}
      </fieldset>
    )
  return <Tabs node={node} render={children} errors={errors} />
}

function Tabs({
  node,
  render,
  errors,
}: {
  node: Extract<LayoutNode, { type: 'tabs' }>
  render(nodes: LayoutNode[]): ReactNode
  errors: Record<string, string>
}) {
  const [open, setOpen] = useState(0)
  return (
    <div className="grid gap-4">
      <div
        role="tablist"
        className="flex gap-1 border-b border-gray-200 dark:border-gray-700"
      >
        {node.tabs.map((tab, i) => (
          <button
            key={tab.label}
            type="button"
            role="tab"
            aria-selected={i === open}
            onClick={() => setOpen(i)}
            className="-mb-px inline-flex items-center gap-1.5 border-b-2 border-transparent px-3 py-1.5 font-medium text-gray-600 aria-selected:border-blue-600 aria-selected:text-inherit dark:text-gray-300"
          >
            {tab.label}
            {tab.children.flatMap(names).some((name) => errors[name]) && (
              <span
                className="size-1.5 rounded-full bg-red-600"
                title="Has errors"
              />
            )}
          </button>
        ))}
      </div>
      {node.tabs.map((tab, i) => (
        <div
          key={tab.label}
          role="tabpanel"
          hidden={i !== open}
          className="grid gap-4"
        >
          {render(tab.children)}
        </div>
      ))}
    </div>
  )
}
