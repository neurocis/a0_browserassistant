import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Action, ActionResult, isHighRiskAction, ActionRateLimiter, describeAction, ActionCommand } from '@/lib/actionProtocol';

/** Message types for the chat */
interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  text: string;
  actions?: Action[];
  actionResults?: Map<string, ActionResult>;
}

/** Status of a pending action */
interface PendingAction {
  action: Action;
  status: 'pending' | 'executing' | 'done';
  result?: ActionResult;
}

const rateLimiter = new ActionRateLimiter();

export function Chat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoExecute, setAutoExecute] = useState(false);
  const [pendingActions, setPendingActions] = useState<Map<string, PendingAction>>(new Map());
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, pendingActions]);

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
        const assistantMsg: ChatMessage = {
          role: 'assistant',
          text: response.data,
          actions: response.actions || [],
          actionResults: new Map(),
        };
        setMessages((prev) => [...prev, assistantMsg]);

        // Handle actions from the response
        if (response.actions && response.actions.length > 0) {
          if (autoExecute) {
            // Auto-execute all actions
            for (const action of response.actions) {
              await executeActionInternal(action);
            }
          } else {
            // Add actions to pending queue for user confirmation
            const newPending = new Map(pendingActions);
            for (const action of response.actions) {
              newPending.set(action.id, { action, status: 'pending' });
            }
            setPendingActions(newPending);
          }
        }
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
        const { url, title, visibleText, interactiveElements, meta } = response.data;
        const hasInteractive = interactiveElements && interactiveElements.length > 0;
        const elementsSummary = hasInteractive
          ? `\nInteractive elements: ${interactiveElements.slice(0, 20).map((el: any) =>
              `\n  - <${el.tag}> ${el.text ? '"' + el.text + '"' : ''} [${el.selector}]${el.type ? ' type=' + el.type : ''}`
            ).join('')}`
          : '';

        const analysisPrompt = `Analyze this webpage and suggest actions I can take:\n\nURL: ${url || meta?.url}\nTitle: ${title || meta?.title}\n\nVisible text (first 3000 chars):\n${(visibleText || '').slice(0, 3000)}${elementsSummary}\n\nIf you want me to perform actions on this page, respond with action JSON blocks using this format:\n\`json\n[{"command": "click", "params": {"selector": "button.submit"}, "description": "Click submit button"}]\n\`\n\nAvailable commands: click, type, navigate, scroll, select, hover, wait, extract, evaluate, snapshot, go_back, go_forward, reload`;

        setMessages((prev) => [...prev, { role: 'user', text: '🔍 Analyzing this page...' }]);

        const analysisResponse = await chrome.runtime.sendMessage({
          type: 'send_message',
          payload: { text: analysisPrompt },
        });

        if (analysisResponse.success) {
          const assistantMsg: ChatMessage = {
            role: 'assistant',
            text: analysisResponse.data,
            actions: analysisResponse.actions || [],
            actionResults: new Map(),
          };
          setMessages((prev) => [...prev, assistantMsg]);

          if (analysisResponse.actions && analysisResponse.actions.length > 0) {
            if (autoExecute) {
              for (const action of analysisResponse.actions) {
                await executeActionInternal(action);
              }
            } else {
              const newPending = new Map(pendingActions);
              for (const action of analysisResponse.actions) {
                newPending.set(action.id, { action, status: 'pending' });
              }
              setPendingActions(newPending);
            }
          }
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

  /**
   * Execute a single action and update state
   */
  async function executeActionInternal(action: Action): Promise<ActionResult> {
    // Rate limit check
    if (!rateLimiter.canExecute()) {
      const result: ActionResult = {
        action_id: action.id,
        success: false,
        error: { code: 'RATE_LIMITED', message: 'Rate limit exceeded: max 30 actions per minute' },
      };
      updateActionResult(action.id, result);
      return result;
    }

    rateLimiter.recordExecution();

    // Mark as executing
    setPendingActions((prev) => {
      const next = new Map(prev);
      next.set(action.id, { action, status: 'executing' });
      return next;
    });

    try {
      const response = await chrome.runtime.sendMessage({
        type: 'execute_action',
        payload: { action },
      });

      const result: ActionResult = response || {
        action_id: action.id,
        success: false,
        error: { code: 'NO_RESPONSE', message: 'No response from content script' },
      };

      updateActionResult(action.id, result);
      return result;
    } catch (err) {
      const result: ActionResult = {
        action_id: action.id,
        success: false,
        error: { code: 'EXECUTION_ERROR', message: (err as Error).message },
      };
      updateActionResult(action.id, result);
      return result;
    }
  }

  /**
   * Update action result in both pendingActions and messages
   */
  function updateActionResult(actionId: string, result: ActionResult) {
    // Update pending actions
    setPendingActions((prev) => {
      const next = new Map(prev);
      const pending = next.get(actionId);
      if (pending) {
        next.set(actionId, { ...pending, status: 'done', result });
      }
      return next;
    });

    // Update message action results
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.actions?.some((a) => a.id === actionId)) {
          const newResults = new Map(msg.actionResults || []);
          newResults.set(actionId, result);
          return { ...msg, actionResults: newResults };
        }
        return msg;
      })
    );
  }

  /**
   * Execute a pending action (user confirmed)
   */
  async function handleConfirmAction(actionId: string) {
    const pending = pendingActions.get(actionId);
    if (!pending) return;
    await executeActionInternal(pending.action);
  }

  /**
   * Decline a pending action
   */
  function handleDeclineAction(actionId: string) {
    setPendingActions((prev) => {
      const next = new Map(prev);
      const pending = next.get(actionId);
      if (pending) {
        next.set(actionId, { ...pending, status: 'done', result: { action_id: actionId, success: false, error: { code: 'DECLINED', message: 'User declined this action' } } });
      }
      return next;
    });
  }

  /**
   * Execute all pending actions
   */
  async function handleExecuteAll() {
    const pending = Array.from(pendingActions.values()).filter((p) => p.status === 'pending');
    for (const p of pending) {
      await executeActionInternal(p.action);
    }
  }

  /**
   * Send action results back to Agent Zero for continued conversation
   */
  async function handleSendActionResult(actionId: string) {
    const pending = pendingActions.get(actionId);
    if (!pending?.result) return;

    const result = pending.result;
    const resultText = result.success
      ? `Action "${pending.action.description}" succeeded: ${JSON.stringify(result.result)}`
      : `Action "${pending.action.description}" failed: ${result.error?.message}`;

    setMessages((prev) => [...prev, { role: 'system', text: resultText }]);
    setLoading(true);

    try {
      const response = await chrome.runtime.sendMessage({
        type: 'send_message',
        payload: { text: resultText },
      });

      if (response.success) {
        const assistantMsg: ChatMessage = {
          role: 'assistant',
          text: response.data,
          actions: response.actions || [],
          actionResults: new Map(),
        };
        setMessages((prev) => [...prev, assistantMsg]);

        if (response.actions && response.actions.length > 0) {
          if (autoExecute) {
            for (const action of response.actions) {
              await executeActionInternal(action);
            }
          } else {
            const newPending = new Map(pendingActions);
            for (const action of response.actions) {
              newPending.set(action.id, { action, status: 'pending' });
            }
            setPendingActions(newPending);
          }
        }
      } else {
        setError(response.error || 'Unknown error');
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  /**
   * Get icon for an action command
   */
  function getActionIcon(command: ActionCommand): string {
    const icons: Record<string, string> = {
      click: '👆',
      type: '⌨️',
      navigate: '🌐',
      scroll: '📜',
      select: '📋',
      hover: '👁️',
      wait: '⏳',
      extract: '📤',
      evaluate: '⚡',
      snapshot: '📸',
      go_back: '⬅️',
      go_forward: '➡️',
      reload: '🔄',
    };
    return icons[command] || '🔧';
  }

  const hasPendingActions = Array.from(pendingActions.values()).some((p) => p.status === 'pending');
  const pendingCount = Array.from(pendingActions.values()).filter((p) => p.status === 'pending').length;

  return (
    <div className="chat-container">
      <div className="messages">
        {messages.map((msg, idx) => (
          <div key={idx} className={`message message-${msg.role}`}>
            <div className="message-content">
              {/* Render text with basic markdown-like formatting */}
              {msg.text.split('\n').map((line, i) => (
                <span key={i}>
                  {line}
                  {i < msg.text.split('\n').length - 1 && <br />}
                </span>
              ))}
            </div>

            {/* Render action commands */}
            {msg.actions && msg.actions.length > 0 && (
              <div className="actions-list">
                {msg.actions.map((action) => {
                  const pending = pendingActions.get(action.id);
                  const result = msg.actionResults?.get(action.id);
                  const isHighRisk = isHighRiskAction(action);
                  const status = pending?.status || (result ? 'done' : 'pending');

                  return (
                    <div
                      key={action.id}
                      className={`action-card ${status === 'done' ? (result?.success ? 'action-success' : 'action-failed') : ''} ${isHighRisk ? 'action-high-risk' : ''}`}
                    >
                      <div className="action-header">
                        <span className="action-icon">{getActionIcon(action.command)}</span>
                        <span className="action-description">{action.description || describeAction(action.command, action.params)}</span>
                        {isHighRisk && <span className="action-risk-badge">⚠️ High Risk</span>}
                      </div>

                      <div className="action-params">
                        {Object.entries(action.params).map(([key, val]) => (
                          <span key={key} className="action-param">
                            {key}: {typeof val === 'object' ? JSON.stringify(val) : String(val)}
                          </span>
                        ))}
                      </div>

                      {/* Status indicators */}
                      {status === 'pending' && (
                        <div className="action-buttons">
                          <button
                            className="action-btn action-confirm"
                            onClick={() => handleConfirmAction(action.id)}
                          >
                            ✓ Execute
                          </button>
                          <button
                            className="action-btn action-decline"
                            onClick={() => handleDeclineAction(action.id)}
                          >
                            ✗ Skip
                          </button>
                        </div>
                      )}
                      {status === 'executing' && (
                        <div className="action-status">⏳ Executing...</div>
                      )}
                      {status === 'done' && result && (
                        <div className={`action-result ${result.success ? 'result-success' : 'result-failed'}`}>
                          <span>{result.success ? '✓' : '✗'}</span>
                          {result.success
                            ? <span className="result-data">{JSON.stringify(result.result).slice(0, 200)}</span>
                            : <span className="result-error">{result.error?.message}</span>
                          }
                          <button
                            className="action-btn action-send-result"
                            onClick={() => handleSendActionResult(action.id)}
                            title="Send result to Agent Zero"
                          >
                            ↩ Send to Agent
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ))}
        {loading && <div className="message message-loading">Thinking...</div>}
        <div ref={messagesEndRef} />
      </div>

      {error && <div className="error-message">{error}</div>}

      {/* Pending actions summary bar */}
      {hasPendingActions && (
        <div className="pending-actions-bar">
          <span>{pendingCount} action{pendingCount > 1 ? 's' : ''} pending</span>
          <button className="action-btn action-confirm" onClick={handleExecuteAll}>
            ✓ Execute All
          </button>
        </div>
      )}

      <div className="chat-input-area">
        <button
          className="analyze-btn"
          onClick={handleAnalyzePage}
          disabled={loading}
        >
          Analyze This Page
        </button>

        <div className="input-options">
          <label className="auto-execute-toggle" title="Auto-execute actions without confirmation">
            <input
              type="checkbox"
              checked={autoExecute}
              onChange={(e) => setAutoExecute(e.target.checked)}
            />
            <span>Auto-execute</span>
          </label>
          <span className="rate-limit-info" title="Actions remaining this minute">
            {rateLimiter.getRemaining()}/30
          </span>
        </div>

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
