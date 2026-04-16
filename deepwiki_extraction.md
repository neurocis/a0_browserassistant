# DeepWiki CDP Technical Details Extraction

Comprehensive extraction of all technical details from 4 DeepWiki pages on Chrome DevTools Protocol.
Extracted: 2026-04-16

---

## Page 1: Commands, Responses, and Events

**Source URL:** https://deepwiki.com/aslushnikov/getting-started-with-cdp/2.1-commands-responses-and-events
**Repo:** https://github.com/aslushnikov/getting-started-with-cdp (commit 74448138)

### Overview

> "CDP is based on JSONRPC. All communication happens over a single WebSocket connection as JSON-encoded text frames. There are three distinct message types flowing over that connection:"

### Message Types Table

| Message type | Direction | Has `id`? | Has `method`? | Has `result`? |
|---|---|---|---|---|
| Command | Client → Chromium | ✅ | ✅ | ❌ |
| Response | Chromium → Client | ✅ | ❌ | ✅ |
| Event | Chromium → Client | ❌ | ✅ | ❌ |

> "The presence or absence of an `id` field is the primary discriminator between a response (has `id`) and an event (no `id`)."

**Source:** README.md 35-83

### Command Messages

> "A command is a JSON object sent from the client to Chromium. It must have three fields:"

| Field | Type | Required | Description |
|---|---|---|---|
| `id` | integer | ✅ | "Caller-assigned identifier. Must be unique among in-flight commands on the same session." |
| `method` | string | ✅ | "The protocol method name, in `Domain.methodName` format." |
| `params` | object | ❌ | "Method-specific parameters. Omit if the method takes none." |
| `sessionId` | string | ❌ | "Routes the command to a specific session. Omit to address the root browser session." |

**Example command (from wsclient.js 18-24):**

~~~json
{ "id": 1, "method": "Target.setDiscoverTargets", "params": { "discover": true } }
~~~

> "The `id` must be unique per session at any given moment, but can be reused once its response has been received. Different sessions have independent `id` namespaces — the same integer may be used simultaneously in two sessions."

This is demonstrated explicitly in sessions.js 153-160 where `id: 1` is reused inside a page session after already being used for a browser-level command.

**Sources:** README.md 35-36, README.md 80-84, README.md 167, wsclient.js 18-24, sessions.js 137-160

### Response Messages

> "When Chromium finishes executing a command, it sends back a response over the same WebSocket. A response has the same `id` as the command that triggered it, plus a `result` object (which may be empty `{}`)."

**Example response:**

~~~json
{ "id": 1, "result": {} }
~~~

> "Matching a response to its originating command is done by comparing `response.id === command.id`. The `SEND` helper in SEND.js 6-11 implements exactly this pattern: it registers a listener on every incoming message and resolves the promise when a message arrives whose `id` matches the outgoing command's `id`."

**Sources:** README.md 77-83, SEND.js 1-14

### Event Messages

> "Events are asynchronous notifications pushed by Chromium. They have **no** `id` field and always have a `method` field describing the event type, plus a `params` object."

**Example event:**

~~~json
{ "method": "Target.targetCreated", "params": { "targetInfo": { "targetId": "52CA0FEA...", "type": "page", ... } } }
~~~

> "Events can arrive at any time — before, after, or interleaved with responses to in-flight commands. However, the protocol does provide ordering guarantees within a domain (see next section)."

> "A raw WebSocket listener receives both responses and events in the same stream. The typical dispatch pattern, visible in SEND.js 6-11, is to check `response.id`: if it matches a pending command's `id`, it is a response; otherwise it is an event."

**Sources:** README.md 70-83, wsclient.js 15, SEND.js 6-11

### Message Flow Diagram

Message types and their fields over the WebSocket connection:

- **Command:** `{id, method, params, sessionId?}` — Client sends via `ws.send(JSON.stringify(...))`
- **Response:** `{id, result}` — Chromium sends back, received via `ws.on('message', ...)`
- **Event:** `{method, params}` — Chromium pushes asynchronously, received via `ws.on('message', ...)`

**Sources:** wsclient.js 15-24, SEND.js 1-14, README.md 35-83

### Id-Based Correlation

> "Note that in the third exchange, `id:1` is reused inside session `'aaa'` — it does not conflict with the earlier browser-level `id:1` because the two live in independent id spaces."

