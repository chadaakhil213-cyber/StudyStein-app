import { RefreshCw, ShieldCheck, Sparkles, Youtube } from 'lucide-react';

interface SettingsViewProps {
  providers: Record<string, boolean>;
  statusLoading: boolean;
  onRefresh: () => Promise<void>;
}

export function SettingsView({ providers, statusLoading, onRefresh }: SettingsViewProps) {
  return (
    <section className="content-view settings-view">
      <div className="view-head">
        <div>
          <div className="eyebrow">PREFERENCES &amp; PRIVACY</div>
          <h1>Settings</h1>
          <p>
            Provider connections are read on the local server. Secret values are never returned to this page.
          </p>
        </div>
      </div>

      <div className="settings-grid">
        <section className="panel settings-card">
          <div className="settings-card-head">
            <div className="settings-icon">
              <Sparkles size={18} />
            </div>
            <div>
              <h2>AI providers</h2>
              <p>
                Primary and fallback order is set in your private local <code>.env</code>.
              </p>
            </div>
          </div>
          {(['gemini', 'groq', 'openrouter'] as const).map((x) => (
            <div className="provider-row" key={x}>
              <span>
                <b>{x === 'openrouter' ? 'OpenRouter' : x[0].toUpperCase() + x.slice(1)}</b>
                <small>
                  {x === 'gemini'
                    ? 'Primary lesson generation'
                    : x === 'groq'
                      ? 'Fallback provider'
                      : 'Additional model route'}
                </small>
              </span>
              <span className={`provider-state ${providers[x] ? 'configured' : ''}`}>
                <span />
                {providers[x] ? 'Configured' : 'Not configured'}
              </span>
            </div>
          ))}
          <p className="privacy-callout">
            <ShieldCheck size={17} /> API keys stay server-side. Never commit <code>.env</code>.
          </p>
        </section>

        <section className="panel settings-card">
          <div className="settings-card-head">
            <div className="settings-icon blue">
              <Youtube size={18} />
            </div>
            <div>
              <h2>Learning media</h2>
              <p>Connected capabilities and local environment.</p>
            </div>
          </div>
          <div className="provider-row">
            <span>
              <b>YouTube Data API v3</b>
              <small>Official search endpoint only</small>
            </span>
            <span className={`provider-state ${providers.youtube ? 'configured' : ''}`}>
              <span />
              {providers.youtube ? 'Configured' : 'Not configured'}
            </span>
          </div>
          <div className="provider-row">
            <span>
              <b>SQLite</b>
              <small>Projects persist on this device</small>
            </span>
            <span className="provider-state configured">
              <span />
              Ready
            </span>
          </div>
          <div className="provider-row">
            <span>
              <b>Document OCR</b>
              <small>Scanned pages may download language data on first use</small>
            </span>
            <span className="provider-state configured">
              <span />
              Available
            </span>
          </div>
          <div className="provider-row">
            <span>
              <b>Short-film renderer</b>
              <small>FFmpeg is bundled with the app</small>
            </span>
            <span className="provider-state configured">
              <span />
              Available
            </span>
          </div>
        </section>
      </div>

      <section className="panel setup-card">
        <h2>Connect your providers privately</h2>
        <p>
          Copy <code>.env.example</code> to <code>.env</code> in the project folder, add the API keys on this computer, then restart StudyStein. No API keys are pasted into the browser or stored in project content.
        </p>
        <pre>
          GEMINI_API_KEY=…{'\n'}GROQ_API_KEY=…{'\n'}OPENROUTER_API_KEY=…{'\n'}YOUTUBE_API_KEY=…
        </pre>
        <button type="button" className="secondary-btn" onClick={() => void onRefresh()}>
          <RefreshCw size={15} /> Refresh connection status
        </button>
      </section>

      <div className="local-note">
        <ShieldCheck size={17} />
        <span>
          <b>Plain local mode</b>
          <br />
          StudyStein runs on 127.0.0.1. Uploaded materials and exports remain in this project’s private local storage unless you manually share them.
        </span>
      </div>
      {statusLoading && <p className="muted">Checking local services…</p>}
    </section>
  );
}
