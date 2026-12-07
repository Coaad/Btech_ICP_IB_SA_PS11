import { AudioLines, BookUser, CircleHelp, FileClock, Languages, Undo2 } from 'lucide-react'

const features = [
  { icon: AudioLines, title: 'Voice-first khata', text: 'Add an entry while serving the next customer. Just say it.' },
  { icon: BookUser, title: 'Smart name matching', text: 'Naman or Raman? If it is not sure, Munim asks “Kaun?”' },
  { icon: Languages, title: 'Hindi number parser', text: 'Understands dedh sau, dhai hazaar and paune do hazaar.' },
  { icon: Undo2, title: 'Undo, never delete', text: 'Reverse a mistaken entry and keep the original audit trail.' },
  { icon: FileClock, title: 'Every note, recorded', text: 'Review audio, transcript, AI decision and confidence.' },
  { icon: CircleHelp, title: 'Dues at a glance', text: 'See reports and how long each balance has been pending.' },
]

function Features() {
  return (
    <section className="section-block features-section" id="features">
      <div className="section-heading">
        <p className="eyebrow">Built for dukaan ki rozmarra</p>
        <h2>All the details, kept in order.</h2>
      </div>
      <div className="features-grid">
        {features.map(({ icon: Icon, title, text }, index) => (
          <article className="feature-item" key={title}>
            <span className={`feature-icon feature-icon-${index + 1}`}><Icon size={21} strokeWidth={1.8} aria-hidden="true" /></span>
            <h3>{title}</h3><p>{text}</p>
          </article>
        ))}
      </div>
    </section>
  )
}

export default Features