Correlation sequence:
1. `{id:1, method:'Target.getTargets'}` → `{id:1, result:{targetInfos:[...]}}`
2. Event interleaved: `{method:'Target.targetCreated', params:{...}}`
3. `{id:2, method:'Target.attachToTarget', params:{...}}` → `{id:2, result:{sessionId:'aaa'}}`
4. `{id:1, sessionId:'aaa', method:'Page.navigate', params:{...}}` → `{id:1, sessionId:'aaa', result:{frameId:'...'}}`

**Sources:** README.md 167, sessions.js 137-160

### Message Ordering Guarantees

> "CDP guarantees that events triggered *as a consequence* of a command are delivered **before** the response to that command."

Explicit documentation for `Target.setDiscoverTargets` (README.md 82-83):

> "Message order is important in CDP. In case of `Target.setDiscoverTargets`, it is (implicitly) guaranteed that all current targets will be reported before the response."

Observed output sequence from wsclient.js:
1. `Target.targetCreated` event (browser target)
2. `Target.targetCreated` event (page target)
3. Response `{id:1, result:{}}` for the `setDiscoverTargets` command

> "This ordering makes it safe for callers to accumulate events between sending a command and receiving its response, knowing the complete side-effect state is reflected by the time the response arrives."

**Sources:** README.md 70-84

### Dispatching in Code

The SEND.js dispatch pattern:
1. `ws.on('message', handler)` receives all messages
2. `JSON.parse(text)` parses the message
3. Check `response.id === command.id`?
   - **yes:** `resolve(response)` and `ws.removeListener('message', arguments.callee)`
   - **no:** ignore (or handle as event elsewhere)

> "The `arguments.callee` reference removes the listener after one matching response is received. Note that events whose `id` does not match are silently skipped by `SEND` — a separate, persistent `ws.on('message', ...)` listener is needed to handle events (as shown in wsclient.js 15)."

**Sources:** SEND.js 1-14, wsclient.js 15

### Summary Table

| Concept | Code symbol | Location |
|---|---|---|
| Sending a command | `ws.send(JSON.stringify({id, method, params}))` | wsclient.js 18-24 |
| Receiving all messages | `ws.on('message', msg => ...)` | wsclient.js 15 |
| Matching response to command | `response.id === command.id` | SEND.js 8 |
| Promise-wrapped send+receive | `SEND(ws, command)` | SEND.js 3-14 |
| Event: no `id`, has `method` | `Target.targetCreated`, `Animation.animationCreated` | README.md 75-76 |
| Session-scoped command | `{sessionId, id, method, params}` | sessions.js 154-160 |

---

## Page 2: Targets and Sessions

**Source URL:** https://deepwiki.com/aslushnikov/getting-started-with-cdp/2.2-targets-and-sessions
**Repo:** https://github.com/aslushnikov/getting-started-with-cdp (commit 74448138)

### What Is a Target?

> "A **Target** is any inspectable entity within Chromium. Each target has a `targetId`, a `type`, and associated metadata."

**Target Types:**

| Target Type | Description |
|---|---|
| `browser` | "The browser process itself. Always exists. One per browser instance." |
| `page` | "A browser tab or popup. The most common target type." |
| `service_worker` | "A registered service worker." |
| `shared_worker` | "A shared worker." |
| `other` | "Includes dedicated workers, OOPIFs, DevTools pages, etc." |

> "The full list of active targets can be retrieved with `Target.getTargets`. The output seen when running `Target.setDiscoverTargets` in `wsclient.js` shows a browser target and a page target emitted before the command response arrives (README.md 73-78)."

### What Is a Session?

> "A **Session** is a stateful protocol connection to a specific target. The WebSocket connection itself is an implicitly created session — the **root browser session** — which receives all commands that do not carry a `sessionId` field."

> "To interact with any other target (a page, worker, etc.), the client must call `Target.attachToTarget`. That command establishes a new session and returns a `sessionId` string. All subsequent commands directed at that target must include this `sessionId`."

**Session creation flow:**
1. WebSocket connects to `browser.wsEndpoint()` → Root Browser Session (no `sessionId` on commands)
2. `Target.attachToTarget {targetId, flatten: true}` → returns Page Session `sessionId`
3. Commands without `sessionId` (e.g. `Target.getTargets`) go to root browser session
4. Commands with `sessionId` (e.g. `Page.navigate`) go to page session

