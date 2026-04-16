# Chrome DevTools Protocol (CDP) Event System Research

## Area 1: CDP Event Format and Event vs Response Differences

### Protocol Foundation

CDP is based on JSON-RPC 2.0 but strips the redundant `"jsonrpc": "2.0"` field to keep the structure lightweight. Both commands and events are serialized JSON objects of a fixed structure.

**Source**: https://supercodepower.com/en/chrome-devtools-protocol
**Source**: https://chromedevtools.github.io/devtools-protocol/

### Message Type Discrimination

Messages are distinguished by their structure:

| Message Type | Has `id` | Has `method` | Has `result` | Has `error` | Has `params` |
|---|---|---|---|---|---|
| Command Request | Yes | Yes | No | No | Optional |
| Success Response | Yes | No | Yes | No | No |
| Error Response | Yes | No | No | Yes | No |
| Event Notification | No | Yes | No | No | Yes |

**Source**: https://deepwiki.com/cdpdriver/kdriver/7.3-cdp-protocol-layer-and-message-types

### 1. Command Request Format (Client -> Browser)

Contains `id` (unique request identifier), `method` (CDP method name), and optional `params`.

```json
{
  "id": 123,
  "method": "Page.navigate",
  "params": {
    "url": "https://example.com"
  }
}
```

Every command sent over CDP must have a unique `id` parameter. Message responses will be delivered over WebSocket and will have the same `id`. Incoming WebSocket messages without `id` parameter are protocol events.

**Source**: https://github.com/aslushnikov/getting-started-with-cdp/blob/master/README.md

### 2. Success Response Format (Browser -> Client)

Contains `id` (matching the request ID) and `result` object. Does NOT contain `method`.

```json
{
  "id": 123,
  "result": {
    "frameId": "main",
    "loaderId": "123"
  }
}
```

Simple success response with empty result:

```json
{
  "id": 1,
  "result": {}
}
```

### 3. Error Response Format (Browser -> Client)

Follows JSON-RPC 2.0 error structure. Contains `id` and `error` object with `code`, `message`, and optional `data` fields.

```json
{
  "id": 16,
  "error": {
    "code": -32601,
    "message": "'Inspector.enable' wasn't found"
  }
}
```

