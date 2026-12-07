import { Check, CloudOff, ListChecks, ShieldCheck, SlidersHorizontal } from 'lucide-react'

const trustPoints = [
  { icon: SlidersHorizontal, text: 'LLM never writes to the database' },
  { icon: Check, text: 'Amounts cross-checked with a deterministic Hindi number parser' },
  { icon: ShieldCheck, text: 'Asks for confirmation on WhatsApp when unsure' },
  { icon: ListChecks, text: 'Append-only ledger in paise, with a full audit trail' },
]

const privacyPoints = [
  { icon: CloudOff, title: 'No cloud APIs', text: 'Your audio and ledger stay on your machine.' },
  { icon: ShieldCheck, title: 'Whitelist-only numbers', text: 'Groups and unknown chats are ignored.' },
  { icon: SlidersHorizontal, title: 'Runs on your laptop', text: 'Ollama and speech-to-text work locally.' },
]

function Trust() {
  return (
    <>
      <section className="trust-section" id="privacy">
        <div className="trust-inner">
          <div className="trust-copy">
            <p className="eyebrow">Pehle bharosa, phir hisaab</p>
            <h2>Money must never be wrong.</h2>
            <p>AI can understand the message. Your ledger follows stricter rules.</p>
            <div className="awaiting-badge"><span /> Awaiting confirmation <b>(haan / nahi)</b></div>
          </div>
          <ul className="trust-list">
            {trustPoints.map(({ icon: Icon, text }) => <li key={text}><span><Icon size={17} aria-hidden="true" /></span>{text}</li>)}
          </ul>
        </div>
      </section>
      <section className="section-block privacy-section" aria-labelledby="privacy-title">
        <div className="privacy-heading"><p className="eyebrow">Aapka data, aapke paas</p><h2 id="privacy-title">Private by design.<br />Offline by default.</h2></div>
        <div className="privacy-grid">
          {privacyPoints.map(({ icon: Icon, title, text }) => <article className="privacy-item" key={title}><span className="privacy-icon"><Icon size={20} aria-hidden="true" /></span><h3>{title}</h3><p>{text}</p></article>)}
        </div>
      </section>
    </>
  )
}

export default Trust