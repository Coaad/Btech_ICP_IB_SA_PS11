const technologies = ['React', 'Node.js', 'Express', 'MongoDB', 'whatsapp-web.js', 'Ollama', 'whisper.cpp', 'ffmpeg', 'Tailwind']

function TechStack() {
  return (
    <section className="tech-section" id="tech">
      <div className="tech-inner"><div><p className="eyebrow">The tools behind the khata</p><h2>Local tools. Familiar building blocks.</h2></div><div className="tech-chips">{technologies.map((technology) => <span className="tech-chip" key={technology}>{technology}</span>)}</div></div>
    </section>
  )
}

export default TechStack