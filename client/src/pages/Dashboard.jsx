import { useCallback, useEffect, useState } from 'react'
import './dashboard.css'

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5050/api/v1').replace(/\/$/, '')

function formatPaise(paise) {
  const amount = Math.abs(Number(paise || 0)) / 100
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(amount)
}

function Dashboard() {
  const [token, setToken] = useState(() => localStorage.getItem('munim_token'))
  const [owner, setOwner] = useState(() => {
    const saved = localStorage.getItem('munim_owner')
    return saved ? JSON.parse(saved) : null
  })
  const [authMode, setAuthMode] = useState('login')
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState('')
  const [contacts, setContacts] = useState([])
  const [pending, setPending] = useState([])
  const [whatsappInfo, setWhatsappInfo] = useState({ status: 'DISCONNECTED', qr: null, number: null, error: null })
  const [whatsappNumbers, setWhatsappNumbers] = useState('')
  const [whatsappBusy, setWhatsappBusy] = useState(false)
  const [whatsappError, setWhatsappError] = useState('')
  const [selectedContact, setSelectedContact] = useState(null)
  const [entries, setEntries] = useState([])
  const [balancePaise, setBalancePaise] = useState(0)
  const [entryBusy, setEntryBusy] = useState(false)
  const [error, setError] = useState('')
  const [voiceNotes, setVoiceNotes] = useState([])
  const [voiceBusy, setVoiceBusy] = useState(false)

  const api = useCallback(async (path, options = {}) => {
    const response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    })
    const body = await response.json()
    if (!response.ok) throw new Error(body.error?.message || 'Request failed')
    return body.data
  }, [token])

  const loadContacts = useCallback(async () => {
    const data = await api('/contacts?limit=100')
    setContacts(data.items)
  }, [api])

  const loadPending = useCallback(async () => {
    const data = await api('/pending')
    setPending(data.items)
  }, [api])

  const loadWhatsAppStatus = useCallback(async () => {
    const status = await api('/whatsapp/status')
    setWhatsappInfo(status)
  }, [api])

  const loadWhatsAppAllowlist = useCallback(async () => {
    const allowlist = await api('/whatsapp/allowlist')
    setWhatsappNumbers(allowlist.numbers.join('\n'))
  }, [api])

  const loadEntries = useCallback(async (contactId) => {
    const data = await api(`/contacts/${contactId}/entries?limit=100`)
    setEntries(data.items)
    setBalancePaise(data.balancePaise)
  }, [api])
  const loadVoiceNotes = useCallback(async () => {
    const data = await api('/voice-notes?limit=20')
    setVoiceNotes(data.items)
  }, [api])

  useEffect(() => {
    if (!token) return
    let active = true
    const refresh = () => Promise.all([loadContacts(), loadPending(), loadVoiceNotes()])
      .catch((requestError) => {
        if (!active) return
        if (requestError.message.toLowerCase().includes('token')) {
          localStorage.removeItem('munim_token')
          localStorage.removeItem('munim_owner')
          setToken(null)
          setOwner(null)
        } else {
          setError(requestError.message)
        }
      })
    queueMicrotask(refresh)
    return () => {
      active = false
    }
  }, [token, loadContacts, loadPending, loadVoiceNotes])

  useEffect(() => {
    if (!token) return undefined
    let active = true
    const refresh = () => loadWhatsAppStatus().catch((requestError) => {
      if (active) setWhatsappError(requestError.message)
    })
    queueMicrotask(refresh)
    queueMicrotask(() => loadWhatsAppAllowlist().catch((requestError) => {
      if (active) setWhatsappError(requestError.message)
    }))
    const intervalId = window.setInterval(refresh, 2500)
    return () => {
      active = false
      window.clearInterval(intervalId)
    }
  }, [token, loadWhatsAppStatus, loadWhatsAppAllowlist])

  useEffect(() => {
    if (!selectedContact) return
    let active = true
    queueMicrotask(() => loadEntries(selectedContact._id).catch((requestError) => {
      if (active) setError(requestError.message)
    }))
    return () => {
      active = false
    }
  }, [selectedContact, loadEntries])

  async function handleAuth(event) {
    event.preventDefault()
    setAuthBusy(true)
    setAuthError('')
    const form = new FormData(event.currentTarget)
    const payload = {
      email: String(form.get('email')).trim(),
      password: String(form.get('password')),
    }
    if (authMode === 'setup') {
      payload.name = String(form.get('name')).trim()
      payload.waNumber = String(form.get('waNumber') || '').trim()
    }
    try {
      const data = await api(authMode === 'setup' ? '/auth/setup' : '/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      localStorage.setItem('munim_token', data.accessToken)
      localStorage.setItem('munim_owner', JSON.stringify(data.owner))
      setToken(data.accessToken)
      setOwner(data.owner)
    } catch (requestError) {
      setAuthError(requestError.message)
    } finally {
      setAuthBusy(false)
    }
  }

  async function createContact(event) {
    event.preventDefault()
    setEntryBusy(true)
    setError('')
    const form = new FormData(event.currentTarget)
    try {
      const contact = await api('/contacts', {
        method: 'POST',
        body: JSON.stringify({
          name: String(form.get('contactName')).trim(),
          phone: String(form.get('phone') || '').trim(),
        }),
      })
      event.currentTarget.reset()
      await loadContacts()
      setSelectedContact(contact)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setEntryBusy(false)
    }
  }

  async function handleEntry(event) {
    event.preventDefault()
    if (!selectedContact) return
    setEntryBusy(true)
    setError('')
    const form = new FormData(event.currentTarget)
    const rupees = Number(form.get('amount'))
    if (!Number.isFinite(rupees) || rupees <= 0) {
      setError('Enter a valid positive amount')
      setEntryBusy(false)
      return
    }
    try {
      await api(`/contacts/${selectedContact._id}/entries`, {
        method: 'POST',
        body: JSON.stringify({
          type: String(form.get('type')),
          amountPaise: Math.round(rupees * 100),
          note: String(form.get('note') || '').trim(),
        }),
      })
      event.currentTarget.reset()
      await Promise.all([loadEntries(selectedContact._id), loadContacts()])
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setEntryBusy(false)
    }
  }

  async function undoEntry(entryId) {
    setEntryBusy(true)
    setError('')
    try {
      await api(`/entries/${entryId}/undo`, { method: 'POST', body: '{}' })
      await loadEntries(selectedContact._id)
      await loadContacts()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setEntryBusy(false)
    }
  }

  async function saveAllowlist(event) {
    event.preventDefault()
    setWhatsappBusy(true)
    setWhatsappError('')
    try {
      const numbers = whatsappNumbers.split(/[\n,]+/).map((number) => number.trim()).filter(Boolean)
      const data = await api('/whatsapp/allowlist', {
        method: 'PUT',
        body: JSON.stringify({ numbers }),
      })
      setWhatsappNumbers(data.numbers.join('\n'))
    } catch (requestError) {
      setWhatsappError(requestError.message)
    } finally {
      setWhatsappBusy(false)
    }
  }

  async function connectWhatsApp() {
    setWhatsappBusy(true)
    setWhatsappError('')
    try {
      await api('/whatsapp/connect', { method: 'POST', body: '{}' })
      await loadWhatsAppStatus()
    } catch (requestError) {
      setWhatsappError(requestError.message)
    } finally {
      setWhatsappBusy(false)
    }
  }

  async function disconnectWhatsApp() {
    setWhatsappBusy(true)
    setWhatsappError('')
    try {
      await api('/whatsapp/disconnect', { method: 'POST', body: '{}' })
      await loadWhatsAppStatus()
    } catch (requestError) {
      setWhatsappError(requestError.message)
    } finally {
      setWhatsappBusy(false)
    }
  }

  async function confirmPendingAction(pendingId) {
    setVoiceBusy(true)
    setError('')
    try {
      await api(`/pending/${pendingId}/confirm`, { method: 'POST', body: '{}' })
      await Promise.all([loadPending(), loadContacts(), loadVoiceNotes()])
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setVoiceBusy(false)
    }
  }

  async function cancelPendingAction(pendingId) {
    setVoiceBusy(true)
    setError('')
    try {
      await api(`/pending/${pendingId}/cancel`, { method: 'POST', body: '{}' })
      await loadPending()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setVoiceBusy(false)
    }
  }

  function logout() {
    localStorage.removeItem('munim_token')
    localStorage.removeItem('munim_owner')
    setToken(null)
    setOwner(null)
    setSelectedContact(null)
  }

  if (!token) {
    return (
      <main className="auth-page">
        <section className="auth-card">
          <a className="dashboard-brand" href="/welcome">
            <span>म</span>
            <b>Munim AI</b>
          </a>
          <div className="auth-heading">
            <p>{authMode === 'setup' ? 'Dukaan setup' : 'Welcome back'}</p>
            <h1>{authMode === 'setup' ? 'Create your account' : 'Open your khata'}</h1>
          </div>
          <div className="auth-tabs" role="tablist">
            <button type="button" className={authMode === 'login' ? 'active' : ''} onClick={() => setAuthMode('login')}>Login</button>
            <button type="button" className={authMode === 'setup' ? 'active' : ''} onClick={() => setAuthMode('setup')}>Setup</button>
          </div>
          <form className="auth-form" onSubmit={handleAuth}>
            {authMode === 'setup' && (
              <>
                <label>Name<input name="name" required minLength={2} maxLength={80} placeholder="Shop owner name" /></label>
                <label>WhatsApp number<input name="waNumber" placeholder="+91..." /></label>
              </>
            )}
            <label>Email<input name="email" type="email" required placeholder="owner@example.com" /></label>
            <label>Password<input name="password" type="password" required minLength={authMode === 'setup' ? 8 : 1} placeholder="Minimum 8 characters" /></label>
            {authError && <p className="dashboard-error">{authError}</p>}
            <button className="primary-button" type="submit" disabled={authBusy}>
              {authBusy ? 'Please wait...' : authMode === 'setup' ? 'Create account' : 'Login'}
            </button>
          </form>
        </section>
      </main>
    )
  }

  return (
    <main className="dashboard-page">
      <aside className="dashboard-sidebar">
        <a className="dashboard-brand" href="/welcome">
          <span>म</span>
          <b>Munim AI</b>
        </a>
        <nav className="dashboard-nav" aria-label="Dashboard">
          <button type="button" className="active">Khata</button>
          <a href="/welcome">Landing page</a>
        </nav>
        <div className="owner-card">
          <div>{owner?.name?.charAt(0) || 'O'}</div>
          <span>
            <b>{owner?.name || 'Owner'}</b>
            <small>{owner?.email}</small>
          </span>
          <button type="button" onClick={logout} title="Logout">Out</button>
        </div>
      </aside>

      <section className="dashboard-main">
        <header className="dashboard-header">
          <div>
            <p>Khata dashboard</p>
            <h1>Contacts & entries</h1>
          </div>
          {pending.length > 0 && <span className="pending-count">{pending.length} pending</span>}
        </header>

        {error && <p className="dashboard-error">{error}</p>}

        <section className="panel whatsapp-panel">
          <div className="panel-heading whatsapp-heading">
            <div>
              <p>WhatsApp Web</p>
              <h2>Connect your shop</h2>
            </div>
            <span className={`whatsapp-status ${whatsappInfo.status.toLowerCase()}`}>
              {whatsappInfo.status === 'READY' ? `Connected${whatsappInfo.number ? ` · ${whatsappInfo.number}` : ''}` : whatsappInfo.status.replaceAll('_', ' ')}
            </span>
          </div>
          <div className="whatsapp-content">
            <div className="whatsapp-setup">
              <p>Only approved numbers can send messages that update this khata. Include the country code (for example, 919876543210).</p>
              <form onSubmit={saveAllowlist}>
                <label htmlFor="whatsapp-allowlist">Allowed sender numbers</label>
                <textarea
                  id="whatsapp-allowlist"
                  value={whatsappNumbers}
                  onChange={(event) => setWhatsappNumbers(event.target.value)}
                  placeholder={'919876543210\n14155552671'}
                  rows={3}
                />
                <div className="whatsapp-actions">
                  <button type="submit" disabled={whatsappBusy}>Save numbers</button>
                  {whatsappInfo.status === 'READY' || whatsappInfo.status === 'QR' || whatsappInfo.status === 'CONNECTING'
                    ? <button type="button" className="secondary-button" onClick={disconnectWhatsApp} disabled={whatsappBusy}>Stop connection</button>
                    : <button type="button" className="primary-button" onClick={connectWhatsApp} disabled={whatsappBusy}>Connect WhatsApp</button>}
                </div>
              </form>
              {whatsappError && <p className="dashboard-error">{whatsappError}</p>}
              {whatsappInfo.error && whatsappInfo.error !== whatsappError && <p className="dashboard-error">{whatsappInfo.error}</p>}
              <small>Scan the QR code using WhatsApp → Linked devices. Keep this server running to receive messages. Text needs Ollama; voice notes also need the local STT service and ffmpeg.</small>
            </div>
            <div className="whatsapp-qr">
              {whatsappInfo.qr
                ? <img src={whatsappInfo.qr} alt="Scan this QR code from WhatsApp Linked devices" />
                : <div className="qr-placeholder">{whatsappInfo.status === 'CONNECTING' ? 'Preparing QR code…' : whatsappInfo.status === 'READY' ? 'WhatsApp is linked' : 'QR code will appear here'}</div>}
            </div>
          </div>
        </section>

        <div className="dashboard-grid">
          <section className="panel contacts-panel">
            <div className="panel-heading">
              <h2>Contacts</h2>
            </div>
            <form className="quick-add" onSubmit={createContact}>
              <input name="contactName" required placeholder="Customer name" aria-label="Customer name" />
              <input name="phone" placeholder="Phone" aria-label="Phone" />
              <button type="submit" disabled={entryBusy}>Add</button>
            </form>
            <div className="contact-list">
              {contacts.map((contact) => (
                <button
                  type="button"
                  className={selectedContact?._id === contact._id ? 'contact-row active' : 'contact-row'}
                  key={contact._id}
                  onClick={() => setSelectedContact(contact)}
                >
                  <span className="contact-avatar">{contact.name.charAt(0).toUpperCase()}</span>
                  <span className="contact-name"><b>{contact.name}</b><small>{contact.phone || 'No phone'}</small></span>
                  <strong className={contact.balancePaise >= 0 ? 'credit' : 'debit'}>{formatPaise(contact.balancePaise)}</strong>
                </button>
              ))}
              {contacts.length === 0 && <p className="empty-state">Add your first customer to begin.</p>}
            </div>
          </section>

          <section className="panel ledger-panel">
            {selectedContact ? (
              <>
                <div className="panel-heading ledger-heading">
                  <div>
                    <p>Selected customer</p>
                    <h2>{selectedContact.name}</h2>
                  </div>
                  <div className={balancePaise >= 0 ? 'balance credit' : 'balance debit'}>
                    <small>{balancePaise >= 0 ? 'Naman se lena' : 'Naman ko dena'}</small>
                    <strong>{formatPaise(balancePaise)}</strong>
                  </div>
                </div>
                <form className="entry-form" onSubmit={handleEntry}>
                  <select name="type" aria-label="Entry type">
                    <option value="ADD_CREDIT">Udhaar diya / Lena</option>
                    <option value="PAYMENT_RECEIVED">Payment received / Lena kama</option>
                    <option value="ADD_DEBIT">Payment made / Dena</option>
                    <option value="PAYMENT_MADE">Payment made / Dena</option>
                  </select>
                  <input name="amount" type="number" min="0.01" step="0.01" required placeholder="Amount ₹" />
                  <input name="note" placeholder="Note (optional)" />
                  <button className="primary-button" type="submit" disabled={entryBusy}>Add entry</button>
                </form>
                <div className="entries-list">
                  {entries.map((entry) => (
                    <article className="entry-row" key={entry._id}>
                      <span className={entry.direction >= 0 ? 'entry-direction lena' : 'entry-direction dena'}>
                        {entry.direction >= 0 ? 'Lena' : 'Dena'}
                      </span>
                      <div>
                        <b>{entry.note || entry.type.replaceAll('_', ' ')}</b>
                        <small>{new Date(entry.date).toLocaleString('en-IN')}</small>
                      </div>
                      <strong className={entry.direction >= 0 ? 'credit' : 'debit'}>
                        {entry.direction >= 0 ? '+' : '-'}{formatPaise(entry.amountPaise)}
                      </strong>
                      {entry.type !== 'REVERSAL' && (
                        <button type="button" disabled={entryBusy} onClick={() => undoEntry(entry._id)}>Undo</button>
                      )}
                    </article>
                  ))}
                  {entries.length === 0 && <p className="empty-state">No ledger entries yet.</p>}
                </div>
              </>
            ) : (
              <div className="empty-ledger">
                <span>₹</span>
                <h2>Select a customer</h2>
                <p>Choose a customer from the left to view and add ledger entries.</p>
              </div>
            )}
          </section>
        </div>

        {pending.length > 0 && (
          <section className="panel pending-panel">
            <div className="panel-heading"><h2>Pending confirmations</h2></div>
            {pending.map((item) => (
              <article key={item._id}>
                <p>{item.prompt || 'Confirm this ledger action?'}</p>
                <div className="whatsapp-actions">
                  <button type="button" className="primary-button" disabled={voiceBusy} onClick={() => confirmPendingAction(item._id)}>Confirm</button>
                  <button type="button" className="secondary-button" disabled={voiceBusy} onClick={() => cancelPendingAction(item._id)}>Cancel</button>
                </div>
              </article>
            ))}
          </section>
        )}

        <section className="panel voice-panel">
          <div className="panel-heading">
            <h2>Voice log</h2>
            <button type="button" className="secondary-button" onClick={loadVoiceNotes}>Refresh</button>
          </div>
          <div className="voice-list">
            {voiceNotes.map((item) => (
              <article className="entry-row" key={item._id}>
                <div>
                  <b>{item.transcript || item.error || 'Received message'}</b>
                  <small>{item.kind} · {item.status} · {new Date(item.createdAt).toLocaleString('en-IN')}</small>
                </div>
                {item.audioPath && (
                  <audio controls preload="none" src={`${API_BASE}/voice-notes/${item._id}/audio?token=${encodeURIComponent(token || '')}`}>
                    Your browser does not support audio.
                  </audio>
                )}
              </article>
            ))}
            {voiceNotes.length === 0 && <p className="empty-state">No voice or text logs yet.</p>}
          </div>
        </section>
      </section>
    </main>
  )
}

export default Dashboard
