import React, { useState, useRef, useEffect } from 'react';

export function Chat() {
  const [messages, setMessages] = useState<Array<{ role: string; text: string }>>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  async function handleSend() {
    if (!input.trim()) return;

    const userMessage = input.trim();
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', text: userMessage }]);
    setLoading(true);
    setError(null);

    try {
      const response = await chrome.runtime.sendMessage({
        type: 'send_message',
        payload: { text: userMessage },
      });

      if (response.success) {
        setMessages((prev) => [
          ...prev,
          { role: 'assistant', text: response.data },
        ]);
      } else {
        setError(response.error || 'Unknown error');
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function handleAnalyzePage() {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tabId = tabs[0]?.id;
    if (!tabId) return;

    setLoading(true);
    setError(null);

    try {
      const response = await chrome.runtime.sendMessage({
        type: 'capture_page',
        payload: { tabId },
      });

      if (response.success) {
        const { url, title, snapshot } = response.data;
        const analysisPrompt = `Analyze this webpage for UX, accessibility, and security issues:\n\nURL: ${url}\nTitle: ${title}\n\nHTML Snapshot (first 2000 chars):\n${snapshot.slice(0, 2000)}...`;
        
        setMessages((prev) => [...prev, { role: 'user', text: analysisPrompt }]);
        
        // Send analysis request
        const analysisResponse = await chrome.runtime.sendMessage({
          type: 'send_message',
          payload: { text: analysisPrompt },
        });
        
        if (analysisResponse.success) {
          setMessages((prev) => [
            ...prev,
            { role: 'assistant', text: analysisResponse.data },
          ]);
        } else {
          setError(analysisResponse.error);
        }
      } else {
        setError(response.error);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="chat-container">
      <div className="messages">
        {messages.map((msg, idx) => (
          <div key={idx} className={`message message-${msg.role}`}>
            <div className="message-content">{msg.text}</div>
          </div>
        ))}
        {loading && <div className="message message-loading">Thinking...</div>}
        <div ref={messagesEndRef} />
      </div>

      {error && <div className="error-message">{error}</div>}

      <div className="chat-input-area">
        <button
          className="analyze-btn"
          onClick={handleAnalyzePage}
          disabled={loading}
        >
          Analyze This Page
        </button>
        <div className="input-group">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyPress={(e) => e.key === 'Enter' && handleSend()}
            placeholder="Ask Agent0..."
            disabled={loading}
          />
          <button onClick={handleSend} disabled={loading}>
            Send
          </button>
        </div>
      </div>
    </div>
  );
}
