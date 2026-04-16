import React from 'react';
import { createRoot } from 'react-dom/client';
import { useState, useEffect } from 'react';
import { tokenStorage } from '@/lib/tokenStorage';
import { Chat } from '@/components/Chat';
import { Settings } from '@/components/Settings';
import '@/styles/sidepanel.css';

export default function Sidepanel() {
  const [tab, setTab] = useState<'chat' | 'settings'>('chat');
  const [isConfigured, setIsConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    checkConfiguration();
  }, []);

  async function checkConfiguration() {
    try {
      const configured = await tokenStorage.isConfigured();
      setIsConfigured(configured);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  if (loading) {
    return <div className="sidepanel loading">Loading...</div>;
  }

  if (!isConfigured) {
    return (
      <div className="sidepanel">
        <Settings onConfigured={() => {
          setIsConfigured(true);
          setTab('chat');
        }} />
      </div>
    );
  }

  return (
    <div className="sidepanel">
      <header className="sidepanel-header">
        <h1>Agent0 Research</h1>
        <nav className="sidepanel-nav">
          <button
            className={`nav-btn ${tab === 'chat' ? 'active' : ''}`}
            onClick={() => setTab('chat')}
          >
            Chat
          </button>
          <button
            className={`nav-btn ${tab === 'settings' ? 'active' : ''}`}
            onClick={() => setTab('settings')}
          >
            Settings
          </button>
        </nav>
      </header>

      <main className="sidepanel-main">
        {error && <div className="error-banner">{error}</div>}
        {tab === 'chat' && <Chat />}
        {tab === 'settings' && (
          <Settings onConfigured={() => setIsConfigured(true)} />
        )}
      </main>
    </div>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(<Sidepanel />);
}
