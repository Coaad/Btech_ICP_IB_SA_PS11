import { useState } from 'react'
import { BookOpen, Menu, X } from 'lucide-react'

const navItems = [
  ['How it works', '#how-it-works'],
  ['Features', '#features'],
  ['Privacy', '#privacy'],
  ['Tech', '#tech'],
]

function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false)

  const closeMenu = () => setMenuOpen(false)

  return (
    <header className="site-header">
      <nav className="nav-shell" aria-label="Main navigation">
        <a className="brand" href="/welcome" aria-label="Munim AI home">
          <span className="brand-icon"><BookOpen size={19} aria-hidden="true" /></span>
          <span>Munim <b>AI</b></span>
        </a>
        <button
          className="menu-toggle"
          type="button"
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={menuOpen}
          aria-controls="main-nav-links"
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
        <div className={`nav-links${menuOpen ? ' nav-links-open' : ''}`} id="main-nav-links">
          {navItems.map(([label, href]) => (
            <a href={href} key={href} onClick={closeMenu}>{label}</a>
          ))}
          <a className="button button-primary nav-cta" href="/">Open Dashboard</a>
        </div>
      </nav>
    </header>
  )
}

export default Navbar