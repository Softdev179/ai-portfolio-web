import { useEffect, useState } from 'react';
import { SERVICES } from './lib/api.js';
import { wakeAll } from './lib/useService.js';
import { StatusText } from './components.jsx';
import Regulens from './panels/Regulens.jsx';
import Fraud from './panels/Fraud.jsx';
import Gateway from './panels/Gateway.jsx';
import Story from './panels/Story.jsx';

const PANELS = { regulens: Regulens, fraud: Fraud, gateway: Gateway, story: Story };
const ORDER = ['regulens', 'fraud', 'gateway', 'story'];

function currentKey() {
  const k = window.location.hash.replace('#', '');
  return PANELS[k] ? k : 'regulens';
}

export default function App() {
  const [active, setActive] = useState(currentKey);

  useEffect(() => {
    wakeAll();
    const onHash = () => setActive(currentKey());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const Panel = PANELS[active];
  const svc = SERVICES[active];

  return (
    <div className="shell">
      <aside className="rail">
        <div className="rail-head">
          <p className="owner">Akshay G Rao</p>
          <p className="rail-intro">
            Four AI systems for banking, running live. Pick one, try it, and see each step it took.
          </p>
        </div>
        <nav aria-label="Projects">
          <ul className="rail-list">
            {ORDER.map((key) => (
              <li key={key}>
                <a href={`#${key}`} className={`rail-item ${key === active ? 'is-active' : ''}`}
                  aria-current={key === active ? 'page' : undefined}>
                  <span className="rail-name">{SERVICES[key].name}</span>
                  <span className="rail-blurb">{SERVICES[key].blurb}</span>
                  <StatusText serviceKey={key} compact />
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="rail-foot">
          <a href="https://github.com/Softdev179">Code on GitHub</a>
          <p>Hosted on free tiers. A service that has been idle wakes up in about a minute.</p>
        </div>
      </aside>

      <main className="main" id="main">
        <header className="panel-head">
          <div>
            <h1>{svc.name}</h1>
            <p className="panel-stack">{svc.stack}</p>
          </div>
          <div className="panel-meta">
            <StatusText serviceKey={active} />
            <a href={svc.repo}>Source code</a>
          </div>
        </header>
        <Panel key={active} />
      </main>
    </div>
  );
}