**Sources:** README.md 111-173, sessions.js 1-39

### Establishing a Session

The sequence in `sessions.js` demonstrates the full attach flow:

1. **Open WebSocket** to `browser.wsEndpoint()` — this becomes the root browser session (sessions.js 10-11)
2. **List targets** with `Target.getTargets` to find a `targetId` (sessions.js 14-18)
3. **Attach** with `Target.attachToTarget`, passing `targetId` and `flatten: true` (sessions.js 21-28)
4. **Use the `sessionId`** returned from the attach response in every subsequent command directed at that target (sessions.js 31-38)

**CDP method call sequence:**
1. `SEND: Target.getTargets {id:1}` → `{id:1, result: {targetInfos: [...]}}`
2. `SEND: Target.attachToTarget {id:2, targetId, flatten:true}` → `{id:2, result: {sessionId: 'aaa'}}`
3. `SEND: Page.navigate {id:1, sessionId:'aaa', url:'https://pptr.dev'}` → `{id:1, sessionId:'aaa', result: {...}}`

**Sources:** sessions.js 13-38, README.md 119-169

### The `flatten` Flag

> "`Target.attachToTarget` accepts a `flatten` boolean parameter. When `flatten: true`, the `sessionId` is included directly in each message as a top-level field alongside `id`, `method`, and `params`."

> "The non-flattened mode used a different multiplexing mechanism and is considered deprecated. The README explicitly states:"

> "the `"flatten"` flag is the preferred mode of operation; the non-flattened mode will be removed eventually."

(README.md 168)

> "Always pass `flatten: true` when calling `Target.attachToTarget`."

### The `sessionId` Field

> "Once a session is created, every command sent to that target must include `sessionId` as a top-level field in the message object:"

~~~json
{ sessionId, id, method, params }
~~~

> "The `sessionId` is absent for root browser session commands:"

~~~json
{ id, method, params }
~~~

> "Responses from Chromium carry the same `sessionId` they were sent with, so the client can route them back to the correct session handler."

> "**Command `id` values are independent between sessions.** Two different sessions can both use `id: 1` without conflict. This is demonstrated explicitly at sessions.js 33 with the comment `// Note that IDs are independent between sessions.`"

**sessionId field usage by session type:**

| Field | Root Browser Session | Other Sessions |
|---|---|---|
| `sessionId` | omitted | required |
| `id` | unique within session | unique within session |
| `method` | e.g. `Target.getTargets` | e.g. `Page.navigate` |
| `params` | optional | optional |

**Sources:** README.md 117-170, sessions.js 31-38

### Session-Scoped State and Available Domains

> "Some CDP commands set state that is stored per session, not globally. For example, `Runtime.enable` enables the Runtime domain's events only for the session that issued it."

> "Each session is initialized with a set of **domains** determined by the target type it is connected to. The mapping is defined in Chromium source (referenced in README.md 171)."

**Domains available per session type:**

| Session Type | Example Domains Available | Notable Domains Absent |
|---|---|---|
| Browser session | `Target`, `Browser`, `Storage` | `Page`, `Animation` |
| Page session | `Page`, `Runtime`, `Network`, `DOM`, `Animation` | — |
| Worker session | `Runtime`, `Log` | `Page`, `Network` |

> "Sending a command from a domain that is not available in a session will produce an error response."

**Sources:** README.md 171-173

### Session Hierarchy and Lifecycle

> "Sessions form a parent–child tree. The root browser session is always at the top. When the browser session is used to attach to a page target, the resulting page session is a **child** of the browser session."

> "**Closing a parent session closes all of its child sessions.** A session can be explicitly closed by calling `Target.detachFromTarget` with its `sessionId`. This will also recursively close any sessions that were created from within it."

**Session hierarchy:**
- Root Browser Session (implicit on WebSocket connect)
  - Page Session (Target.attachToTarget from Root)
  - Page Session (Target.attachToTarget from Root)
    - Worker Session (Target.setAutoAttach from PS1)
    - Worker Session (Target.setAutoAttach from PS1)

**Sources:** README.md 175-180

### Summary: Key CDP Methods for Target and Session Management

