import { useState } from 'react'
import { Check, Mic2, RotateCcw } from 'lucide-react'

const examples = [
  {
    label: 'Udhaar diya',
    note: 'Naman ke naam pe sau rupaye udhaar chadha de, doodh ke',
    response: 'Naman ke khaate mein ₹100 udhaar chadha diya (doodh).',
    balance: 'Naman se lena: ₹100.',
    tone: 'lena',
  },
  {
    label: 'Payment mila',
    note: 'Raman ne dedh sau lauta diye',
    response: 'Kaun? 1) Raman  2) Naman',
    balance: 'Awaiting your confirmation',
    tone: 'pending',
  },
  {
    label: 'Kitna baaki?',
    note: 'Naman ka kitna baaki hai?',
    response: 'Naman se lena: ₹100 (1 entry, aaj).',
    balance: 'Lena (You will get): ₹100',
    tone: 'lena',
  },
]

function ChatDemo() {
  const [activeExample, setActiveExample] = useState(0)
  const example = examples[activeExample]

  return (
    <section className="section-block demo-section" aria-labelledby="demo-title">
      <div className="demo-copy">
        <p className="eyebrow">Suniye, samajhiye</p>
        <h2 id="demo-title">A little demo.<br />A lot less hisaab-kitaab.</h2>
        <p>Pick a shop moment and see how a natural WhatsApp message becomes a clear, reviewable answer.</p>
        <div className="demo-tabs" role="tablist" aria-label="Example shop messages">
          {examples.map((item, index) => (
            <button
              className={`demo-tab${activeExample === index ? ' active' : ''}`}
              id={`demo-tab-${index}`}
              type="button"
              role="tab"
              aria-selected={activeExample === index}
              aria-controls="demo-panel"
              key={item.label}
              onClick={() => setActiveExample(index)}
            >{item.label}</button>
          ))}
        </div>
      </div>
      <div className="demo-panel" id="demo-panel" role="tabpanel" aria-labelledby={`demo-tab-${activeExample}`}>
        <div className="demo-panel-head"><span className="demo-avatar">M</span><span><b>Munim AI</b><small>WhatsApp chat preview</small></span><span className="demo-private">Local</span></div>
        <div className="demo-chat-content">
          <div className="demo-message owner-message"><span className="demo-mic"><Mic2 size={16} /></span><p>{example.note}</p><small>10:42 am</small></div>
          <div className={`demo-message bot-message ${example.tone === 'pending' ? 'message-pending' : ''}`}>
            <p>{example.tone === 'pending' ? <><CircleQuestion /> {example.response}</> : <><Check size={15} /> {example.response}</>}</p>
            <strong className={example.tone === 'dena' ? 'money-dena' : ''}>{example.balance}</strong>
            <small>10:42 am</small>
          </div>
          {example.tone === 'pending' && <div className="confirm-hint"><RotateCcw size={14} /> Reply haan or nahi to confirm</div>}
        </div>
      </div>
    </section>
  )
}

function CircleQuestion() {
  return <span className="question-mark" aria-hidden="true">?</span>
}

export default ChatDemo