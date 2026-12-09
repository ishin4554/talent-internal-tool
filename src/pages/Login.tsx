import { type FormEvent, useState } from 'react'
import { api } from '../api.ts'

export function LoginPage({ onLogin }: { onLogin: () => Promise<void> }) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [info, setInfo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function guard(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(err instanceof Error ? err.message : '登入失敗')
    } finally {
      setBusy(false)
    }
  }

  const requestCode = (e: FormEvent) => {
    e.preventDefault()
    void guard(async () => {
      const { message } = await api.requestCode(email)
      setInfo(message)
      setStep('code')
    })
  }

  const verify = (e: FormEvent) => {
    e.preventDefault()
    void guard(async () => {
      await api.verify(email, code)
      await onLogin()
    })
  }

  return (
    <div className="login">
      {step === 'email' ? (
        <form onSubmit={requestCode} className="login-card">
          <h1>曼陀號招募台</h1>
          <p className="muted">輸入管理員開通的 Email，我們會寄一組登入碼給你。</p>
          <label className="field">
            <span>Email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn primary" type="submit" disabled={busy}>寄送登入碼</button>
        </form>
      ) : (
        <form onSubmit={verify} className="login-card">
          <h1>輸入登入碼</h1>
          <p className="muted">{info}</p>
          <label className="field">
            <span>6 位數登入碼</span>
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              required
              autoFocus
            />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn primary" type="submit" disabled={busy || code.length !== 6}>登入</button>
          <button type="button" className="link-btn" onClick={() => { setStep('email'); setCode(''); setError(null) }}>
            換一個 Email 或重寄
          </button>
        </form>
      )}
    </div>
  )
}