Error from a session-scoped command (puppeteer issue #13251):

```json
{
  "id": 5,
  "sessionId": "pageTargetSessionId",
  "method": "Target.attachToTarget",
  "error": {
    "message": "{\"code\":-32000,\"message\":\"Not allowed\"}"
  }
}
```

**Source**: https://groups.google.com/g/v8-users/c/L8rq6zbviHg
**Source**: https://github.com/puppeteer/puppeteer/issues/13251

### 4. Event Notification Format (Browser -> Client)

Events have `method` and `params` but do NOT have `id`. The absence of `id` is the key discriminator from responses.

```json
{
  "method": "Page.loadEventFired",
  "params": {
    "timestamp": 1234567890
  }
}
```

```json
{
  "method": "Inspector.detached",
  "params": {
    "reason": "replaced_with_devtools"
  }
}
```

```json
{
  "method": "Target.targetCreated",
  "params": {
    "targetInfo": {
      "targetId": "abc123",
      "type": "page",
      "title": "Example",
      "url": "https://example.com",
      "attached": false
    }
  }
}
```

**Source**: https://chromedevtools.github.io/devtools-protocol/
**Source**: https://github.com/aslushnikov/getting-started-with-cdp/blob/master/README.md

### Role of `method` and `params` in Events

- **`method`** (string): Identifies the event type in `Domain.eventName` format (e.g., `Network.requestWillBeSent`, `Runtime.consoleAPICalled`, `Page.loadEventFired`). This is how clients subscribe to and distinguish different events.
- **`params`** (object): Contains the event-specific data. Each event type has a defined params structure in the protocol specification. For example, `Network.requestWillBeSent` params include `requestId`, `request`, `timestamp`, etc.

### JSON-RPC 2.0 Standard Error Codes

CDP follows these error code ranges from JSON-RPC 2.0:

| Code | Meaning |
|---|---|
| -32700 | Parse error - Invalid JSON received |
| -32600 | Invalid Request - Not a valid Request object |
| -32601 | Method not found - Method does not exist/is not available |
| -32602 | Invalid params - Invalid method parameter(s) |
| -32603 | Internal error - Internal JSON-RPC error |
| -32000 to -32099 | Server error - Implementation-defined server errors |

**Source**: https://www.jsonrpc.org/specification

### CDP-Specific Notes

- CDP omits the `"jsonrpc": "2.0"` field from all messages (unlike standard JSON-RPC 2.0)
- Message order is important in CDP
- Clients must provide unique `id` for commands inside a session, but different sessions may use the same ids
- Binary data (images, network request contents) are mapped to base64-encoded strings in JSON

---

## Area 5: CDP sessionId, Event Multiplexing, Flatten Session, Auto-Attach

### Overview: Single WebSocket, Multiple Sessions

A single WebSocket connection to the browser endpoint implicitly creates a root browser session. Child sessions (such as page sessions) are created from within the browser session using `Target.attachToTarget`. All sessions are multiplexed over the same WebSocket connection.

**Source**: https://github.com/aslushnikov/getting-started-with-cdp/blob/master/README.md

### sessionId in Event Messages (Flatten Mode)

In flatten mode (`flatten: true`), the `sessionId` is included directly in each CDP message as a top-level field alongside `id`, `method`, and `params`. For the root browser session, `sessionId` is omitted.

#### Event with sessionId (child session):

```json
{
  "method": "Network.requestWillBeSent",
  "params": {
    "requestId": "1001",
    "request": { "url": "https://example.com" }
  },
  "sessionId": "BC34555752DB5344363E505E6D7C5C"
}
```

#### Event without sessionId (root browser session):

```json
{
  "method": "Target.targetCreated",
  "params": {
    "targetInfo": { "targetId": "abc123", "type": "page" }
  }
}
```

#### Command with sessionId (flatten mode):

```json
{
  "id": 5,
  "method": "Network.enable",
  "sessionId": "BC34555752DB5344363E505E6D7C5C",
  "params": {}
}
```

**IMPORTANT**: In flatten mode, `sessionId` is a top-level field sibling to `id`, NOT nested inside `params`. This was a common mistake:

Wrong (sessionId inside params):
```json
{
  "id": 5,
  "method": "Network.enable",
  "params": {"sessionId": "BC34555752DB5344363E505E6D7C5C"}
}
```

Correct (sessionId as top-level):
```json
{
  "id": 5,
  "method": "Network.enable",
  "sessionId": "BC34555752DB5344363E505E6D7C5C",
  "params": {}
}
```

**Source**: https://stackoverflow.com/questions/65118976/target-sendmessagetotarget-is-deprecated-how-do-i-use-the-flattened-style-of-t
**Source**: https://deepwiki.com/aslushnikov/getting-started-with-cdp/2.2-targets-and-sessions

### Target.attachToTarget Command

Attaches to a target with a given id. Returns a `sessionId` used for all subsequent interactions.

**Parameters:**
- `targetId` (TargetID): The target to attach to
- `flatten` (boolean): Enables "flat" access to the session via specifying sessionId attribute in commands

**Request:**
```json
{
  "id": 1,
  "method": "Target.attachToTarget",
  "params": {
    "targetId": "F054E949597158BF152714D31B7D2DBD",
    "flatten": true
  }
}
```

**Response:**
```json
{
  "id": 1,
  "result": {
    "sessionId": "F9F2CDE0A1B2345678901234567890AB"
  }
}
```

**Source**: https://chromedevtools.github.io/devtools-protocol/tot/Target/
**Source**: https://stackoverflow.com/questions/78240333/chrome-selenium-cdp-bidi-api-next-commands-sended-to-target-session-have-no-ef

From puppeteer debug logs (issue #13251):
```
puppeteer:protocol:SEND ►: {"method":"Target.attachToTarget","params":{"targetId":"pageTargetId","flatten":true},"id":5}
```

**Source**: https://github.com/puppeteer/puppeteer/issues/13251

### Flatten Mode vs Non-Flatten Mode

#### Flatten Mode (Current/Preferred)

- `sessionId` is included as a top-level field in each CDP message
- All messages for all sessions flow over the same WebSocket connection
- Session routing is done by matching `sessionId` in each message
- Simpler, more direct message routing
- This mode will become the default (crbug.com/991325)

Flatten mode message flow:
```
Client -> Browser:  {"id":5, "method":"Page.navigate", "sessionId":"SID123", "params":{...}}
Browser -> Client:  {"id":5, "result":{...}, "sessionId":"SID123"}
Browser -> Client:  {"method":"Page.loadEventFired", "params":{...}, "sessionId":"SID123"}
```

#### Non-Flatten Mode (Legacy/Deprecated)

- Messages to/from sessions are wrapped inside `Target.sendMessageToTarget` / `Target.receivedMessageFromTarget`
- The inner message is serialized as a **string** inside the `message` parameter
- Uses a separate nested connection mechanism
- This mode is being deprecated and will eventually be removed

**Target.sendMessageToTarget** (Deprecated command):
- Parameters: `message` (string), `sessionId` (SessionID), `targetId` (TargetID, deprecated)
- Sends a protocol message over a session with a given id

**Target.receivedMessageFromTarget** (Deprecated event):
- Parameters: `sessionId` (SessionID), `message` (string), `targetId` (TargetID, deprecated)
- Notifies about a new protocol message received from the session

Non-flatten mode message flow (conceptual):
```
Client -> Browser (sending command to session):
{
  "id": 5,
  "method": "Target.sendMessageToTarget",
  "params": {
    "message": "{\"id\":1, \"method\":\"Page.navigate\", \"params\":{\"url\":\"https://example.com\"}}",
    "sessionId": "SID123"
  }
}

Browser -> Client (receiving event from session):
{
  "method": "Target.receivedMessageFromTarget",
  "params": {
    "sessionId": "SID123",
    "message": "{\"method\":\"Page.loadEventFired\", \"params\":{\"timestamp\":1234567890}}"
  }
}
```

Key difference: In non-flatten mode, the inner CDP message is serialized as a **JSON string** inside the `message` field, requiring double parsing. In flatten mode, all fields are at the top level of a single JSON object.

**Source**: https://chromedevtools.github.io/devtools-protocol/tot/Target/
**Source**: https://deepwiki.com/aslushnikov/getting-started-with-cdp/3.4-managing-sessions
**Source**: https://stackoverflow.com/questions/65118976/target-sendmessagetotarget-is-deprecated-how-do-i-use-the-flattened-style-of-t

### Target.attachedToTarget Event

Issued when attached to a target because of auto-attach or the `attachToTarget` command.

**Parameters:**
- `sessionId` (SessionID): Identifier assigned to the session used to send/receive messages
- `targetInfo` (TargetInfo): Information about the target
- `waitingForDebugger` (boolean): Whether the target is waiting for debugger

```json
{
  "method": "Target.attachedToTarget",
  "params": {
    "sessionId": "F9F2CDE0A1B2345678901234567890AB",
    "targetInfo": {
      "targetId": "abc123",
      "type": "iframe",
      "title": "Embedded Frame",
      "url": "https://embed.example.com",
      "attached": true
    },
    "waitingForDebugger": false
  }
}
```

**Source**: https://chromedevtools.github.io/devtools-protocol/tot/Target/

### Target.detachedFromTarget Event

Issued when detached from a target. Can be issued multiple times per target if multiple sessions were attached.

**Parameters:**
- `sessionId` (SessionID): The session that was detached
- `targetId` (TargetID): Deprecated

```json
{
  "method": "Target.detachedFromTarget",
  "params": {
    "sessionId": "F9F2CDE0A1B2345678901234567890AB",
    "targetId": "abc123"
  }
}
```

### Target.setAutoAttach Command

Controls whether to automatically attach to new targets that are directly related to the current one (iframes, workers).

**Parameters:**
- `autoAttach` (boolean): Whether to auto-attach to related targets
- `waitForDebuggerOnStart` (boolean): Whether to pause new targets when attaching
- `flatten` (boolean): Whether to enable flat session access
- `filter` (TargetFilter, Experimental): Only attach targets matching the filter

**Request:**
```json
{
  "id": 2,
  "method": "Target.setAutoAttach",
  "params": {
    "autoAttach": true,
    "waitForDebuggerOnStart": true,
    "flatten": true
  }
}
```

**Response:**
```json
{
  "id": 2,
  "result": {}
}
```

Important: `setAutoAttach` only attaches to frames the target is immediately aware of (immediate children). It is NOT recursive. For a cross-origin frame hierarchy A -> B -> C, calling `setAutoAttach` on A attaches to B, but you must also call `setAutoAttach` on B to attach to C.

**Source**: https://developer.chrome.com/docs/extensions/reference/api/debugger
**Source**: https://chromedevtools.github.io/devtools-protocol/tot/Target/

From puppeteer usage (PR #6863):
```javascript
await session.send('Target.setAutoAttach', {
  autoAttach: true,
  flatten: true,
  waitForDebuggerOnStart: true,
});
```

**Source**: https://github.com/puppeteer/puppeteer/pull/6863

### How Events from Different Sessions Are Distinguished

In flatten mode, each incoming message carries a `sessionId` field. The client uses this to route the message to the correct session handler.

1. Messages **with** `sessionId` -> routed to the corresponding `CDPSession` handler
2. Messages **without** `sessionId` -> handled at the root Connection level

### Puppeteer Connection.ts Implementation

The `Connection` class in Puppeteer handles flatten session routing:

```typescript
export class Connection extends EventEmitter<CDPSessionEvents> {
  #sessions = new Map<string, CdpCDPSession>();
  #callbacks: CallbackRegistry;
  // ...
}
```

Message routing logic:

```typescript
// If message has sessionId, route to the corresponding session
if (object.sessionId) {
  const session = this.#sessions.get(object.sessionId);
  if (session) {
    session.onMessage(object);
  }
}
```

For messages without sessionId:
- If message has `id` -> resolve/reject the pending callback (response)
- If message has `method` but no `id` -> emit as event: `this.emit(object.method, object.params)`

Special session management events intercepted at Connection level:
- `Target.attachedToTarget` -> creates new `CdpCDPSession` and adds to `#sessions` map
- `Target.detachedFromTarget` -> destroys session and removes from `#sessions` map

The `_createSession` method sends `Target.attachToTarget` with `flatten: true`:
```typescript
const result = await this.send('Target.attachToTarget', {
  targetId,
  flatten: true,
});
// result.sessionId is used to create the CdpCDPSession
```

**Source**: https://github.com/puppeteer/puppeteer/blob/main/packages/puppeteer-core/src/cdp/Connection.ts

### Playwright CDP Session Handling

Playwright uses `CRConnection` and `CRSession` classes:

- `CRConnection` manages the WebSocket connection and routes incoming messages to appropriate sessions
- `CRSession` maintains its own event listeners and command queue
- When `Target.attachedToTarget` CDP event is received, Playwright creates a new `CRPage` for page targets
- Separate `FrameSession` instances for different frames (OOPIFs get their own `FrameSession` with distinct CDP client connections)
- `CRBrowser` handles connection establishment including configuring automatic target attachment

**Source**: https://deepwiki.com/cloudflare/playwright/4.2-chromium-integration

### Chrome Extension debugger API (Chrome 125+)

Starting in Chrome 125, the `chrome.debugger` API supports flat sessions:

```javascript
// Enable auto-attach with flatten mode
await chrome.debugger.sendCommand({ tabId }, "Target.setAutoAttach", {
  autoAttach: true,
  waitForDebuggerOnStart: false,
  flatten: true,
  filter: [{ type: "iframe", exclude: false }]
});

// Handle attachedToTarget event to get child session
chrome.debugger.onEvent.addListener((source, method, params) => {
  if (method === "Target.attachedToTarget") {
    // source identifies the parent session
    // Construct new identifier for child session
    const session = { ...source, sessionId: params.sessionId };
    // Send commands to child session
    await chrome.debugger.sendCommand(session, "Runtime.enable");
  }
});
```

When `sessionId` is specified in `chrome.debugger.sendCommand`, the command targets the child protocol session within the root debuggee session.

**Source**: https://developer.chrome.com/docs/extensions/reference/api/debugger

### Key URLs and References

- Official CDP Spec: https://chromedevtools.github.io/devtools-protocol/
- Target Domain: https://chromedevtools.github.io/devtools-protocol/tot/Target/
- Getting Started with CDP: https://github.com/aslushnikov/getting-started-with-cdp
- JSON-RPC 2.0 Spec: https://www.jsonrpc.org/specification
- Flatten mode crbug: https://crbug.com/991325
- Puppeteer Connection.ts: https://github.com/puppeteer/puppeteer/blob/main/packages/puppeteer-core/src/cdp/Connection.ts
- Puppeteer CDPSession: https://pptr.dev/api/puppeteer.cdpsession
- Playwright CDPSession: https://playwright.dev/docs/api/class-cdpsession
- Chrome Debugger API: https://developer.chrome.com/docs/extensions/reference/api/debugger
- DeepWiki Targets and Sessions: https://deepwiki.com/aslushnikov/getting-started-with-cdp/2.2-targets-and-sessions
- DeepWiki Managing Sessions: https://deepwiki.com/aslushnikov/getting-started-with-cdp/3.4-managing-sessions
- CDP Message Types: https://deepwiki.com/cdpdriver/kdriver/7.3-cdp-protocol-layer-and-message-types
- PyCDP Target: https://py-cdp.readthedocs.io/en/latest/api/target.html

---

## Area 2: Domain.enable Commands and Parameters

### Overview

Each CDP domain that generates events typically requires an explicit `enable` command before events will be delivered. The `enable` command activates the domain's event instrumentation in the Chromium backend. Without calling `enable`, no events from that domain are emitted to the client.

**Source**: https://chromium.googlesource.com/chromium/src/+/master/third_party/blink/public/devtools_protocol/

### Page.enable

Enables page domain notifications. No parameters.

**Request:**
```json
{
  "id": 1,
  "method": "Page.enable"
}
```

**Response:**
```json
{
  "id": 1,
  "result": {}
}
```

**Events enabled after Page.enable:**
- `Page.domContentEventFired`
- `Page.fileChooserOpened`
- `Page.frameAttached`
- `Page.frameDetached`
- `Page.frameNavigated`
- `Page.interstitialHidden`
- `Page.interstitialShown`
- `Page.javascriptDialogClosed`
- `Page.loadEventFired`
- `Page.frameStoppedLoading` (Experimental)
- `Page.frameSubtreeWillBeDetached` (Experimental)
- `Page.navigatedWithinDocument` (Experimental)
- `Page.screencastFrame` (Experimental)
- `Page.screencastVisibilityChanged` (Experimental)
- `Page.downloadProgress` (Experimental/Deprecated)
- `Page.downloadWillBegin` (Experimental/Deprecated)

**Source**: https://chromedevtools.github.io/devtools-protocol/tot/Page/

### Network.enable

Enables network tracking. Network events will now be delivered to the client. Has optional parameters for buffer sizes.

**Parameters:**
| Parameter | Type | Required | Description |
|---|---|---|---|
| `maxResourceBufferSize` | integer | No | Buffer size in bytes to use when preserving network payloads (XHRs, etc). This is the maximum number of bytes that will be collected per single resource. |
| `maxPostDataSize` | integer | No | Longest post body size (in bytes) that would be included in requestWillBeSent notification. |
| `reportDirectSocketTraffic` | boolean | No | (Experimental) Whether to report direct socket traffic. Defaults to false. |
| `enableDurableMessages` | boolean | No | (Experimental) Whether to enable durable message storage. If enabled, network payload data survives cross-process navigation. |

**Request (with all parameters):**
```json
{
  "id": 2,
  "method": "Network.enable",
  "params": {
    "maxResourceBufferSize": 10485760,
    "maxPostDataSize": 65536,
    "reportDirectSocketTraffic": false,
    "enableDurableMessages": true
  }
}
```

**Request (minimal, no parameters):**
```json
{
  "id": 2,
  "method": "Network.enable"
}
```

**Response:**
```json
{
  "id": 2,
  "result": {}
}
```

**Note on maxTotalBufferSize**: This parameter is NOT a direct parameter of `Network.enable` in the current spec. It is referenced in the description of `enableDurableMessages` and is a parameter of the separate `Network.configureDurableMessages` method. When `enableDurableMessages` is true, `maxTotalBufferSize` can be configured via `Network.configureDurableMessages`.

**Network.configureDurableMessages** (Experimental):
```json
{
  "id": 3,
  "method": "Network.configureDurableMessages",
  "params": {
    "maxTotalBufferSize": 10485760,
    "maxResourceBufferSize": 5242880
  }
}
```

**Events enabled after Network.enable:**
- `Network.dataReceived`
- `Network.eventSourceMessageReceived`
- `Network.loadingFailed`
- `Network.loadingFinished`
- `Network.requestServedFromCache`
- `Network.requestWillBeSent`
- `Network.responseReceived`
- `Network.webSocketClosed`
- `Network.webSocketCreated`
- `Network.resourceChangedPriority` (Experimental)
- `Network.responseReceivedEarlyHints` (Experimental)
- `Network.deviceBoundSessionsAdded` (Experimental)
- `Network.directTCPSocketAborted` (Experimental)
- `Network.deviceBoundSessionEventOccurred` (Experimental)
- `Network.directUDPSocketLeftMulticastGroup` (Experimental)
- `Network.directUDPSocketOpened` (Experimental)
- `Network.policyUpdated` (Experimental)
- `Network.reportingApiEndpointsChangedForOrigin` (Experimental)
- `Network.reportingApiReportAdded` (Experimental)
- `Network.reportingApiReportUpdated` (Experimental)
- `Network.requestWillBeSentExtraInfo` (Experimental)
- `Network.responseReceivedExtraInfo` (Experimental)
- `Network.signedExchangeReceived` (Experimental)
- `Network.directUDPSocketJoinedMulticastGroup` (Experimental)

**Source**: https://chromedevtools.github.io/devtools-protocol/tot/Network/

### DOM.enable

Enables DOM agent. No parameters.

**Request:**
```json
{
  "id": 4,
  "method": "DOM.enable"
}
```

**Response:**
```json
{
  "id": 4,
  "result": {}
}
```

**Events enabled after DOM.enable:**
- `DOM.attributeModified`
- `DOM.attributeRemoved`
- `DOM.characterDataModified`
- `DOM.childNodeCountUpdated`
- `DOM.childNodeInserted`
- `DOM.childNodeRemoved`
- `DOM.documentUpdated`
- `DOM.setChildNodes`
- `DOM.adoptedStyleSheetsModified` (Experimental)
- `DOM.adRelatedStateUpdated` (Experimental)
- `DOM.affectedByStartingStylesFlagUpdated` (Experimental)
- `DOM.distributedNodesUpdated` (Experimental)
- `DOM.inlineStyleInvalidated` (Experimental)
- `DOM.pseudoElementAdded` (Experimental)
- `DOM.pseudoElementRemoved` (Experimental)
- `DOM.scrollableFlagUpdated` (Experimental)
- `DOM.shadowRootPopped` (Experimental)
- `DOM.shadowRootPushed` (Experimental)
- `DOM.topLayerElementsUpdated` (Experimental)

**Source**: https://chromedevtools.github.io/devtools-protocol/tot/DOM/

### Runtime.enable

Enables Runtime agent. No parameters. Fires `executionContextCreated` and `executionContextDestroyed` events for existing contexts upon enabling.

**Request:**
```json
{
  "id": 5,
  "method": "Runtime.enable"
}
```

**Response:**
```json
{
  "id": 5,
  "result": {}
}
```

**Events enabled after Runtime.enable:**
- `Runtime.consoleAPICalled`
- `Runtime.exceptionRevoked`
- `Runtime.exceptionThrown`
- `Runtime.executionContextCreated`
- `Runtime.executionContextDestroyed`
- `Runtime.executionContextsCleared`
- `Runtime.inspectRequested`
- `Runtime.bindingCalled` (Experimental)

**Important**: `Runtime.enable` triggers `executionContextCreated` events for all existing execution contexts as part of the enable response. This is the "previously buffered events" pattern described in the Chromium protocol documentation.

**Source**: https://chromedevtools.github.io/devtools-protocol/tot/Runtime/

### Target - No Target.enable (uses setDiscoverTargets)

The Target domain does NOT have a `Target.enable` command. Instead, it uses `Target.setDiscoverTargets` to control whether target discovery events are sent.

**Target.setDiscoverTargets:**

Controls whether to discover available targets and notify via `targetCreated`/`targetInfoChanged`/`targetDestroyed` events.

**Parameters:**
| Parameter | Type | Required | Description |
|---|---|---|---|
| `discover` | boolean | Yes | Whether to discover available targets |

**Request:**
```json
{
  "id": 6,
  "method": "Target.setDiscoverTargets",
  "params": {
    "discover": true
  }
}
```

**Response:**
```json
{
  "id": 6,
  "result": {}
}
```

**Events enabled after Target.setDiscoverTargets(discover: true):**
- `Target.targetCreated`
- `Target.targetInfoChanged`
- `Target.targetDestroyed`

**Source**: https://chromedevtools.github.io/devtools-protocol/tot/Target/

### CSS.enable

Enables the CSS agent. No parameters.

**Request:**
```json
{
  "id": 7,
  "method": "CSS.enable"
}
```

**Response:**
```json
{
  "id": 7,
  "result": {}
}
```

**Events enabled after CSS.enable:**
- `CSS.fontsUpdated`
- `CSS.mediaQueryResultChanged`
- `CSS.styleSheetAdded`
- `CSS.styleSheetChanged`
- `CSS.styleSheetRemoved`
- `CSS.computedStyleUpdated` (Experimental)

**Source**: https://chromedevtools.github.io/devtools-protocol/tot/CSS/

### DOMDebugger - NO enable command, NO events

The DOMDebugger domain does NOT have an enable command and does NOT generate any events. It is a command-only domain that sets breakpoints on DOM operations and events.

**Available methods (no enable needed):**
- `DOMDebugger.getEventListeners`
- `DOMDebugger.removeDOMBreakpoint`
- `DOMDebugger.removeEventListenerBreakpoint`
- `DOMDebugger.removeXHRBreakpoint`
- `DOMDebugger.setDOMBreakpoint`
- `DOMDebugger.setEventListenerBreakpoint`
- `DOMDebugger.setXHRBreakpoint`
- `DOMDebugger.setBreakOnCSPViolation` (Experimental)
- `DOMDebugger.removeInstrumentationBreakpoint` (Experimental/Deprecated)
- `DOMDebugger.setInstrumentationBreakpoint` (Experimental/Deprecated)

**Source**: https://chromedevtools.github.io/devtools-protocol/tot/DOMDebugger/

### Log.enable

Enables Log domain. No parameters.

**Request:**
```json
{
  "id": 8,
  "method": "Log.enable"
}
```

**Response:**
```json
{
  "id": 8,
  "result": {}
}
```

**Events enabled after Log.enable:**
- `Log.entryAdded`

**Source**: https://chromedevtools.github.io/devtools-protocol/tot/Log/

### Performance.enable

Enables Performance domain. Has one optional parameter.

**Parameters:**
| Parameter | Type | Required | Description |
|---|---|---|---|
| `timeDomain` | string | No | Time domain to use for collecting and reporting duration metrics. Allowed values: `timeTicks`, `threadTicks` |

**Request:**
```json
{
  "id": 9,
  "method": "Performance.enable",
  "params": {
    "timeDomain": "timeTicks"
  }
}
```

**Response:**
```json
{
  "id": 9,
  "result": {}
}
```

**Events enabled after Performance.enable:**
- `Performance.metrics`

**Source**: https://chromedevtools.github.io/devtools-protocol/tot/Performance/

### Security.enable

Enables Security domain. No parameters.

**Request:**
```json
{
  "id": 10,
  "method": "Security.enable"
}
```

**Response:**
```json
{
  "id": 10,
  "result": {}
}
```

**Events enabled after Security.enable:**
- `Security.certificateError` (Deprecated)
- `Security.securityStateChanged` (Deprecated)
- `Security.visibleSecurityStateChanged` (Experimental)

**Source**: https://chromedevtools.github.io/devtools-protocol/tot/Security/

### Summary Table: Domain.enable Commands

| Domain | enable Command | Parameters | Has Events |
|---|---|---|---|
| Page | `Page.enable` | None | Yes (16 events) |
| Network | `Network.enable` | maxResourceBufferSize, maxPostDataSize, reportDirectSocketTraffic (exp), enableDurableMessages (exp) | Yes (24 events) |
| DOM | `DOM.enable` | None | Yes (19 events) |
| Runtime | `Runtime.enable` | None | Yes (8 events) |
| Target | `Target.setDiscoverTargets` | discover (boolean) | Yes (3 events) |
| CSS | `CSS.enable` | None | Yes (6 events) |
| DOMDebugger | **No enable** | N/A | **No events** |
| Log | `Log.enable` | None | Yes (1 event) |
| Performance | `Performance.enable` | timeDomain (optional: "timeTicks"/"threadTicks") | Yes (1 event) |
| Security | `Security.enable` | None | Yes (3 events) |

---

## Area 3: CDP Event Filtering and Domain.enable Parameters

### Can CDP Events Be Filtered at the Subscription Level?

**No.** CDP does not provide a general-purpose event filtering mechanism at the subscription level. When a domain is enabled via its `enable` command, ALL events from that domain are delivered to the client. There is no way to subscribe to a subset of events within a domain.

Clients must implement their own filtering logic by inspecting the `method` field of incoming event messages and discarding events they are not interested in.

### Are There Filtering Parameters in Domain.enable Commands?

**Generally no.** Most `domain.enable` commands accept no parameters at all. The few exceptions are:

1. **Network.enable** - Has buffer size parameters (`maxResourceBufferSize`, `maxPostDataSize`), but these control **resource/data management**, NOT event filtering. They limit how much payload data is retained in memory, not which events are delivered.

2. **Performance.enable** - Has a `timeDomain` parameter, but this selects the **time measurement domain** for metrics, not which events to filter.

3. **Target.setAutoAttach** - Has a `filter` parameter (Experimental), but this filters **which targets to auto-attach to**, not which events to receive from those targets. See detailed analysis below.

There are NO `domain.enable` parameters that allow selecting specific event types within a domain.

### Target.setAutoAttach filter Parameter (TargetFilter)

The `Target.setAutoAttach` command accepts an **experimental** `filter` parameter of type `TargetFilter`. This is the only CDP command that accepts a filter parameter, but it filters **target attachment**, not event delivery.

**TargetFilter Type Definition:**

`TargetFilter` is an **array** of `FilterEntry` objects. Entries are matched sequentially against targets, and the first entry that matches determines if the target is included or not (depending on the `exclude` field).

**FilterEntry Fields:**
| Field | Type | Required | Description |
|---|---|---|---|
| `exclude` | boolean | No | If true, matching targets are excluded from the list |
| `type` | string | No | Target type to match. If not present, matches any type |

**Default filter** (if not specified):
```json
[
  {"type": "browser", "exclude": true},
  {"type": "tab", "exclude": true},
  {}
]
```

This default includes everything EXCEPT `browser` and `tab` type targets.

**Example: Filter to only iframe targets:**
```json
{
  "id": 11,
  "method": "Target.setAutoAttach",
  "params": {
    "autoAttach": true,
    "waitForDebuggerOnStart": true,
    "flatten": true,
    "filter": [
      {"type": "iframe", "exclude": false}
    ]
  }
}
```

**Example: Exclude worker targets but include everything else:**
```json
{
  "id": 12,
  "method": "Target.setAutoAttach",
  "params": {
    "autoAttach": true,
    "waitForDebuggerOnStart": false,
    "flatten": true,
    "filter": [
      {"type": "worker", "exclude": true},
      {}
    ]
  }
}
```

**Source**: https://chromedevtools.github.io/devtools-protocol/tot/Target/
**Source**: https://github.com/PavelFalta/DeepFlow/blob/main/node_modules/devtools-protocol/pdl/domains/Target.pdl
**Source**: https://developer.chrome.com/docs/extensions/reference/api/debugger

### Network.enable Buffer Parameters: Resource Management vs Event Filtering

The `Network.enable` buffer parameters are purely **resource management** mechanisms, NOT event filtering:

| Parameter | Purpose | Event Filtering? |
|---|---|---|
| `maxResourceBufferSize` | Limits how many bytes of payload data are retained per resource in the DevTools session | No - controls data retention, not event delivery |
| `maxPostDataSize` | Limits how many bytes of POST body data are included in `requestWillBeSent` events | Partially - truncates data within events, but events are still delivered |
| `maxTotalBufferSize` | (via `Network.configureDurableMessages`) Limits total buffer across all resources | No - controls memory usage |
| `enableDurableMessages` | Enables payload data to survive cross-process navigation | No - controls data persistence |

All network events are still delivered regardless of these buffer settings. The buffer parameters only affect how much data is retained/available when the client requests the full payload (e.g., via `Network.getResponseBody`).

### Are There Any Experimental or Proposed Event Filtering Mechanisms?

**No.** As of the current CDP specification, there are no experimental or proposed mechanisms for filtering events at the protocol level. The CDP design philosophy is that:

1. Events are all-or-nothing per domain (enable = all events, disable = no events)
2. Client-side filtering is the expected pattern
3. Target-level filtering (TargetFilter) only controls which targets to attach to, not which events to receive

**Source**: https://chromedevtools.github.io/devtools-protocol/

### CDP Commands That Accept Event-Specific Subscription Parameters

Only a few CDP commands have parameters that indirectly affect event behavior (none are true event-type filters):

| Command | Parameter | Effect on Events |
|---|---|---|
| `Performance.enable` | `timeDomain` | Selects time measurement domain for `Performance.metrics` events |
| `Network.enable` | `maxPostDataSize` | Truncates POST data in `requestWillBeSent` events |
| `Network.enable` | `enableDurableMessages` | Makes payload data survive navigation, affecting `Network.getResponseBody` availability |
| `Target.setAutoAttach` | `filter` | Filters which targets get auto-attached (indirectly affects which sessions events come from) |
| `Runtime.enable` | (none, but behavior) | Fires `executionContextCreated` for existing contexts upon enable |
| `Debugger.enable` | (none, but behavior) | Fires `Debugger.scriptParsed` for all existing scripts upon enable |
| `DOM.enable` | (none, but behavior) | Fires `DOM.setChildNodes` for the document upon enable |
| `Profiler.enable` | (none, but behavior) | May deliver previously collected profile data |

---

## Area 4: Disabled Domain Event Behavior

### What Happens with Events When a Domain is Disabled?

When a domain is disabled (via its `disable` command), **events from that domain are simply not generated** by the backend. They are not queued, buffered, or delayed. The backend stops sending event notifications entirely.

This is explicitly stated in the Chromium protocol documentation:

> "No events should be emitted by the backend before it was explicitly enabled by the client (typically, through domain's 'enable' command), or after the domain has been disabled."

**Source**: https://chromium.googlesource.com/chromium/src/+/master/third_party/blink/public/devtools_protocol/

### Are Events Queued While a Domain is Disabled?

**No.** Events are not queued or buffered while a domain is disabled. The backend instrumentation is de-activated, so the event-generation code paths are not even executed. When a domain is re-enabled, only events occurring after the enable call will be delivered.

### Are Events Generated (Just Not Delivered) While Disabled?

**No.** The Chromium implementation gates event generation at the source. The backend agents check the enabled state before performing any event-related work, including data collection. This means that when a domain is disabled:

1. The instrumentation hooks are not triggered (or are short-circuited)
2. No event data is collected
3. No event messages are constructed
4. No event messages are sent

This is an optimization - if the domain is disabled, the browser avoids the overhead of collecting data that would be discarded.

### What About Events In-Flight at the Moment of Domain.disable?

The Chromium documentation provides an important guarantee:

> "If a command invocation results in sending events (such as an `enable` command triggering buffered events), those events are guaranteed to be emitted before the method returns."

This implies a synchronous ordering guarantee for the `enable` command. However, for the `disable` command, there is no explicit documentation about in-flight events. The practical behavior is:

1. Events that were already dispatched (written to the WebSocket) before `disable` was processed will still be received by the client
2. No new events will be generated after the `disable` command is processed
3. There may be a brief race condition window where events generated just before the disable call are still in transit

### Pre-Enable Event Buffering (Select Domains)

Some domains buffer state before `enable` is called and deliver "previously buffered events" upon enable:

| Domain | Buffered Events on Enable |
|---|---|
| `Runtime.enable` | `executionContextCreated` for all existing execution contexts |
| `Debugger.enable` | `Debugger.scriptParsed` for all already-parsed scripts |
| `DOM.enable` | `DOM.setChildNodes` for the document structure |
| `Target.setDiscoverTargets` | `targetCreated` for all existing targets |
| `Log.enable` | `Log.entryAdded` for buffered log entries |

This is NOT the same as queuing events while disabled. The data represents existing state that was collected independently of the DevTools session, not events that occurred during a disabled period.

### Difference Between Domains in Disabled Behavior

The general rule (no events when disabled) applies consistently across all domains. However, there are differences in how domains handle the enable/disable state internally:

1. **Agent Registration Pattern**: Most agents register themselves with `InspectorInstrumentation` (or `instrumenting_agents_`) when enabled and unregister when disabled. This means the instrumentation hooks in the rendering pipeline skip the agent entirely when disabled.

2. **State Preservation**: Some domains preserve their internal state across disable/enable cycles. For example:
   - `DOM.enable` may retain the document node map
   - `Network.enable` resets its buffer state
   - `Debugger.enable` re-discovers scripts

3. **No-enable Domains**: Domains like `DOMDebugger` that have no `enable` command are always "active" in the sense that their commands work without prior enabling. However, they don't generate events either.

### Auto-Attached Sessions: Domain Enable Inheritance

When a parent session auto-attaches to a child target (via `Target.setAutoAttach`), the domain enable state is **NOT inherited** by the child session. Each session must independently enable the domains it needs.

This means:

1. If `Page.enable` is called on the parent browser session, child page sessions do NOT automatically have Page domain enabled
2. Each child session must receive its own `Page.enable` command
3. The `waitForDebuggerOnStart` parameter in `Target.setAutoAttach` allows the client to send enable commands to new targets before they execute any code
4. Puppeteer/Playwright handle this by sending `Runtime.enable` and other enable commands to each new session upon `Target.attachedToTarget`

Example flow from Puppeteer:
```javascript
// On receiving Target.attachedToTarget event:
const session = connection.session(sessionId);
await session.send('Runtime.enable');
await session.send('Page.enable');
await session.send('Network.enable');
// ... then Runtime.runIfWaitingForDebugger
```

**Source**: https://github.com/puppeteer/puppeteer/blob/main/packages/puppeteer-core/src/cdp/Connection.ts

### Chromium Source Code References

The domain enable gating mechanism is implemented in the Chromium inspector agents:

1. **InspectorNetworkAgent::Enable()** - Sets `enabled_` state and registers with `instrumenting_agents_`:
```cpp
void InspectorNetworkAgent::Enable() {
  if (!GetFrontend()) return;
  enabled_.Set(true);
  resources_data_->SetResourcesDataSizeLimits(
      total_buffer_size_.Get(), resource_buffer_size_.Get());
  instrumenting_agents_->AddInspectorNetworkAgent(this);
}
```

Source: https://source.chromium.org/chromium/chromium/src/+/main:third_party/blink/renderer/core/inspector/inspector_network_agent.cc

2. **InspectorPageAgent** - Uses `enabled_` state variable:
```cpp
enabled_(&agent_state_, /*default_value=*/false),
screencast_enabled_(&agent_state_, /*default_value=*/false),
lifecycle_events_enabled_(&agent_state_, /*default_value=*/false)
```

Source: https://github.com/chromium/chromium/blob/master/third_party/blink/renderer/core/inspector/inspector_page_agent.cc

3. **InspectorDOMAgent** - Uses `enabled_` state variable:
```cpp
enabled_(&agent_state_, /*default_value=*/false),
capture_node_stack_traces_(&agent_state_, /*default_value=*/false)
```

Source: https://github.com/chromium/chromium/blob/master/third_party/blink/renderer/core/inspector/inspector_dom_agent.cc

4. **InspectorInstrumentation** - The central instrumentation hub that checks if agents are registered before dispatching events. When an agent unregisters (on disable), the instrumentation skips it:
```
// Pattern: instrumenting_agents->GetInspectorXxxAgent()
// Returns nullptr if agent is not registered (i.e., domain is disabled)
// Instrumentation checks: if (auto* agent = instrumenting_agents->GetInspectorNetworkAgent())
//   agent->DidDoSomething(...);
```

Source: https://source.chromium.org/chromium/chromium/src/+/main:third_party/blink/renderer/core/inspector/

5. **Protocol Documentation** - Explicit rules about event emission:
```
No events should be emitted by the backend before it was explicitly enabled
by the client (typically, through domain's 'enable' command), or after the
domain has been disabled.
```

Source: https://chromium.googlesource.com/chromium/src/+/master/third_party/blink/public/devtools_protocol/

### Key URLs and References for Areas 2-4

- CDP Spec (Page): https://chromedevtools.github.io/devtools-protocol/tot/Page/
- CDP Spec (Network): https://chromedevtools.github.io/devtools-protocol/tot/Network/
- CDP Spec (DOM): https://chromedevtools.github.io/devtools-protocol/tot/DOM/
- CDP Spec (Runtime): https://chromedevtools.github.io/devtools-protocol/tot/Runtime/
- CDP Spec (Target): https://chromedevtools.github.io/devtools-protocol/tot/Target/
- CDP Spec (CSS): https://chromedevtools.github.io/devtools-protocol/tot/CSS/
- CDP Spec (DOMDebugger): https://chromedevtools.github.io/devtools-protocol/tot/DOMDebugger/
- CDP Spec (Log): https://chromedevtools.github.io/devtools-protocol/tot/Log/
- CDP Spec (Performance): https://chromedevtools.github.io/devtools-protocol/tot/Performance/
- CDP Spec (Security): https://chromedevtools.github.io/devtools-protocol/tot/Security/
- Chromium DevTools Protocol Docs: https://chromium.googlesource.com/chromium/src/+/master/third_party/blink/public/devtools_protocol/
- DevTools Frontend Protocol Docs: https://chromium.googlesource.com/devtools/devtools-frontend/+/main/docs/devtools-protocol.md
- Chromium Inspector Source: https://source.chromium.org/chromium/chromium/src/+/main:third_party/blink/renderer/core/inspector/
- InspectorNetworkAgent: https://source.chromium.org/chromium/chromium/src/+/main:third_party/blink/renderer/core/inspector/inspector_network_agent.cc
- InspectorPageAgent: https://github.com/chromium/chromium/blob/master/third_party/blink/renderer/core/inspector/inspector_page_agent.cc
- InspectorDOMAgent: https://github.com/chromium/chromium/blob/master/third_party/blink/renderer/core/inspector/inspector_dom_agent.cc
- Target PDL (TargetFilter): https://github.com/PavelFalta/DeepFlow/blob/main/node_modules/devtools-protocol/pdl/domains/Target.pdl
- Go cdproto/target (FilterEntry): https://pkg.go.dev/github.com/chromedp/cdproto/target
- Chrome Debugger API: https://developer.chrome.com/docs/extensions/reference/api/debugger
- Playwright Target Filter Issue: https://github.com/microsoft/playwright/issues/29832
- Puppeteer Connection.ts: https://github.com/puppeteer/puppeteer/blob/main/packages/puppeteer-core/src/cdp/Connection.ts
- Go cdproto/target: https://pkg.go.dev/github.com/chromedp/cdproto/target
