import { ArrowUpRight } from 'lucide-react'

function CTA() {
  return (
    <section className="cta-band">
      <div><p className="cta-kicker">Aapki dukaan. Aapka hisaab.</p><h2>Apna khata, ab WhatsApp pe.</h2></div>
      <a className="button button-light" href="/">Open Dashboard <ArrowUpRight size={17} aria-hidden="true" /></a>
    </section>
  )
}

export default CTA