import { ArrowDown, ArrowUpRight, Check, LockKeyhole, Mic2 } from 'lucide-react'

const waveform = [8, 15, 11, 23, 16, 28, 12, 21, 31, 16, 25, 10, 19, 28, 14, 8, 20, 12]

function ChatPreview() {
  return (
    <div className="phone-frame" aria-label="Example WhatsApp voice note and Munim confirmation">
      <div className="phone-topline"><span className="phone-back">‹</span><span className="avatar-mark">M</span><span className="phone-contact"><b>Munim AI</b><small>online</small></span><span className="phone-dots">⋮</span></div>
      <div className="chat-day">TODAY</div>
      <div className="message-bubble voice-bubble">
        <div className="voice-controls"><span className="play-button"><Mic2 size={16} fill="currentColor" /></span><span className="waveform" aria-label="Voice note waveform">{waveform.map((height, index) => <i key={index} style={{ height }} />)}</span></div>
        <p>Naman ke naam pe sau rupaye udhaar chadha de, doodh ke</p>
        <time>0:04 <span>10:42 am</span></time>
      </div>
      <div className="message-bubble reply-bubble">
        <p><Check size={15} aria-hidden="true" /> Naman ke khaate mein ₹100 udhaar chadha diya (doodh).</p>
        <strong>Naman se lena: ₹100.</strong>
        <time>10:42 am</time>
      </div>
      <div className="chat-note"><LockKeyhole size={12} aria-hidden="true" /> Processed on this device</div>
    </div>
  )
}

function Hero() {
  return (
    <section className="hero-section" id="top">
      <div className="hero-copy">
        <p className="eyebrow"><span className="eyebrow-dot" /> A simpler khata for your dukaan</p>
        <h1>Bolo aur khata update.<br /><span>Bas voice note bhejo.</span></h1>
        <p className="hero-subline">Your WhatsApp voice note becomes a ledger entry. Offline, private, always undoable.</p>
        <div className="hero-actions">
          <a className="button button-primary" href="/">Open Dashboard <ArrowUpRight size={17} aria-hidden="true" /></a>
          <a className="button button-outline" href="#how-it-works">See how it works <ArrowDown size={16} aria-hidden="true" /></a>
        </div>
        <div className="hero-assurance"><span><Check size={14} /></span> No cloud. No typing. Your khata stays yours.</div>
      </div>
      <div className="hero-visual"><ChatPreview /><span className="visual-caption">A voice note in. A clear hisaab out.</span></div>
    </section>
  )
}

export default Hero