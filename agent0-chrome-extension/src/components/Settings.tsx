import React, { useState, useEffect } from 'react';
import { tokenStorage } from '@/lib/tokenStorage';

interface SettingsProps {
  onConfigured?: () => void;
}

export function Settings({ onConfigured }: SettingsProps) {
  const [host, setHost] = useState('http://localhost:5000');
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    loadSettings();
  }, []);

  async function loadSettings() {
    const config = await tokenStorage.load();
    if (config) {
      setHost(config.agentZeroHost);
      setToken(config.bearerToken);
    }
    setLoading(false);
  }

  async function handleSave() {
    if (!host || !token) {
      setMessage('Please fill in all fields');
      return;
    }

    setSaving(true);
    try {
      await chrome.runtime.sendMessage({
        type: 'update_config',
        payload: { agentZeroHost: host, bearerToken: token },
      });
      setMessage('✅ Settings saved!');
      setTimeout(() => onConfigured?.(), 1000);
    } catch (err) {
      setMessage(`Error: ${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="settings">Loading settings...</div>;

  return (
    <div className="settings">
      <h2>Agent0 Configuration</h2>

      <div className="form-group">
        <label>Agent Zero Host</label>
        <input
          type="text"
          value={host}
          onChange={(e) => setHost(e.target.value)}
          placeholder="http://localhost:5000"
        />
      </div>

      <div className="form-group">
        <label>Bearer Token</label>
        <input
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="Paste FastA2A bearer token"
        />
        <small>
          Get token from <code>.a0proj/secrets.env</code> (MFASSA_MCP_SERVER_TOKEN or similar)
        </small>
      </div>

      {message && <div className={`message ${message.includes('✅') ? 'success' : 'error'}`}>{message}</div>}

      <button onClick={handleSave} disabled={saving}>
        {saving ? 'Saving...' : 'Save Settings'}
      </button>
    </div>
  );
}
