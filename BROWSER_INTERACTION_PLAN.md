# Browser Interaction Plan - Agent0 Chrome Extension

## Overview
Add bidirectional browser interaction so Agent Zero can perform actions on the user's browser (click, type, navigate, scroll, extract data, etc.).

## Current Architecture (One-Way)
```
Browser Page → Content Script → Background → FastA2A → Agent Zero
                                                                ↓
                                                         Text Response Only
```

## Target Architecture (Two-Way)
```
Browser Page ←→ Content Script ←→ Background ←→ FastA2A ←→ Agent Zero
     ↑              ↑               ↑                          ↑
  DOM Actions    Execute/Report   Route Actions         Action Commands
```

## Action Protocol

### Agent Zero Response Format
When Agent Zero wants to interact with the browser, it includes action commands in its response:

```json
{
  "type": "action",
  "action": {
    "id": "uuid",
    "command": "click",
    "params": { "selector": "#submit-button" },
    "description": "Click the submit button"
  }
}
```

Or a sequence of actions:
```json
{
  "type": "action_sequence",
  "actions": [
    { "id": "1", "command": "click", "params": { "selector": "#username" } },
    { "id": "2", "command": "type", "params": { "selector": "#username", "text": "admin" } },
    { "id": "3", "command": "click", "params": { "selector": "#submit" } }
  ]
}
```

### Supported Actions

| Command | Params | Description |
|---------|--------|-------------|
| `navigate` | `{ url: string }` | Navigate to URL |
| `click` | `{ selector: string }` | Click element |
| `type` | `{ selector: string, text: string, clear?: boolean }` | Type into field |
| `scroll` | `{ direction: 'up'|'down'|'top'|'bottom', amount?: number }` | Scroll page |
| `select` | `{ selector: string, value: string }` | Select dropdown option |
| `hover` | `{ selector: string }` | Hover over element |
| `wait` | `{ selector?: string, timeout?: number }` | Wait for element/timeout |
| `screenshot` | `{ selector?: string }` | Capture visible page/element |
| `extract` | `{ selector: string, attribute?: string }` | Extract data from element |
| `evaluate` | `{ script: string }` | Run custom JavaScript |
| `snapshot` | `{}` | Get accessibility tree / DOM snapshot |
| `go_back` | `{}` | Browser back |
| `go_forward` | `{}` | Browser forward |
| `reload` | `{}` | Reload page |

### Action Result Format
```json
{
  "action_id": "uuid",
  "success": true,
  "result": {
    "type": "click",
    "element": "<button id='submit'>Submit</button>",
    "timestamp": 1699999999
  }
}
```

### Error Result Format
```json
{
  "action_id": "uuid",
  "success": false,
  "error": {
    "code": "ELEMENT_NOT_FOUND",
    "message": "No element found matching selector: #missing-btn",
    "selector": "#missing-btn"
  }
}
```

## Implementation Files

### New Files
1. **`src/entrypoints/content.ts`** - Content script injected into all pages
   - Registers DOM action handlers
   - Executes actions (click, type, scroll, etc.)
   - Returns results to background script
   - Handles element finding with multiple strategies
   - Includes accessibility tree extraction

2. **`src/lib/browserActions.ts`** - Action execution engine
   - Action validation and sanitization
   - Element finding strategies (CSS, XPath, text, aria-label)
   - Action execution with error handling
   - Result formatting
   - Wait/polling utilities

3. **`src/lib/actionProtocol.ts`** - Action protocol definitions
   - TypeScript interfaces for all action types
   - Command parser (extracts actions from Agent Zero responses)
   - Result formatter
   - Action sequence executor

### Modified Files
4. **`src/entrypoints/background.ts`** - Enhanced message routing
   - Add `execute_action` message handler
   - Route actions to content script via chrome.tabs.sendMessage
   - Route results back to sidepanel
   - Handle tab lifecycle (page navigations during actions)