| Method | Direction | Purpose |
|---|---|---|
| `Target.getTargets` | command | "List all known targets with their `targetId` and `type`" |
| `Target.setDiscoverTargets` | command | "Subscribe to `Target.targetCreated` / `Target.targetDestroyed` events" |
| `Target.attachToTarget` | command | "Create a session to a target; returns `sessionId`" |
| `Target.detachFromTarget` | command | "Close a session and all its children" |
| `Target.targetCreated` | event | "A new target appeared" |
| `Target.targetDestroyed` | event | "A target was destroyed" |
| `Target.attachedToTarget` | event | "Emitted when auto-attach creates a new child session" |

**Sources:** README.md 70-83, README.md 111-180, sessions.js 1-39

---

## Page 3: Target Hierarchy and Auto-Attaching

**Source URL:** https://deepwiki.com/aslushnikov/getting-started-with-cdp/2.3-target-hierarchy-and-auto-attaching
**Repo:** https://github.com/aslushnikov/getting-started-with-cdp (commit 74448138)

### Overview

> "This page describes how CDP organizes targets into a three-level hierarchy, and how `Target.setAutoAttach` is used to discover and attach to sub-targets. It focuses on the structural rules that determine which session can manage which targets and why some targets can only be discovered through auto-attaching."

### The Three-Level Target Hierarchy

> "CDP targets are not a flat list. They are organized into a three-level hierarchy. Each level defines which targets are discoverable and manageable from that level's session."

**Hierarchy levels:**

- **Level 1 — Browser Session:** Manages top-level targets (page, browser, service_worker, shared_worker, OOPIF)
- **Level 2 — Page/OOPIF Session:** Manages sub-targets (dedicated_worker, service_worker associated with page, nested OOPIF)
- **Level 3 — Worker Session:** Manages nested workers within workers

**Sources:** jobsecurity.md 1-13, README.md 173-180

### Level 1 — Browser Session

> "When a client opens a WebSocket connection to a Chromium instance, a **root browser session** is implicitly created. This session receives all commands that have no `sessionId` field."

> "The `Target` domain on the browser session manages the top-level targets:"

| Target Type | Notes |
|---|---|
| `page` | Browser tabs |
| `browser` | The browser itself; always exists |
| `service_worker` | Top-level ServiceWorkers |
| `shared_worker` | SharedWorkers |
| `OOPIF` | Out-of-process iframes at the top level |

> "These targets can be enumerated using `Target.getTargets` and attached to using `Target.attachToTarget`. The example in sessions.js demonstrates this for a `page` target: it calls `Target.getTargets`, finds the page target, then calls `Target.attachToTarget` with `flatten: true` to obtain a `sessionId` for a new page session."

**Sources:** README.md 111-180, jobsecurity.md 4

### Level 2 — Page and OOPIF Sessions

> "A page session is created by calling `Target.attachToTarget` on a browser session, targeting a `page` target. The resulting session has access to page-specific domains (`Page`, `Runtime`, `Network`, `Animation`, etc.) that are not available in a browser session."

> "The `Target` domain on a page session (or OOPIF session) manages a different set of sub-targets:"

| Sub-Target Type | Notes |
|---|---|
| `dedicated_worker` | Workers spawned by this page |
| `service_worker` | ServiceWorkers associated with this specific page |
| Nested OOPIF | Cross-origin iframes within this page |

> "These sub-targets are **not visible** from the browser session's `Target` domain. The only way to reach them is through the page session, using `Target.setAutoAttach`."

**Sources:** jobsecurity.md 5, README.md 171-174

### Level 3 — Worker Sessions

> "A worker session is created by attaching to a `dedicated_worker` (or similar) sub-target discovered through a page session. The `Target` domain on a worker session manages its own nested workers."

**Sources:** jobsecurity.md 6

### Target.setAutoAttach

> "`Target.setAutoAttach` is the mechanism used to discover and attach to sub-targets at Levels 2 and 3. It is called on an existing session and causes CDP to emit `Target.attachedToTarget` events for any sub-targets that come into existence (or already exist) within that session's scope."

