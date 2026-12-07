import Navbar from '../components/landing/Navbar.jsx'
import Hero from '../components/landing/Hero.jsx'
import HowItWorks from '../components/landing/HowItWorks.jsx'
import Features from '../components/landing/Features.jsx'
import ChatDemo from '../components/landing/ChatDemo.jsx'
import Trust from '../components/landing/Trust.jsx'
import TechStack from '../components/landing/TechStack.jsx'
import CTA from '../components/landing/CTA.jsx'
import Footer from '../components/landing/Footer.jsx'
import './landing.css'

const productFacts = [
  'Hindi / Hinglish / English',
  '100% local AI',
  'Every entry undoable',
]

function ProblemStrip() {
  return (
    <section className="problem-strip" aria-label="Made for busy shop owners">
      <p className="problem-line">
        Customers are waiting. Nobody wants to open an app and type.
      </p>
      <div className="fact-list">
        {productFacts.map((fact) => (
          <div className="fact-item" key={fact}>
            <span className="fact-mark" aria-hidden="true">✓</span>
            {fact}
          </div>
        ))}
      </div>
    </section>
  )
}

function Landing() {
  return (
    <div className="landing-page min-h-screen">
      <Navbar />
      <main>
        <Hero />
        <ProblemStrip />
        <HowItWorks />
        <Features />
        <ChatDemo />
        <Trust />
        <TechStack />
        <CTA />
      </main>
      <Footer />
    </div>
  )
}

export default Landing