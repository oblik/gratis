import {
  getRouteApi,
  Link,
  Outlet,
  type ErrorComponentProps,
} from '@tanstack/react-router'
import { useState } from 'react'

import { renderAll } from '../../core/save.ts'
import { LocaleProvider, LocaleSwitcher } from '../locale.tsx'
import { isLocal, logOut } from '../session.ts'
import { Button } from '../ui/Button.tsx'
import { ExternalIcon } from '../ui/icons.tsx'
import { Status, type StatusMessage } from '../ui/Status.tsx'
import { Account } from './Account.tsx'

const route = getRouteApi('/_app')

function logOutAndReload() {
  logOut()
  location.replace(location.pathname)
}

export function Layout() {
  const { site, finished } = route.useRouteContext()
  const [message, setMessage] = useState<StatusMessage | null>(
    finished.length
      ? { text: `Finished an interrupted save (${finished.length} page(s)).` }
      : null,
  )
  const [busy, setBusy] = useState(false)
  const [account, setAccount] = useState(false)

  async function rerender() {
    setBusy(true)
    try {
      const pages = await renderAll(site, (path) =>
        setMessage({ text: `Rendered ${path}` }),
      )
      setMessage({ text: `Re-rendered ${pages.length} page(s).` })
    } catch (error) {
      setMessage({
        text: `Re-render failed: ${(error as Error).message}`,
        error: true,
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <LocaleProvider i18n={site.schema.i18n}>
      <header className="flex flex-wrap items-center gap-3 border-b border-gray-200 pb-3 dark:border-gray-700">
        <Link to="/" className="mr-auto text-xl font-semibold">
          Gratis
        </Link>
        <a
          href="/"
          target="_blank"
          className="inline-flex items-center gap-1 hover:underline"
        >
          View site <ExternalIcon />
        </a>
        <LocaleSwitcher />
        {!isLocal() && (
          <Button onClick={rerender} disabled={busy}>
            Re-render everything
          </Button>
        )}
        {isLocal() ? (
          <span
            className="rounded-md bg-amber-100 px-2 py-1 text-sm text-amber-900 dark:bg-amber-900 dark:text-amber-100"
            title="Saves write the content files in this project"
          >
            Local
          </span>
        ) : (
          <>
            <Button onClick={() => setAccount(true)}>Account</Button>
            <Button onClick={logOutAndReload}>Log out</Button>
          </>
        )}
      </header>
      {!isLocal() && (
        <Account open={account} onClose={() => setAccount(false)} />
      )}
      <Status message={message} />
      <Outlet />
    </LocaleProvider>
  )
}

export function SiteError({ error }: ErrorComponentProps) {
  return (
    <div className="grid justify-items-start gap-3">
      <Status
        message={{
          text: `Couldn't load the site: ${(error as Error).message}`,
          error: true,
        }}
      />
      <Button onClick={logOutAndReload}>Log out</Button>
    </div>
  )
}
