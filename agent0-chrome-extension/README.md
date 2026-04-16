# Agent0 Chrome Extension

AI-powered research insights for any website. This extension connects directly to Agent Zero's FastA2A HTTP API to provide intelligent page analysis and conversational AI assistance.

## Features

- 🤖 **AI-Powered Analysis**: Analyze webpages for UX, accessibility, and security issues
- 💬 **Chat Interface**: Ask questions and have conversations about the current page
- ⚡ **Direct FastA2A Connection**: Direct HTTP/REST connection to Agent Zero (no intermediaries)
- 🔒 **Secure Token Storage**: Bearer token stored encrypted in chrome.storage.sync
- 🎨 **Modern UI**: Responsive side panel with real-time message updates
- 📝 **Conversation Context**: Maintains context across messages for multi-turn conversations

## Prerequisites

- Agent Zero server running on localhost:5000 (or configured host)
- FastA2A bearer token from `.a0proj/secrets.env`
- Chrome/Chromium browser
- Node.js 18+ and npm

## Installation

### Step 1: Get the Bearer Token

```bash
# Find the FastA2A bearer token
grep -i "token\|mcp" /path/to/.a0proj/secrets.env
```

Look for a token like `MFASSA_MCP_SERVER_TOKEN` or similar.

### Step 2: Build the Extension

```bash
# Install dependencies (if not already done)
npm install --legacy-peer-deps

# Build for production
npm run build
```

The compiled extension will be in the `dist/` folder.

### Step 3: Load in Chrome

1. Open Chrome and navigate to `chrome://extensions/`
2. Enable **Developer mode** (toggle in top-right corner)
3. Click **Load unpacked**
4. Select the `dist/` folder from this project
5. The extension should now appear in your extensions list and toolbar

## Configuration

### First Time Setup

1. Click the Agent0 extension icon in the toolbar
2. Click the **Settings** tab
3. Enter:
   - **Agent Zero Host**: `http://localhost:5000` (or your configured host)
   - **Bearer Token**: Paste the token from Step 1
4. Click **Save Settings**
5. Switch to **Chat** tab to start using the extension

## Usage

### Analyze Current Page

1. Navigate to any webpage
2. Click the Agent0 extension icon
3. Click **Analyze This Page**
4. Wait for Agent0 to analyze the page (5-10 seconds)
5. View findings in the chat panel

### Chat with Agent0

1. Type a message in the chat input box
2. Press Enter or click Send
3. Agent0 will respond with analysis or answers
4. Context from page analysis is maintained across messages

### Follow-up Questions

```
Example:
"Analyze This Page" → Get findings
"Can you explain the accessibility issues?" → Agent0 provides detailed explanation
"How can I fix the contrast issue?" → Agent0 provides specific fixes
```

## Development

### Build Commands

```bash
# Development mode (hot reload)
npm run dev

# Build for production
npm run build

# Type check (TypeScript)
npm run type-check
```

### Project Structure

```
src/
├── manifest.ts          # Chrome Manifest V3 configuration
├── entrypoints/
│   ├── background.ts    # Service worker (message routing)
│   └── sidepanel.tsx    # React side panel UI
├── components/
│   ├── Chat.tsx         # Chat interface component
│   └── Settings.tsx     # Configuration component
├── lib/
│   ├── fastA2AClient.ts # FastA2A HTTP client with retry logic
│   └── tokenStorage.ts  # Chrome storage wrapper
└── styles/
    └── sidepanel.css    # Styling
public/
├── sidepanel.html       # HTML entry point for side panel
└── icons/               # Extension icons (16x16, 48x48, 128x128)
```

## Architecture

```
┌─ Chrome Extension ─────────────────────┐
│ Side Panel (React)                     │
│ ├─ Chat Component                      │
│ └─ Settings Component                  │
└─ Background Service Worker ────────────┘
         │
         │ (chrome.runtime.sendMessage)
         │
┌─ Service Worker ───────────────────────┐
│ Message Router                         │
│ ├─ FastA2A HTTP Client                 │
│ ├─ Token Storage Manager               │
│ └─ Page Context Capture                │
└─────────────────────────────────────────┘
         │
         │ (HTTP/REST + Bearer Token)
         │
┌─ Agent Zero Server (localhost:5000) ────┐
│ /a2a/message/send                      │
│ ├─ FastA2A Endpoint                    │
│ ├─ Message Processing                  │
│ └─ Researcher Profile Analysis         │
└────────────────────────────────────────┘
```

## API Specification

### FastA2A Request

```json
{
  "params": {
    "message": {
      "role": "user",
      "parts": [{"kind": "text", "text": "message"}],
      "message_id": "UUID",
      "context_id": "optional-UUID (for continuity)"
    }
  },
  "configuration": {
    "blocking": true,
    "accepted_output_modes": ["text/plain", "application/json"]
  }
}
```

### FastA2A Response

```json
{
  "result": {
    "message": {
      "role": "assistant",
      "parts": [{"kind": "text", "text": "response"}],
      "message_id": "UUID",
      "context_id": "UUID (stored for next message)"
    }
  }
}
```

## Troubleshooting

### "Connection failed" error

1. Verify Agent Zero is running: `a0 serve --port 5000`
2. Check bearer token is valid
3. Ensure Agent Zero host is correctly configured in Settings
4. Check browser console for more details (F12)

### Extension won't load

1. Verify you selected the `dist/` folder, not the project root
2. Check for TypeScript errors: `npm run type-check`
3. Rebuild: `npm run build`
4. Reload the extension (toggle off/on in extensions page)

### Context not persisting

1. Check if chrome.storage.sync is working (settings should persist)
2. Verify bearer token is saved correctly
3. Check browser storage (F12 → Application → Storage)

### Performance issues

1. Analysis can take 5-10 seconds depending on page size
2. Large pages (>50KB) are truncated to manage bandwidth
3. Agent Zero processing time varies by system load

## Security

- ✅ Bearer token stored encrypted in chrome.storage.sync
- ✅ Token never logged or exposed in Network tab
- ✅ All communication over HTTPS (in production)
- ✅ CORS restricted to chrome-extension:// origins
- ✅ No local code execution beyond browser capabilities

## Permissions

- `activeTab`: Get current tab information
- `scripting`: Run content scripts to capture page snapshot
- `webNavigation`: Track navigation events
- `storage`: Store configuration and token
- `sidePanel`: Create and manage side panel UI

## License

MIT

## Support

For issues or feature requests, see the build plan documentation:
- `/a0/usr/projects/a0_browserassistant/CHROME_EXTENSION_BUILD_PLAN_DIRECT_AGENTZERO.md`
