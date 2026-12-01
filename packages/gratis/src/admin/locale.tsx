// The locale the editor is editing in. Forms show localized fields in it, so
// switching keeps the draft, and one save writes every locale's edits.

import {
  createContext,
  useContext,
  useId,
  useState,
  type ReactNode,
} from 'react'

import { isMultilingual, type I18n } from '../core/locale.ts'

const STORAGE_KEY = 'gratis.locale'

interface EditingLocale {
  /** Set only when the site has several locales. */
  i18n?: I18n
  locale: string
  setLocale(locale: string): void
}

const Context = createContext<EditingLocale>({
  locale: '',
  setLocale: () => {},
})

export const useEditingLocale = () => useContext(Context)

export function LocaleProvider({
  i18n,
  children,
}: {
  i18n: I18n | undefined
  children: ReactNode
}) {
  const multilingual = isMultilingual(i18n) ? i18n : undefined
  const [locale, setLocale] = useState(() => {
    const saved = sessionStorage.getItem(STORAGE_KEY)
    return saved && multilingual?.locales.includes(saved)
      ? saved
      : (multilingual?.defaultLocale ?? '')
  })
  const set = (locale: string) => {
    sessionStorage.setItem(STORAGE_KEY, locale)
    setLocale(locale)
  }
  return (
    <Context value={{ i18n: multilingual, locale, setLocale: set }}>
      {children}
    </Context>
  )
}

export function LocaleSwitcher() {
  const { i18n, locale, setLocale } = useEditingLocale()
  const id = useId()
  if (!i18n) return null
  return (
    <span className="inline-flex items-center gap-1.5">
      <label htmlFor={id}>Locale</label>
      <select
        id={id}
        value={locale}
        onChange={(event) => setLocale(event.target.value)}
        className="rounded-md border border-gray-300 bg-white px-2 py-1.5 dark:border-gray-600 dark:bg-gray-900"
      >
        {i18n.locales.map((code) => (
          <option key={code} value={code}>
            {code}
            {code === i18n.defaultLocale ? ' (default)' : ''}
          </option>
        ))}
      </select>
    </span>
  )
}
