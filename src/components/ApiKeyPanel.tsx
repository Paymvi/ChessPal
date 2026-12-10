import { useEffect, useId, useState, type FormEvent } from 'react';
import { CircleCheck, KeyRound, TriangleAlert } from 'lucide-react';
import { clearApiKey, isValidKeyFormat, loadApiKey, maskKey, saveApiKey } from '../lib/apiKey';

type ServerTutor = 'ai' | 'engine-only' | 'unknown';

/**
 * Top-corner control for the player's own OpenAI key. Loudly flags when no AI
 * is available (the deployment has no key and the player hasn't added one).
 */
export function ApiKeyPanel({ healthUrl = '/api/health' }: { healthUrl?: string }) {
  const [key, setKey] = useState<string | null>(loadApiKey);
  const [server, setServer] = useState<ServerTutor>('unknown');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const panelId = useId();
  const inputId = useId();

  useEffect(() => {
    let alive = true;
    fetch(healthUrl)
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { tutor?: unknown } | null) => {
        if (alive && (b?.tutor === 'ai' || b?.tutor === 'engine-only')) setServer(b.tutor);
      })
      .catch(() => undefined); // unknown: show the neutral button
    return () => {
      alive = false;
    };
  }, [healthUrl]);

  const needsKey = !key && server === 'engine-only';

  function save(e: FormEvent) {
    e.preventDefault();
    const k = draft.trim();
    if (!isValidKeyFormat(k)) {
      setError('That doesn’t look like an OpenAI API key. It should start with “sk-”.');
      return;
    }
    if (!saveApiKey(k)) {
      setError('This browser is blocking storage, so the key can’t be saved.');
      return;
    }
    setKey(k);
    setDraft('');
    setError(null);
    setOpen(false);
  }

  function remove() {
    clearApiKey();
    setKey(null);
  }

  const label = key ? (
    <>
      <CircleCheck size={18} aria-hidden="true" /> Your OpenAI key: {maskKey(key)}
    </>
  ) : needsKey ? (
    <>
      <TriangleAlert size={18} aria-hidden="true" /> Add OpenAI API key here!
    </>
  ) : server === 'ai' ? (
    <>
      <KeyRound size={18} aria-hidden="true" /> Add OpenAI API key here!
    </>
  ) : (
    <>
      <KeyRound size={18} aria-hidden="true" /> OpenAI API key
    </>
  );

  return (
    <div className="key-corner" onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
      <button
        type="button"
        className={`key-btn${needsKey ? ' key-btn-warn' : key ? ' key-btn-ok' : ''}`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
      >
        {label}
      </button>

      {open && (
        <div id={panelId} className="key-pop" role="region" aria-label="OpenAI API key settings">
          {key ? (
            <>
              <p className="key-text">
                AI explanations use <b>your</b> OpenAI key ({maskKey(key)}). It is stored only in this browser.
              </p>
              <button type="button" className="key-remove" onClick={remove}>
                Remove key
              </button>
            </>
          ) : (
            <form onSubmit={save}>
              <p className="key-text">
                {needsKey ? (
                  <>
                    <b>The AI tutor isn’t set up on this site.</b> Hints still work, but they’re written straight from Stockfish’s
                    analysis. Add an OpenAI API key for the full AI explanations.
                  </>
                ) : (
                  <>Use your own OpenAI API key for AI explanations.</>
                )}
              </p>
              <label htmlFor={inputId} className="key-label">
                OpenAI API key
              </label>
              <div className="key-row">
                <input
                  id={inputId}
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="sk-…"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={`${inputId}-help`}
                />
                <button type="submit" className="key-save">
                  Save
                </button>
              </div>
              {error && (
                <p className="key-error" role="alert">
                  {error}
                </p>
              )}
              <p id={`${inputId}-help`} className="key-help">
                Stored only in this browser and sent only to ChessPal’s own tutor function, which uses it to call OpenAI for your
                hints. It’s never saved or logged on the server. Tip: set a spending limit on the key.{' '}
                <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">
                  Get a key
                </a>
              </p>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
