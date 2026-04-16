import { FastA2AClient } from '@/lib/fastA2AClient';
import { tokenStorage } from '@/lib/tokenStorage';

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
    
    sendResponse({
      success: true,
      data: response.result.message.parts[0].text,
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