**Auto-attach flow diagram (from page):**
1. `Target.attachToTarget {targetId: pageId, flatten: true}` → `result: {sessionId: 'aaa'}`
2. `Target.setAutoAttach {autoAttach: true, waitForDebuggerOnStart: false, flatten: true}` (on page session 'aaa')
3. When a DedicatedWorker spawns: event `Target.attachedToTarget {sessionId: 'bbb', targetInfo: {type: 'worker'}}`
4. `Runtime.enable (sessionId: 'bbb')` → `result: {}`

Note: The `waitForDebuggerOnStart` parameter is shown in the auto-attach flow as `false` in the diagram. When set to `true`, it causes the target to pause waiting for a debugger before executing. The `flatten` parameter in `setAutoAttach` ensures child sessions also use the flatten protocol.

**Sources:** jobsecurity.md 8, README.md 175-180

### Why Auto-Attaching Is Required

> "Two important discovery problems cannot be solved using `Target.getTargets` alone:"

**1. DedicatedWorkers are invisible without auto-attach:**

> "`Target.getTargets` on the browser session only returns top-level targets. `DedicatedWorker` targets are sub-targets of a page and are never listed in a top-level `Target.getTargets` response. The **only** way to discover a DedicatedWorker is by calling `Target.setAutoAttach` on the page session that owns it."

**2. ServiceWorker-to-page association:**

> "A ServiceWorker may appear in the browser-session-level target list (as `type: "service_worker"`), but there is no field in its `targetInfo` that explicitly names which page it belongs to. Calling `Target.setAutoAttach` on a specific page session and receiving a `Target.attachedToTarget` event for a ServiceWorker is the authoritative way to establish that relationship."

**Discovery capabilities comparison:**

| Discovery Problem | `Target.getTargets` on browser session | `Target.setAutoAttach` on page session |
|---|---|---|
| Enumerate page targets | ✅ | — |
| Enumerate top-level ServiceWorkers | ✅ | — |
| Discover DedicatedWorkers | ❌ | ✅ |
| Relate ServiceWorker to a page | ❌ | ✅ |
| Discover nested OOPIFs of a page | ❌ | ✅ |

**Sources:** jobsecurity.md 10-13

### Session Ownership and Closure

> "Sessions form a tree. A session created from within a parent session is a **child** of that parent. When a parent session is closed (e.g., via `Target.detachFromTarget`), all of its child sessions are closed automatically."

> "This means:"
- Closing the root browser session terminates all page, worker, and OOPIF sessions.
- Closing a page session terminates all worker and nested OOPIF sessions that were auto-attached through it.

**Session ownership tree:**
- WebSocket `browser.wsEndpoint()`
  - Root Browser Session (no `sessionId` field)
    - Page Session (`sessionId` from `Target.attachToTarget`)
    - Page Session (another tab)
      - Worker Session (`sessionId` from `Target.attachedToTarget`)
      - OOPIF Session (`sessionId` from `Target.attachedToTarget`)

> "Closing PS1 also closes WS1 and OOPIF1"

**Sources:** README.md 177-180, jobsecurity.md 1-13

### Key CDP Methods and Events Reference

| Method / Event | Called On | Purpose |
|---|---|---|
| `Target.getTargets` | Browser session | List top-level targets |
| `Target.attachToTarget` | Browser or page session | Create a child session for a target |
| `Target.setAutoAttach` | Any session | Enable automatic attachment to sub-targets |
| `Target.attachedToTarget` | Event on the session that called `setAutoAttach` | "Delivers `sessionId` and `targetInfo` for each newly attached sub-target" |
| `Target.detachFromTarget` | Parent session | Close a child session and all its descendants |
| `Target.setDiscoverTargets` | Browser session | "Emit `Target.targetCreated` events for existing and future top-level targets" |

**Sources:** README.md 111-180, jobsecurity.md 8

---

## Page 4: Using Puppeteer's CDPSession

**Source URL:** https://deepwiki.com/aslushnikov/getting-started-with-cdp/3.5-using-puppeteer's-cdpsession
**Repo:** https://github.com/aslushnikov/getting-started-with-cdp (commit 74448138)

### Overview

> "This page covers `cdpsession.js`, which demonstrates how to use Puppeteer's `CDPSession` API to send raw CDP commands and listen to CDP events without managing WebSocket framing, message IDs, or session routing by hand. This is Layer 2 in the abstraction hierarchy described in Abstraction Layers."

### What the Script Does