5. **`src/components/Chat.tsx`** - Enhanced chat UI
   - Display action commands (visual indicator)
   - Show action results (success/failure)
   - Auto-execute or prompt user for confirmation
   - Show live action progress

6. **`src/lib/fastA2AClient.ts`** - Enhanced response parsing
   - Parse action commands from Agent Zero text responses
   - Support for mixed text + action responses
   - Return structured data (text insights + action commands)

7. **`build.mjs`** - Add content script to build
   - Build content.ts as separate entry point
   - Add to manifest.json content_scripts section

8. **`manifest.json`** - Add content script and permissions
   - Add `content_scripts` for all URLs
   - Add `tabs` permission for tab management

## Content Script Architecture

```typescript
// src/entrypoints/content.ts

// Listen for action commands from background
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'execute_action') {
    executeAction(message.action)
      .then(result => sendResponse({ success: true, result }))
      .catch(error => sendResponse({ success: false, error }));
    return true; // Keep channel open for async response
  }
  
  if (message.type === 'snapshot') {
    captureSnapshot()
      .then(snapshot => sendResponse({ success: true, snapshot }))
      .catch(error => sendResponse({ success: false, error }));
    return true;
  }
});

async function executeAction(action: Action): Promise<ActionResult> {
  switch (action.command) {
    case 'click': return clickElement(action.params);
    case 'type': return typeText(action.params);
    case 'navigate': return navigateTo(action.params);
    case 'scroll': return scrollPage(action.params);
    case 'select': return selectOption(action.params);
    case 'hover': return hoverElement(action.params);
    case 'wait': return waitForElement(action.params);
    case 'screenshot': return takeScreenshot(action.params);
    case 'extract': return extractData(action.params);
    case 'evaluate': return evaluateScript(action.params);
    case 'snapshot': return captureSnapshot();
    default: throw new Error(`Unknown action: ${action.command}`);
  }
}
```

## Agent Zero Integration

### System Prompt Enhancement
Add to Agent Zero's context when the extension sends a page:

```
You are connected to the user's browser via the Agent0 Chrome extension.
You can perform actions on the current page by including action commands in your response.

To execute a browser action, include a JSON block in your response:
```json
{"action": "click", "params": {"selector": "#button"}}
```

Available actions: navigate, click, type, scroll, select, hover, wait, screenshot, extract, evaluate, snapshot, go_back, go_forward, reload

Always explain what you're doing before executing an action.
```

### Chat Flow with Actions
1. User says "Fill out this form"
2. Extension sends to Agent Zero: "Fill out this form on [current page]"
3. Agent Zero responds with text + actions:
   - Text: "I'll fill out the form for you."
   - Action: `{"action": "type", "params": {"selector": "#name", "text": "John"}}`
4. Extension displays text AND executes action
5. Extension sends action result back to Agent Zero
6. Agent Zero sends next action or final summary

## Security Model

1. **Authentication**: Only execute actions from authenticated Agent Zero (bearer token)
2. **User Confirmation**: High-risk actions (navigate, evaluate, form submission) require user approval
3. **Action Logging**: All actions logged in chat for transparency
4. **Domain Restrictions**: Configurable allow/block list for domains
5. **Rate Limiting**: Max N actions per minute
6. **Sandboxing**: evaluate() runs in isolated context

## Execution Modes

1. **Auto Mode**: Actions execute automatically (low-risk actions only)
2. **Confirm Mode**: User confirms each action before execution (default)
3. **Step Mode**: User steps through actions one at a time

## Priority Implementation Order

1. ✅ Content script with basic actions (click, type, navigate, scroll)
2. ✅ Action protocol and response parsing
3. ✅ Background script routing
4. ✅ Chat UI for action display/confirmation
5. ✅ Snapshot/accessibility tree extraction
6. ✅ Advanced actions (screenshot, evaluate, extract)
7. ✅ Security features (confirmation, rate limiting)
8. ✅ Agent Zero system prompt integration
