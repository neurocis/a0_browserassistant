import { FastA2AClient } from '@/lib/fastA2AClient';
import { tokenStorage } from '@/lib/tokenStorage';
import { Action, ActionResult, parseActionsFromResponse, ParsedResponse } from '@/lib/actionProtocol';

let client: FastA2AClient | null = null;

// Initialize on extension load
const initializeBackground = async () => {
  const config = await tokenStorage.load();
  if (config?.bearerToken) {
    client = new FastA2AClient(config.agentZeroHost, config.bearerToken);
    console.log('[Agent0] Initialized with host:', config.agentZeroHost);
  }
};

console.log('[Agent0] Background service worker started');

// Main message handler
chrome.runtime.onMessage.addListener(
  (message: any, sender: any, sendResponse: any) => {
    console.log('[Agent0] Message received:', message.type);

    if (message.type === 'send_message') {
      handleSendMessage(message.payload, sendResponse);
      return true;
    }

    if (message.type === 'update_config') {
      handleUpdateConfig(message.payload, sendResponse);
      return true;
    }

    if (message.type === 'capture_page') {
      handleCapturePage(message.payload, sendResponse);
      return true;
    }

    // === New action handlers ===

    if (message.type === 'execute_action') {
      handleExecuteAction(message.payload, sendResponse);
      return true;
    }

    if (message.type === 'snapshot') {
      handleSnapshot(sendResponse);
      return true;
    }

    if (message.type === 'action_result') {
      // Forward action results from content script to sidepanel
      // This is handled by the sidepanel polling or direct send
      handleActionResult(message.payload, sendResponse);
      return true;
    }

    sendResponse({ error: 'Unknown message type' });
  }
);

// Initialize on install/update
chrome.runtime.onInstalled.addListener(() => {
  console.log('[Agent0] Extension installed/updated');
  initializeBackground();
});

// Initialize on load
initializeBackground();

async function handleSendMessage(
  payload: { text: string },
  sendResponse: (response: any) => void
): Promise<void> {
  try {
    if (!client) {
      const config = await tokenStorage.load();
      if (!config?.bearerToken) {
        throw new Error('Not configured: missing bearer token');
      }
      client = new FastA2AClient(config.agentZeroHost, config.bearerToken);
    }

    console.log('[Agent0] Sending message:', payload.text);
    const response = await client.sendMessage(payload.text);

    // Parse the response text for embedded actions
    const responseText = response.result.message.parts[0].text;
    const parsed: ParsedResponse = parseActionsFromResponse(responseText);

    sendResponse({
      success: true,
      data: parsed.text,
      actions: parsed.actions,
      contextId: client.getContextId(),
    });
  } catch (error) {
    console.error('[Agent0] Send message error:', error);
    sendResponse({
      success: false,
      error: (error as Error).message,
    });
  }
}

async function handleUpdateConfig(
  payload: { agentZeroHost: string; bearerToken: string },
  sendResponse: (response: any) => void
): Promise<void> {
  try {
    console.log('[Agent0] Updating configuration');
    await tokenStorage.save({
      agentZeroHost: payload.agentZeroHost,
      bearerToken: payload.bearerToken,
    });
    client = new FastA2AClient(payload.agentZeroHost, payload.bearerToken);
    sendResponse({ success: true });
  } catch (error) {
    console.error('[Agent0] Update config error:', error);
    sendResponse({
      success: false,
      error: (error as Error).message,
    });
  }
}

async function handleCapturePage(
  payload: { tabId: number },
  sendResponse: (response: any) => void
): Promise<void> {
  try {
    console.log('[Agent0] Capturing page:', payload.tabId);

    // Try content script first (richer snapshot)
    try {
      const contentResponse = await chrome.tabs.sendMessage(payload.tabId, { type: 'snapshot' });
      if (contentResponse && contentResponse.success) {
        sendResponse({ success: true, data: contentResponse.result });
        return;
      }
    } catch {
      // Content script not available, fall back to scripting API
      console.log('[Agent0] Content script not available, using scripting API');
    }

    // Fallback: use scripting API
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: payload.tabId },
      function: () => {
        return {
          url: window.location.href,
          title: document.title,
          snapshot: document.documentElement.outerHTML.slice(0, 50000),
          visibleText: document.body.innerText.slice(0, 5000),
        };
      },
    });

    sendResponse({ success: true, data: result });
  } catch (error) {
    console.error('[Agent0] Capture page error:', error);
    sendResponse({
      success: false,
      error: (error as Error).message,
    });
  }
}

/**
 * Execute a browser action by routing to the content script
 */
async function handleExecuteAction(
  payload: { action: Action; tabId?: number },
  sendResponse: (response: ActionResult) => void
): Promise<void> {
  try {
    // Get active tab if not specified
    let tabId = payload.tabId;
    if (!tabId) {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      tabId = tabs[0]?.id;
    }

    if (!tabId) {
      sendResponse({
        action_id: payload.action.id,
        success: false,
        error: { code: 'NO_TAB', message: 'No active tab found' },
      });
      return;
    }

    console.log('[Agent0] Routing action to content script:', payload.action.command, 'tab:', tabId);

    // Send action to content script
    const response = await chrome.tabs.sendMessage(tabId, {
      type: 'execute_action',
      payload: { action: payload.action },
    });

    sendResponse(response);
  } catch (error) {
    console.error('[Agent0] Execute action error:', error);
    sendResponse({
      action_id: payload.action.id,
      success: false,
      error: {
        code: 'ROUTING_ERROR',
        message: `Failed to route action to content script: ${(error as Error).message}`,
      },
    });
  }
}

/**
 * Capture page snapshot via content script
 */
async function handleSnapshot(
  sendResponse: (response: any) => void
): Promise<void> {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tabId = tabs[0]?.id;

    if (!tabId) {
      sendResponse({
        success: false,
        error: 'No active tab found',
      });
      return;
    }

    // Try content script first
    try {
      const response = await chrome.tabs.sendMessage(tabId, { type: 'snapshot' });
      sendResponse(response);
    } catch {
      // Fallback to scripting API
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId },
        function: () => ({
          url: window.location.href,
          title: document.title,
          visibleText: document.body.innerText.slice(0, 5000),
        }),
      });
      sendResponse({ success: true, result });
    }
  } catch (error) {
    sendResponse({
      success: false,
      error: (error as Error).message,
    });
  }
}

/**
 * Handle action result from content script (forward to sidepanel)
 */
function handleActionResult(
  payload: { actionId: string; result: ActionResult },
  sendResponse: (response: any) => void
): void {
  // Action results are handled directly by the sidepanel via execute_action response
  // This handler is for future use (e.g., notifications from content script)
  console.log('[Agent0] Action result received:', payload.actionId, payload.result.success);
  sendResponse({ received: true });
}