`cdpsession.js` performs the following steps in sequence:

1. Launch a browser and open a page via the standard Puppeteer API.
2. Obtain a `CDPSession` attached to that page's target.
3. Enable the `Animation` CDP domain on the session.
4. Register a persistent event listener for `Animation.animationCreated`.
5. Set the animation playback rate to `2` via `Animation.setPlaybackRate`.
6. Navigate to a URL, which triggers animations and fires the registered event.

**Script entry point:** cdpsession.js 1-21

### Step-by-Step Walkthrough

#### 1. Launch and Open a Page (cdpsession.js 5-6)

~~~javascript
puppeteer.launch({headless: false})
browser.newPage()
~~~

> "These are standard Puppeteer high-level API calls. `headless: false` opens a visible browser window so you can observe the animation speed effect. This produces a `page` object, which is Puppeteer's high-level abstraction over a browser tab."

#### 2. Create a CDPSession (cdpsession.js 10)

~~~javascript
page.target().createCDPSession()
~~~

- `page.target()` "returns the `Target` object that backs the page."
- `.createCDPSession()` "sends `Target.attachToTarget` internally and returns a `CDPSession` bound to that page's target."

> "The caller never sees a `sessionId` string or constructs a raw attach command. Puppeteer manages both the session establishment and message routing internally."

#### 3. Enable a CDP Domain (cdpsession.js 11)

~~~javascript
session.send('Animation.enable')
~~~

> "`session.send(method, params?)` sends a CDP command to the session's target and returns a `Promise` that resolves with the response result. The `id` field is generated and tracked internally."

> "`Animation.enable` activates the Animation domain on the page session, which is required before the browser will fire `Animation.*` events on that session."

#### 4. Register a Persistent Event Listener (cdpsession.js 12-14)

~~~javascript
session.on('Animation.animationCreated', () => {
  console.log('Animation created!');
});
~~~

> "`session.on(eventName, handler)` works like a standard Node.js `EventEmitter`. The handler remains registered and fires every time the event arrives — this is a persistent listener, not a one-shot callback. Compare this with `SEND.js`, which installs a temporary `'message'` handler that removes itself after one matching response (SEND.js 6-9)."

#### 5. Send a Parameterized Command (cdpsession.js 15-17)

~~~javascript
session.send('Animation.setPlaybackRate', {
  playbackRate: 2,
});
~~~

> "This sends `Animation.setPlaybackRate` with a `params` object. Puppeteer serializes this to the correct CDP wire format and routes the response back to the returned `Promise`. The second argument to `session.send()` is passed directly as the `params` field of the CDP message."

#### 6. Navigate to Trigger Events (cdpsession.js 20)

~~~javascript
page.goto('https://pptr.dev')
~~~

> "Navigating to a page that uses CSS animations causes Chromium to emit `Animation.animationCreated` events on the session, which trigger the listener registered in step 4."

### Data Flow Diagram

CDPSession message flow in `cdpsession.js`:

1. `session.send('Animation.enable')` → Puppeteer internals: "assign id, attach sessionId" → Wire: `{id:N, sessionId:S, method:'Animation.enable'}` → Chromium response: `{id:N, sessionId:S, result:{}}` → Puppeteer internals: "resolve Promise" → Promise resolves
2. `session.on('Animation.animationCreated', handler)` → "handler stored in EventEmitter"
3. `session.send('Animation.setPlaybackRate', {playbackRate:2})` → Puppeteer internals: "assign id, attach sessionId" → Wire: `{id:M, sessionId:S, method:'Animation.setPlaybackRate', params:{playbackRate:2}}` → Chromium response: `{id:M, sessionId:S, result:{}}` → Puppeteer internals: "resolve Promise"
4. Chromium event: `{sessionId:S, method:'Animation.animationCreated', params:{...}}` → Puppeteer internals: "emit 'Animation.animationCreated'" → handler() called → logs "Animation created!"

**Sources:** cdpsession.js 1-21, README.md 196-226

### API Surface Used

**`CDPSession` methods and events in `cdpsession.js`:**

