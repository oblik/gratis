import { useState } from 'react'

import { MIN_PASSWORD_LENGTH } from '../../core/auth.ts'
import { changePassword, currentUsername, loginLink } from '../session.ts'
import { Button } from '../ui/Button.tsx'
import { Dialog } from '../ui/Dialog.tsx'
import { Status, type StatusMessage } from '../ui/Status.tsx'
import { TextField } from '../ui/TextField.tsx'

/**
 * Changing the password, which a developer's first one should be, and a login
 * link to keep in a password manager instead of typing it.
 */
export function Account({ open, onClose }: { open: boolean; onClose(): void }) {
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<StatusMessage | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const username = currentUsername()
  const error =
    password && password.length < MIN_PASSWORD_LENGTH
      ? `Use at least ${MIN_PASSWORD_LENGTH} characters.`
      : repeat && repeat !== password
        ? 'The passwords differ.'
        : undefined

  async function submit() {
    setBusy(true)
    try {
      await changePassword(password)
      setLink(loginLink(username!, password))
      setMessage({ text: 'Password changed.' })
      setPassword('')
      setRepeat('')
    } catch (error) {
      setMessage({ text: (error as Error).message, error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onCancel={onClose}>
      <div className="grid gap-4">
        <h2 className="font-semibold">Account: {username}</h2>
        <TextField
          label="New password"
          type="password"
          value={password}
          onChange={setPassword}
        />
        <TextField
          label="New password again"
          type="password"
          value={repeat}
          onChange={setRepeat}
          error={error}
        />
        <Status message={message} />
        {link && (
          <p className="text-sm">
            To log in without typing,{' '}
            <a href={link} className="text-blue-600 underline">
              this link
            </a>{' '}
            holds your password: save it in your password manager, and share it
            with no one.
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Close</Button>
          <Button
            variant="primary"
            onClick={submit}
            disabled={
              busy || !password || password !== repeat || Boolean(error)
            }
          >
            Change password
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
