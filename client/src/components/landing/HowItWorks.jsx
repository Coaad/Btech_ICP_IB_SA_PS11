import { ArrowRight, Bot, MessageCircle, QrCode, Wallet } from 'lucide-react'

const steps = [
  { icon: QrCode, title: 'Link WhatsApp', text: 'Scan the QR code once to link your shop number.' },
  { icon: MessageCircle, title: 'Send a note', text: 'Speak or type naturally in Hindi, Hinglish or English.' },
  { icon: Bot, title: 'Local AI understands', text: 'Whisper transcribes; Ollama figures out the entry.' },
  { icon: Wallet, title: 'Khata updates', text: 'Get the new balance right back on WhatsApp.' },
]

function HowItWorks() {
  return (
    <section className="section-block how-section" id="how-it-works">
      <div className="section-heading">
        <p className="eyebrow">Seedha sa hisaab</p>
        <h2>Four steps. No typing.</h2>
        <p>Your usual WhatsApp flow, with a dependable khata behind it.</p>
      </div>
      <div className="steps-grid">
        {steps.map(({ icon: Icon, title, text }, index) => (
          <article className="step-item" key={title}>
            <div className="step-top"><span className="step-number">0{index + 1}</span><span className="step-icon"><Icon size={21} aria-hidden="true" /></span>{index < steps.length - 1 && <ArrowRight className="step-arrow" size={17} aria-hidden="true" />}</div>
            <h3>{title}</h3><p>{text}</p>
          </article>
        ))}
      </div>
      <div className="process-note"><span className="process-pill">Whisper</span><span className="process-arrow">→</span><span className="process-pill">Ollama</span><span className="process-arrow">→</span><span className="process-pill">Your khata</span></div>
    </section>
  )
}

export default HowItWorks