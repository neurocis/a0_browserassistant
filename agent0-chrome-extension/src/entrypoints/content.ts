/**
 * Content Script - Injected into all pages
 * Listens for action commands from background script and executes them on the DOM.
 * Uses plain Chrome API (no WXT imports).
 */

import { ActionCommand, Action, ActionResult } from '@/lib/actionProtocol';
import { executeAction, captureSnapshot } from '@/lib/browserActions';

console.log('[Agent0] Content script loaded on:', window.location.href);

// Listen for messages from background script
chrome.runtime.onMessage.addListener(
  (message: any, _sender: chrome.runtime.MessageSender, sendResponse: (response: any) => void) => {
    console.log('[Agent0] Content script received message:', message.type);

    if (message.type === 'execute_action') {
      handleExecuteAction(message.payload, sendResponse);
      return true; // Keep channel open for async response
    }

    if (message.type === 'snapshot') {
      handleSnapshot(sendResponse);
      return true;
    }

    // Unknown message type - don't keep channel open
    return false;
  }
);

/**
 * Handle execute_action message
 */
async function handleExecuteAction(
  payload: { action: Action },
  sendResponse: (response: ActionResult) => void
): Promise<void> {
  const action = payload.action;
  console.log('[Agent0] Executing action:', action.command, action.params);

  try {
    const result = await executeAction(action.command as ActionCommand, action.params);
    result.action_id = action.id;
    console.log('[Agent0] Action result:', result.success ? 'success' : 'failed', result);
    sendResponse(result);
  } catch (err) {
    console.error('[Agent0] Action execution error:', err);
    sendResponse({
      action_id: action.id,
      success: false,
      error: {
        code: 'EXECUTION_ERROR',
        message: `Unexpected error: ${(err as Error).message}`,
      },
    });
  }
}

/**
 * Handle snapshot message
 */
function handleSnapshot(
  sendResponse: (response: ActionResult) => void
): void {
  try {
    const result = captureSnapshot();
    result.action_id = 'snapshot';
    console.log('[Agent0] Snapshot captured:', result.success ? 'success' : 'failed');
    sendResponse(result);
  } catch (err) {
    console.error('[Agent0] Snapshot error:', err);
    sendResponse({
      action_id: 'snapshot',
      success: false,
      error: {
        code: 'SNAPSHOT_ERROR',
        message: `Snapshot failed: ${(err as Error).message}`,
      },
    });
  }
}