| Call | Signature | What it does |
|---|---|---|
| `page.target()` | `Target` | "Returns the `Target` backing the Puppeteer `Page`" |
| `target.createCDPSession()` | `Promise<CDPSession>` | "Attaches to the target and returns a bound session" |
| `session.send(method)` | `Promise<Result>` | "Sends a CDP command with no params; resolves with result" |
| `session.send(method, params)` | `Promise<Result>` | "Sends a CDP command with params object" |
| `session.on(event, handler)` | `void` | "Registers a persistent listener for a CDP event name" |

**Sources:** cdpsession.js 10-20, README.md 198-226

### Comparison with Lower-Level Approaches

Same operation at different abstraction layers:

**Layer 2 — cdpsession.js:**
- `session.send('Animation.enable')`
- `session.on('Animation.animationCreated', handler)`
- `session.send('Animation.setPlaybackRate', params)`

**Layer 1 — sessions.js + SEND.js:**
- `SEND(ws, {id:1, sessionId:S, method:'Animation.enable'})`
- `ws.on('message', msg => { if (msg.method==='Animation.animationCreated') ... })`
- `SEND(ws, {id:2, sessionId:S, method:'Animation.setPlaybackRate', params})`

**Layer 0 — wsclient.js:**
- `ws.send(JSON.stringify({id:1, sessionId:S, method:'Animation.enable'}))`
- `ws.on('message', msg => { parse JSON; check method; route by sessionId })`
- `ws.send(JSON.stringify({id:2, sessionId:S, method:'Animation.setPlaybackRate', params}))`

**Sources:** cdpsession.js 10-20, sessions.js 1-30, SEND.js 1-13, wsclient.js 1-30, README.md 86-106

### What CDPSession Manages Automatically

> "Compared to `sessions.js` (Layer 1), `CDPSession` eliminates several categories of manual bookkeeping:"

| Concern | Layer 1 (`sessions.js` + `SEND.js`) | Layer 2 (`CDPSession`) |
|---|---|---|
| Generating message `id` | "Caller assigns manually (`id: 1`, `id: 2`)" | "Assigned internally, never visible" |
| Attaching to target | "Explicit `Target.attachToTarget` + storing `sessionId`" | "Done by `createCDPSession()`" |
| Routing `sessionId` in commands | "Caller appends `sessionId` to each message" | "Appended internally to every `send()` call" |
| Event routing by `sessionId` | "Caller must filter all `ws 'message'` events" | "`session.on()` receives pre-routed events" |
| Response correlation | "`SEND.js` matches `response.id === command.id`" | "Handled inside Puppeteer's connection layer" |
| Removing one-shot listeners | "`ws.removeListener('message', arguments.callee)` in SEND.js" | "Not needed; `session.send()` manages its own resolution" |

**Sources:** cdpsession.js 10-20, sessions.js 12-30, SEND.js 3-11, README.md 86-110, README.md 167-169

### Relationship to the Target and Session Hierarchy

> "`page.target().createCDPSession()` creates a page session, which is a child of the browser session that Puppeteer manages internally. This mirrors the manual `Target.attachToTarget` call described in Targets and Sessions and Managing Sessions."

**Session hierarchy in `cdpsession.js`:**
1. `puppeteer.launch()`
2. Internal WebSocket `browser.wsEndpoint()`
3. Root Browser Session (Puppeteer-internal)
4. Page Target (opened by `browser.newPage()`)
5. CDPSession (`session`) created via `page.target().createCDPSession()`
6. Animation domain enabled via `session.send('Animation.enable')`

**Sources:** cdpsession.js 5-13, README.md 175-181

### Observing CDP Traffic

> "All CDP messages Puppeteer sends (including those routed through a `CDPSession`) can be dumped to the console by setting the `DEBUG` environment variable:"

~~~bash
DEBUG=*protocol node cdpsession.js
~~~

> "This is documented at README.md 228-233. It is useful for confirming that `session.send()` calls produce correctly formatted messages including the internal `sessionId`."

### Key Limitations

- > "`CDPSession` is still direct CDP access. It uses experimental protocol domains (such as `Animation`) that may change or be removed without notice. See README.md 183-194 for the stability warning."
- > "There is no built-in timeout on `session.send()`. A command that receives no response will produce a `Promise` that never settles."
- > "`session.on()` registers listeners that persist until explicitly removed with `session.off()` or the session is destroyed. Leaked listeners accumulate if not cleaned up."

**Sources:** README.md 183-194, cdpsession.js 1-21
