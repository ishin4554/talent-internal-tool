import { type FormEvent, useState } from 'react'
import { api } from '../api.ts'

export function LoginPage({ onLogin }: { onLogin: () => Promise<void> }) {
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    try {
      await api.login(email)
      await onLogin()
    } catch (err) {
      setError(err instanceof Error ? err.message : '登入失敗')
    }
  }

  return (
    <div className="login">
      <form onSubmit={submit} className="login-card">
        <h1>曼陀號招募台</h1>
        <p className="muted">用管理員開通的 Email 登入</p>
        <label className="field">
          <span>Email</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary" type="submit">登入</button>
      </form>
    </div>
  )
}
