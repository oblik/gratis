import { Marked } from 'marked'

// One instance of its own, so a site's use of marked's global options can't
// change what Gratis renders.
const marked = new Marked({ gfm: true, async: false })

/**
 * The HTML of a Markdown field. The build and the editor's browser both render
 * with this, so a save gives the same HTML as a build.
 */
export const markdownToHtml = (markdown: unknown) =>
  typeof markdown === 'string' && markdown
    ? (marked.parse(markdown) as string)
    : ''
