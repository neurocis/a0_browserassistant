# CDP Event System, Session Management & Event Flow — Complete Technical Extraction

Comprehensive extraction from 5+ URLs about Chrome DevTools Protocol sessions, events, and event flow.
All quotes are verbatim. URLs provided for each source.

---

## URL 1: GitHub README — aslushnikov/getting-started-with-cdp

**Source:** https://github.com/aslushnikov/getting-started-with-cdp/blob/master/README.md
**Raw:** https://raw.githubusercontent.com/aslushnikov/getting-started-with-cdp/master/README.md

### Protocol Fundamentals

> "When Chromium is started with a `--remote-debugging-port=0` flag, it starts a Chrome DevTools Protocol server and prints its WebSocket URL to STDERR."

Example output:
```
DevTools listening on ws://127.0.0.1:36775/devtools/browser/a292f96c-7332-4ce8-82a9-7411f3bd280a
```

> "If you don't get any output, make sure to add `--enable-logging` to see the WebSocket URL."

> "Chrome DevTools protocol is mostly based on [JSONRPC](https://www.jsonrpc.org/specification): each command is a JavaScript struct with an `id`, a `method`, and an optional `params`."

### Message Types

> "1. [Line 19](https://github.com/aslushnikov/getting-started-with-cdp/blob/master/wsclient.js#L19): Every command that is sent over to CDP must have a unique `'id'` parameter. Message responses will be delivered over websocket and will have the same `'id'`."

> "2. Incoming WebSocket messages without `'id'` parameter are protocol events."

> "3. Message order is important in CDP. In case of `Target.setDiscoverTargets`, it is (implicitly) guaranteed that all current targets will be reported before the response."

> "4. There's a top-level \"browser\" target that always exists."

### SEND Helper (Command/Response Pattern)

From `SEND.js`:
```js
// Send a command over the WebSocket and return a promise
// that resolves with the command response.
module.exports = function SEND(ws, command) {
  ws.send(JSON.stringify(command));
  return new Promise(resolve => {
    ws.on('message', function(text) {
      const response = JSON.parse(text);
      if (response.id === command.id) {
        ws.removeListener('message', arguments.callee);
        resolve(response);
      }
    });
  });
}
```

> "NOTE: this `SEND` implementation is very inefficient - don't use it as-is! Check out Puppeteer's [Connection.ts](https://github.com/puppeteer/puppeteer/blob/main/packages/puppeteer-core/src/cdp/Connection.ts) for a better version."

### Targets & Sessions

> "Chrome DevTools protocol has APIs to interact with many different parts of the browser - such as pages, serviceworkers and extensions. These parts are called *Targets* and can be fetched/tracked using [Target domain](https://vanilla.aslushnikov.com/#Target)."

> "When client wants to interact with a target using CDP, it has to first attach to the target using [Target.attachToTarget](https://vanilla.aslushnikov.com/#Target.attachToTarget) command. The command will establish a *protocol session* to the given target and return a *sessionId*."

> "In order to submit a CDP command to the target, every message should also include a `sessionId` parameter next to the usual JSONRPC's `'id'`."

### sessions.js — Full Code with Annotations

```js
const WebSocket = require('ws');
const puppeteer = require('puppeteer');
const SEND = require('./SEND');

(async () => {
  const browser = await puppeteer.launch({headless: false});
  const ws = new WebSocket(browser.wsEndpoint(), {perMessageDeflate: false});
  await new Promise(resolve => ws.once('open', resolve));

  // Get list of all targets and find a "page" target.
  const targetsResponse = await SEND(ws, {
    id: 1,
    method: 'Target.getTargets',
  });
  const pageTarget = targetsResponse.result.targetInfos.find(info => info.type === 'page');

  // Attach to the page target.
  const sessionId = (await SEND(ws, {
    id: 2,
    method: 'Target.attachToTarget',
    params: {
      targetId: pageTarget.targetId,
      flatten: true,
    },
  })).result.sessionId;

  // Navigate the page using the session.
  await SEND(ws, {
    sessionId,
    id: 1, // Note that IDs are independent between sessions.
    method: 'Page.navigate',
    params: {
      url: 'https://pptr.dev',
    },
  });
})();
```

Key observations from the README:

> "1. [Lines 22](https://github.com/aslushnikov/getting-started-with-cdp/blob/master/sessions.js#L22) and [33](https://github.com/aslushnikov/getting-started-with-cdp/blob/master/sessions.js#L33): clients must provide unique `'id'` for commands inside the session, but different sessions might use the same ids."

> "2. [Line 26](https://github.com/aslushnikov/getting-started-with-cdp/blob/master/sessions.js#L26): the `\"flatten\"` flag is the preferred mode of operation; the non-flattened mode will be removed eventually. Flattened mode allows us to pass `sessionId` as a part of the message (line 32)."

> "3. [Line 32](https://github.com/aslushnikov/getting-started-with-cdp/blob/master/sessions.js#L32): include the `sessionId` of the page as a part of the message to send it to the page."

### Session-Scoped State and Domains

> "Some commands set state which is stored per session, e.g. `Runtime.enable` and `Targets.setDiscoverTargets`. Each session is initialized with a set of *domains*, the exact set depends on the attached target and can be [found somewhere in the Chromium source](https://source.chromium.org/search?q=%22session-%3ECreateAndAddHandler%22%20f:devtools&ss=chromium). For example, sessions connected to a browser don't have a \"Page\" domain, but sessions connected to pages do."

> "We call sessions attached to a Browser target *browser sessions*. Similarly, there are *page sessions*, *worker sessions* and so on. In fact, the WebSocket connection is an implicitly created browser session."

### Session Hierarchy

> "When a client connects over the WebSocket to the launched Chromium browser ([sessions.js:10]((https://github.com/aslushnikov/getting-started-with-cdp/blob/master/sessions.js#L22))), a *root* browser session is created. This session is the one that receives commands if there's no `sessionId` specified ([sessions.js:14](https://github.com/aslushnikov/getting-started-with-cdp/blob/master/sessions.js#L14-L17)). Later on, when the root browser session is used to attach to a page target ([sessions.js:21](https://github.com/aslushnikov/getting-started-with-cdp/blob/master/sessions.js#L21-L28)), a new page session created."

> "The page session is created from inside the browser session and thus is a **child** of the browser session. When a parent session closes, e.g. via [`Target.detachFromTarget`](https://vanilla.aslushnikov.com/#Target.detachFromTarget), all of its child sessions are closed as well."

### Stable vs Experimental

> "The Chrome DevTools Protocol has stable and experimental parts. Events, methods, and sometimes whole domains might be marked as experimental. DevTools team doesn't commit to maintaining experimental APIs and changes/removes them regularly."

> "!!! USE EXPERIMENTAL APIS AT YOUR OWN RISK !!!"

### Using Puppeteer's CDPSession

From `cdpsession.js`:
```js
const puppeteer = require('puppeteer');

(async() => {
  const browser = await puppeteer.launch({headless: false});
  const page = await browser.newPage();

  // Create a raw DevTools protocol session to talk to the page.
  const session = await page.target().createCDPSession();
  await session.send('Animation.enable');
  session.on('Animation.animationCreated', () => {
    console.log('Animation created!');
  });
  await session.send('Animation.setPlaybackRate', {
    playbackRate: 2,
  });

  await page.goto('https://pptr.dev');
})();
```

> "It's easy to monitor all CDP messages that Puppeteer exchanges with Chromium."

```bash
# Use DEBUG env variable to dump CDP traffic.
$ DEBUG=*protocol node simple.js
```

---

## URL 2: DeepWiki — Chrome DevTools Protocol

**Source:** https://deepwiki.com/aslushnikov/getting-started-with-cdp/2-chrome-devtools-protocol

### What CDP Is

> "The Chrome DevTools Protocol (CDP) is the wire protocol used by Chrome DevTools to instrument, inspect, debug, and profile Chromium and other Blink-based browsers. It is a WebSocket-based protocol whose message format is derived from [JSON-RPC](https://www.jsonrpc.org/specification)."

> "When Chromium is launched with `--remote-debugging-port=0`, it starts a CDP WebSocket server and prints the server URL to stderr:"

```
DevTools listening on ws://127.0.0.1:36775/devtools/browser/a292f96c-7332-4ce8-82a9-7411f3bd280a
```

> "Any client that can open a WebSocket and send JSON can speak CDP. In this repository, Puppeteer is used to launch Chromium and retrieve this URL via `browser.wsEndpoint()`."

### Core Concepts at a Glance

| Concept | One-line summary | Sub-page |
|---|---|---|
| Commands / Responses / Events | JSONRPC-style messages with `id`, `method`, `params`; events have no `id` | 2.1 |
| Targets & Sessions | A Target is a browser component; a Session is an authenticated connection to one | 2.2 |
| Target Hierarchy | Sessions nest; browser sessions own page sessions; page sessions own worker sessions | 2.3 |

### Message Shape

> "CDP is mostly based on [JSONRPC](https://www.jsonrpc.org/specification). Every command sent by the client must have a unique `id`, a `method`, and optional `params`. Responses from Chromium carry the same `id`. Messages with no `id` are asynchronous events."

Key rules:
- "`id` values must be unique per session (but are independent across sessions)."
- "Events arrive without an `id` field."
- "Message ordering is guaranteed; in the `Target.setDiscoverTargets` example, all existing targets are reported before the command response arrives."

### Targets and Sessions Summary

> "A **Target** represents an independently controllable browser component: a page (tab), a ServiceWorker, a SharedWorker, or the browser itself. Before a client can send domain-specific commands (e.g., `Page.navigate`) to a target, it must establish a **Session** via `Target.attachToTarget`."

> "The WebSocket connection itself is implicitly a *browser session* (root session). Attaching to a page target creates a child *page session*, identified by a `sessionId` string. All subsequent commands directed at that page must include the `sessionId` field."

Session hierarchy representation:
```
WebSocket connection
└── Root Browser Session (no sessionId)
    ├── Page Session A (sessionId: "aaa")
    └── Page Session B (sessionId: "bbb")
        └── Worker Session (sessionId: "ccc")
```

> "Closing a parent session closes all child sessions automatically."

### Stable vs. Experimental APIs

> "CDP domains, methods, and events are individually classified as **stable** or **experimental**. The DevTools team does not commit to backward compatibility for experimental APIs; they change and are removed regularly."

> "Puppeteer internally uses experimental CDP methods, but the Puppeteer team updates the library as the protocol evolves."

---

## URL 3: DeepWiki — Main Overview Page

**Source:** https://deepwiki.com/aslushnikov/getting-started-with-cdp

### Purpose

> "This repository provides a progressive series of working Node.js examples that demonstrate how to communicate with a Chromium browser using the Chrome DevTools Protocol (CDP). It spans the full range of abstraction levels — from raw WebSocket messages up through Puppeteer's high-level page API."

> "Note: The repository itself recommends using Playwright or at minimum Puppeteer's CDPSession rather than issuing raw CDP commands in production automation code."

### Abstraction Layers

| Layer | Key API surface | Source file(s) | CDP exposed to caller? |
|---|---|---|---|
| 3 — Puppeteer high-level | `puppeteer.launch()`, `page.goto()`, `page.evaluate()` | simple.js | No |
| 2 — Puppeteer CDPSession | `page.target().createCDPSession()`, `session.send()`, `session.on()` | cdpsession.js | Partially |
| 1 — SEND helper | `SEND(ws, command)` returns a `Promise` | SEND.js, sessions.js | Yes |
| 0 — Raw WebSocket | `new WebSocket(url)`, `ws.send(JSON.stringify(...))` | wsclient.js | Fully |

### Repository File Layout

| File | Role |
|---|---|
| simple.js | Minimal Puppeteer usage; CDP is fully hidden |
| wsclient.js | Raw WebSocket CDP client |
| SEND.js | Promise-based command/response helper |
| sessions.js | Demonstrates Target attachment and session scoping |
| cdpsession.js | Uses Puppeteer's `CDPSession` for direct protocol access |
| README.md | Primary documentation; embeds all example files |
| jobsecurity.md | Notes on the target hierarchy |

### Runtime Architecture

```
Chromium Process
  puppeteer library
  --remote-debugging-port=0
  CDP WebSocket Server (browser.wsEndpoint())
    Browser Target (implicit root session)
    Page Target(s)
    Worker / ServiceWorker Target

Node.js Process
  simple.js    → puppeteer.launch() + page.evaluate()
  wsclient.js  → new WebSocket(wsEndpoint)
  sessions.js  → Target.getTargets + Target.attachToTarget
  cdpsession.js → page.target().createCDPSession()
  SEND.js      → Promise keyed on command.id
```

---

## URL 4: DeepWiki — Example Scripts

**Source:** https://deepwiki.com/aslushnikov/getting-started-with-cdp/3-example-scripts

### Scripts at a Glance

| File | Abstraction | Key Concept |
|---|---|---|
| simple.js | Highest (Layer 3) | Puppeteer high-level API; CDP is fully hidden |
| wsclient.js | Lowest (Layer 0) | Raw WebSocket; manual JSON serialization and message handling |
| SEND.js | Low (Layer 1) | Promise-based wrapper around a single raw WebSocket send/receive cycle |
| sessions.js | Low (Layer 1) | Using `SEND` to establish a session and route commands by `sessionId` |
| cdpsession.js | Middle (Layer 2) | Puppeteer's `CDPSession` API; manages `sessionId` and listeners internally |

### Script Summaries

**simple.js — Basic Puppeteer Usage:**
> "Uses `puppeteer.launch()`, `browser.newPage()`, `page.evaluate()`, and `browser.close()`. CDP is entirely invisible; Puppeteer translates high-level calls into protocol messages internally. This is the recommended approach when the high-level API covers the needed functionality."

**wsclient.js — Raw WebSocket Client:**
> "Uses `puppeteer.launch()` only to obtain the `browser.wsEndpoint()` URL, then creates a raw `WebSocket` using the `ws` library. Sends a `Target.setDiscoverTargets` command as a hand-crafted JSON string. All incoming CDP messages — both events and responses — are printed directly to the console, making this script useful for seeing the raw wire format."

**SEND.js — The Command/Response Helper:**
> "Not a runnable script on its own; it exports a single `SEND(ws, command)` function. Wraps `ws.send()` in a `Promise` that resolves when a response with a matching `id` arrives. Required by `sessions.js`."

**sessions.js — Managing Sessions:**
> "Uses `SEND` to issue `Target.getTargets`, finds the first `page` target, then calls `Target.attachToTarget` with `flatten: true` to receive a `sessionId`. Sends `Page.navigate` using that `sessionId`. Illustrates that command `id` values are scoped independently per session."

**cdpsession.js — Puppeteer's CDPSession:**
> "Creates a `CDPSession` via `page.target().createCDPSession()`. Uses `session.send('Animation.enable')` to enable a domain, registers a persistent event listener with `session.on('Animation.animationCreated', ...)`, then sends `Animation.setPlaybackRate` with a parameter object. Navigates the page to trigger animation events. Puppeteer manages the `sessionId` and listener dispatch internally."

### Abstraction Layer Map

```
Layer 0 — Raw WebSocket
  wsclient.js: new WebSocket(wsEndpoint), ws.send(JSON.stringify(...)), ws.on('message', ...)

Layer 1 — SEND Helper
  SEND.js: SEND(ws, command) returns Promise
  sessions.js: Target.getTargets, Target.attachToTarget, Page.navigate + sessionId

Layer 2 — Puppeteer CDPSession
  cdpsession.js: page.target().createCDPSession, session.send, session.on

Layer 3 — Puppeteer High-Level API
  simple.js: puppeteer.launch, browser.newPage, page.evaluate, browser.close
```

---

## URL 5: DeepWiki — 2.1 Commands, Responses, and Events

**Source:** https://deepwiki.com/aslushnikov/getting-started-with-cdp/2.1-commands-responses-and-events

### Message Types

> "CDP is based on JSONRPC. All communication happens over a single WebSocket connection as JSON-encoded text frames. There are three distinct message types flowing over that connection:"

| Message type | Direction | Has `id`? | Has `method`? | Has `result`? |
|---|---|---|---|---|
| Command | Client → Chromium | ✅ | ✅ | ❌ |
| Response | Chromium → Client | ✅ | ❌ | ✅ |
| Event | Chromium → Client | ❌ | ✅ | ❌ |

> "The presence or absence of an `id` field is the primary discriminator between a response (has `id`) and an event (no `id`)."

### Command Messages

> "A command is a JSON object sent from the client to Chromium. It must have three fields:"

| Field | Type | Required | Description |
|---|---|---|---|
| `id` | integer | ✅ | "Caller-assigned identifier. Must be unique among in-flight commands on the same session." |
| `method` | string | ✅ | "The protocol method name, in `Domain.methodName` format." |
| `params` | object | ❌ | "Method-specific parameters. Omit if the method takes none." |
| `sessionId` | string | ❌ | "Routes the command to a specific session. Omit to address the root browser session." |

Example command:
```json
{ "id": 1, "method": "Target.setDiscoverTargets", "params": { "discover": true } }
```

> "The `id` must be unique per session at any given moment, but can be reused once its response has been received. Different sessions have independent `id` namespaces — the same integer may be used simultaneously in two sessions."

### Response Messages

> "When Chromium finishes executing a command, it sends back a response over the same WebSocket. A response has the same `id` as the command that triggered it, plus a `result` object (which may be empty `{}`)."

```json
{ "id": 1, "result": {} }
```

> "Matching a response to its originating command is done by comparing `response.id === command.id`. The `SEND` helper in SEND.js 6-11 implements exactly this pattern."

### Event Messages

> "Events are asynchronous notifications pushed by Chromium. They have **no** `id` field and always have a `method` field describing the event type, plus a `params` object."

```json
{ "method": "Target.targetCreated", "params": { "targetInfo": { "targetId": "52CA0FEA...", "type": "page", ... } } }
```

> "Events can arrive at any time — before, after, or interleaved with responses to in-flight commands. However, the protocol does provide ordering guarantees within a domain."

> "A raw WebSocket listener receives both responses and events in the same stream. The typical dispatch pattern, visible in SEND.js 6-11, is to check `response.id`: if it matches a pending command's `id`, it is a response; otherwise it is an event."

### Id-Based Correlation Sequence

```
1. {id:1, method:'Target.getTargets'} → {id:1, result:{targetInfos:[...]}}
2. Event interleaved: {method:'Target.targetCreated', params:{...}}
3. {id:2, method:'Target.attachToTarget', params:{...}} → {id:2, result:{sessionId:'aaa'}}
4. {id:1, sessionId:'aaa', method:'Page.navigate', params:{...}} → {id:1, sessionId:'aaa', result:{frameId:'...'}}
```

> "Note that in the fourth exchange, `id:1` is reused inside session `'aaa'` — it does not conflict with the earlier browser-level `id:1` because the two live in independent id spaces."

### Message Ordering Guarantees

> "CDP guarantees that events triggered *as a consequence* of a command are delivered **before** the response to that command."

> "Message order is important in CDP. In case of `Target.setDiscoverTargets`, it is (implicitly) guaranteed that all current targets will be reported before the response."

Observed output sequence from wsclient.js:
1. `Target.targetCreated` event (browser target)
2. `Target.targetCreated` event (page target)
3. Response `{id:1, result:{}}` for the `setDiscoverTargets` command

> "This ordering makes it safe for callers to accumulate events between sending a command and receiving its response, knowing the complete side-effect state is reflected by the time the response arrives."

### Dispatching in Code

SEND.js dispatch pattern:
1. `ws.on('message', handler)` receives all messages
2. `JSON.parse(text)` parses the message
3. Check `response.id === command.id`?
   - **yes:** `resolve(response)` and `ws.removeListener('message', arguments.callee)`
   - **no:** ignore (or handle as event elsewhere)

> "The `arguments.callee` reference removes the listener after one matching response is received. Note that events whose `id` does not match are silently skipped by `SEND` — a separate, persistent `ws.on('message', ...)` listener is needed to handle events."

---

## URL 5 (continued): DeepWiki — 2.2 Targets and Sessions

**Source:** https://deepwiki.com/aslushnikov/getting-started-with-cdp/2.2-targets-and-sessions

### What Is a Target?

> "A **Target** is any inspectable entity within Chromium. Each target has a `targetId`, a `type`, and associated metadata."

| Target Type | Description |
|---|---|
| `browser` | "The browser process itself. Always exists. One per browser instance." |
| `page` | "A browser tab or popup. The most common target type." |
| `service_worker` | "A registered service worker." |
| `shared_worker` | "A shared worker." |
| `other` | "Includes dedicated workers, OOPIFs, DevTools pages, etc." |

### What Is a Session?

> "A **Session** is a stateful protocol connection to a specific target. The WebSocket connection itself is an implicitly created session — the **root browser session** — which receives all commands that do not carry a `sessionId` field."

> "To interact with any other target (a page, worker, etc.), the client must call `Target.attachToTarget`. That command establishes a new session and returns a `sessionId` string. All subsequent commands directed at that target must include this `sessionId`."

Session creation flow:
1. WebSocket connects to `browser.wsEndpoint()` → Root Browser Session (no `sessionId` on commands)
2. `Target.attachToTarget {targetId, flatten: true}` → returns Page Session `sessionId`
3. Commands without `sessionId` (e.g. `Target.getTargets`) go to root browser session
4. Commands with `sessionId` (e.g. `Page.navigate`) go to page session

### Establishing a Session — CDP Method Call Sequence

```
1. SEND: Target.getTargets {id:1} → {id:1, result: {targetInfos: [...]}}
2. SEND: Target.attachToTarget {id:2, targetId, flatten:true} → {id:2, result: {sessionId: 'aaa'}}
3. SEND: Page.navigate {id:1, sessionId:'aaa', url:'https://pptr.dev'} → {id:1, sessionId:'aaa', result: {...}}
```

### The `flatten` Flag

> "`Target.attachToTarget` accepts a `flatten` boolean parameter. When `flatten: true`, the `sessionId` is included directly in each message as a top-level field alongside `id`, `method`, and `params`."

> "The non-flattened mode used a different multiplexing mechanism and is considered deprecated. The README explicitly states:"

> "the `\"flatten\"` flag is the preferred mode of operation; the non-flattened mode will be removed eventually."

> "Always pass `flatten: true` when calling `Target.attachToTarget`."

### The `sessionId` Field

> "Once a session is created, every command sent to that target must include `sessionId` as a top-level field in the message object:"

```json
{ sessionId, id, method, params }
```

> "The `sessionId` is absent for root browser session commands:"

```json
{ id, method, params }
```

> "Responses from Chromium carry the same `sessionId` they were sent with, so the client can route them back to the correct session handler."

> "**Command `id` values are independent between sessions.** Two different sessions can both use `id: 1` without conflict."

| Field | Root Browser Session | Other Sessions |
|---|---|---|
| `sessionId` | omitted | required |
| `id` | unique within session | unique within session |
| `method` | e.g. `Target.getTargets` | e.g. `Page.navigate` |
| `params` | optional | optional |

### Session-Scoped State and Available Domains

> "Some CDP commands set state that is stored per session, not globally. For example, `Runtime.enable` enables the Runtime domain's events only for the session that issued it."

> "Each session is initialized with a set of **domains** determined by the target type it is connected to."

| Session Type | Example Domains Available | Notable Domains Absent |
|---|---|---|
| Browser session | `Target`, `Browser`, `Storage` | `Page`, `Animation` |
| Page session | `Page`, `Runtime`, `Network`, `DOM`, `Animation` | — |
| Worker session | `Runtime`, `Log` | `Page`, `Network` |

> "Sending a command from a domain that is not available in a session will produce an error response."

### Session Hierarchy and Lifecycle

> "Sessions form a parent–child tree. The root browser session is always at the top. When the browser session is used to attach to a page target, the resulting page session is a **child** of the browser session."

> "**Closing a parent session closes all of its child sessions.** A session can be explicitly closed by calling `Target.detachFromTarget` with its `sessionId`. This will also recursively close any sessions that were created from within it."

```
Root Browser Session (implicit on WebSocket connect)
  ├── Page Session (Target.attachToTarget from Root)
  └── Page Session (Target.attachToTarget from Root)
      ├── Worker Session (Target.setAutoAttach from PS1)
      └── Worker Session (Target.setAutoAttach from PS1)
```

### Key CDP Methods for Target and Session Management

| Method | Direction | Purpose |
|---|---|---|
| `Target.getTargets` | command | "List all known targets with their `targetId` and `type`" |
| `Target.setDiscoverTargets` | command | "Subscribe to `Target.targetCreated` / `Target.targetDestroyed` events" |
| `Target.attachToTarget` | command | "Create a session to a target; returns `sessionId`" |
| `Target.detachFromTarget` | command | "Close a session and all its children" |
| `Target.targetCreated` | event | "A new target appeared" |
| `Target.targetDestroyed` | event | "A target was destroyed" |
| `Target.attachedToTarget` | event | "Emitted when auto-attach creates a new child session" |

---

## DeepWiki — 2.3 Target Hierarchy and Auto-Attaching

**Source:** https://deepwiki.com/aslushnikov/getting-started-with-cdp/2.3-target-hierarchy-and-auto-attaching

### The Three-Level Target Hierarchy

> "CDP targets are not a flat list. They are organized into a three-level hierarchy. Each level defines which targets are discoverable and manageable from that level's session."

- **Level 1 — Browser Session:** Manages top-level targets (page, browser, service_worker, shared_worker, OOPIF)
- **Level 2 — Page/OOPIF Session:** Manages sub-targets (dedicated_worker, service_worker associated with page, nested OOPIF)
- **Level 3 — Worker Session:** Manages nested workers within workers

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

> "These targets can be enumerated using `Target.getTargets` and attached to using `Target.attachToTarget`."

### Level 2 — Page and OOPIF Sessions

> "A page session is created by calling `Target.attachToTarget` on a browser session, targeting a `page` target. The resulting session has access to page-specific domains (`Page`, `Runtime`, `Network`, `Animation`, etc.) that are not available in a browser session."

| Sub-Target Type | Notes |
|---|---|
| `dedicated_worker` | Workers spawned by this page |
| `service_worker` | ServiceWorkers associated with this specific page |
| Nested OOPIF | Cross-origin iframes within this page |

> "These sub-targets are **not visible** from the browser session's `Target` domain. The only way to reach them is through the page session, using `Target.setAutoAttach`."

### Level 3 — Worker Sessions

> "A worker session is created by attaching to a `dedicated_worker` (or similar) sub-target discovered through a page session. The `Target` domain on a worker session manages its own nested workers."

### Target.setAutoAttach

> "`Target.setAutoAttach` is the mechanism used to discover and attach to sub-targets at Levels 2 and 3. It is called on an existing session and causes CDP to emit `Target.attachedToTarget` events for any sub-targets that come into existence (or already exist) within that session's scope."

**Auto-attach flow:**
1. `Target.attachToTarget {targetId: pageId, flatten: true}` → `result: {sessionId: 'aaa'}`
2. `Target.setAutoAttach {autoAttach: true, waitForDebuggerOnStart: false, flatten: true}` (on page session 'aaa')
3. When a DedicatedWorker spawns: event `Target.attachedToTarget {sessionId: 'bbb', targetInfo: {type: 'worker'}}`
4. `Runtime.enable (sessionId: 'bbb')` → `result: {}`

> "The `waitForDebuggerOnStart` parameter: when set to `true`, it causes the target to pause waiting for a debugger before executing. The `flatten` parameter in `setAutoAttach` ensures child sessions also use the flatten protocol."

### Why Auto-Attaching Is Required

> "Two important discovery problems cannot be solved using `Target.getTargets` alone:"

**1. DedicatedWorkers are invisible without auto-attach:**
> "`Target.getTargets` on the browser session only returns top-level targets. `DedicatedWorker` targets are sub-targets of a page and are never listed in a top-level `Target.getTargets` response. The **only** way to discover a DedicatedWorker is by calling `Target.setAutoAttach` on the page session that owns it."

**2. ServiceWorker-to-page association:**
> "A ServiceWorker may appear in the browser-session-level target list (as `type: "service_worker"`), but there is no field in its `targetInfo` that explicitly names which page it belongs to. Calling `Target.setAutoAttach` on a specific page session and receiving a `Target.attachedToTarget` event for a ServiceWorker is the authoritative way to establish that relationship."

| Discovery Problem | `Target.getTargets` on browser session | `Target.setAutoAttach` on page session |
|---|---|---|
| Enumerate page targets | ✅ | — |
| Enumerate top-level ServiceWorkers | ✅ | — |
| Discover DedicatedWorkers | ❌ | ✅ |
| Relate ServiceWorker to a page | ❌ | ✅ |
| Discover nested OOPIFs of a page | ❌ | ✅ |

### Session Ownership and Closure

> "Sessions form a tree. A session created from within a parent session is a **child** of that parent. When a parent session is closed (e.g., via `Target.detachFromTarget`), all of its child sessions are closed automatically."

- Closing the root browser session terminates all page, worker, and OOPIF sessions.
- Closing a page session terminates all worker and nested OOPIF sessions that were auto-attached through it.

```
WebSocket browser.wsEndpoint()
  └── Root Browser Session (no sessionId field)
      ├── Page Session (sessionId from Target.attachToTarget)
      └── Page Session (another tab)
          ├── Worker Session (sessionId from Target.attachedToTarget)
          └── OOPIF Session (sessionId from Target.attachedToTarget)
```

> "Closing PS1 also closes WS1 and OOPIF1"

### Key CDP Methods and Events for Auto-Attach

| Method / Event | Called On | Purpose |
|---|---|---|
| `Target.getTargets` | Browser session | List top-level targets |
| `Target.attachToTarget` | Browser or page session | Create a child session for a target |
| `Target.setAutoAttach` | Any session | Enable automatic attachment to sub-targets |
| `Target.attachedToTarget` | Event on the session that called `setAutoAttach` | "Delivers `sessionId` and `targetInfo` for each newly attached sub-target" |
| `Target.detachFromTarget` | Parent session | Close a child session and all its descendants |
| `Target.setDiscoverTargets` | Browser session | "Emit `Target.targetCreated` events for existing and future top-level targets" |

---

## DeepWiki — 3.5 Using Puppeteer's CDPSession

**Source:** https://deepwiki.com/aslushnikov/getting-started-with-cdp/3.5-using-puppeteer's-cdpsession

### Overview

> "This page covers `cdpsession.js`, which demonstrates how to use Puppeteer's `CDPSession` API to send raw CDP commands and listen to CDP events without managing WebSocket framing, message IDs, or session routing by hand. This is Layer 2 in the abstraction hierarchy."

### Step-by-Step Walkthrough

**1. Launch and Open a Page:**
```js
puppeteer.launch({headless: false})
browser.newPage()
```
> "`headless: false` opens a visible browser window so you can observe the animation speed effect. This produces a `page` object, which is Puppeteer's high-level abstraction over a browser tab."

**2. Create a CDPSession:**
```js
page.target().createCDPSession()
```
- `page.target()` "returns the `Target` object that backs the page."
- `.createCDPSession()` "sends `Target.attachToTarget` internally and returns a `CDPSession` bound to that page's target."

> "The caller never sees a `sessionId` string or constructs a raw attach command. Puppeteer manages both the session establishment and message routing internally."

**3. Enable a CDP Domain:**
```js
session.send('Animation.enable')
```
> "`session.send(method, params?)` sends a CDP command to the session's target and returns a `Promise` that resolves with the response result. The `id` field is generated and tracked internally."

> "`Animation.enable` activates the Animation domain on the page session, which is required before the browser will fire `Animation.*` events on that session."

**4. Register a Persistent Event Listener:**
```js
session.on('Animation.animationCreated', () => {
  console.log('Animation created!');
});
```
> "`session.on(eventName, handler)` works like a standard Node.js `EventEmitter`. The handler remains registered and fires every time the event arrives — this is a persistent listener, not a one-shot callback. Compare this with `SEND.js`, which installs a temporary `'message'` handler that removes itself after one matching response."

**5. Send a Parameterized Command:**
```js
session.send('Animation.setPlaybackRate', {
  playbackRate: 2,
});
```
> "This sends `Animation.setPlaybackRate` with a `params` object. Puppeteer serializes this to the correct CDP wire format and routes the response back to the returned `Promise`. The second argument to `session.send()` is passed directly as the `params` field of the CDP message."

**6. Navigate to Trigger Events:**
```js
page.goto('https://pptr.dev')
```
> "Navigating to a page that uses CSS animations causes Chromium to emit `Animation.animationCreated` events on the session, which trigger the listener registered in step 4."

### CDPSession Data Flow

```
1. session.send('Animation.enable')
   → Puppeteer internals: assign id, attach sessionId
   → Wire: {id:N, sessionId:S, method:'Animation.enable'}
   → Chromium response: {id:N, sessionId:S, result:{}}
   → Puppeteer internals: resolve Promise

2. session.on('Animation.animationCreated', handler)
   → handler stored in EventEmitter

3. session.send('Animation.setPlaybackRate', {playbackRate:2})
   → Puppeteer internals: assign id, attach sessionId
   → Wire: {id:M, sessionId:S, method:'Animation.setPlaybackRate', params:{playbackRate:2}}
   → Chromium response: {id:M, sessionId:S, result:{}}
   → Puppeteer internals: resolve Promise

4. Chromium event: {sessionId:S, method:'Animation.animationCreated', params:{...}}
   → Puppeteer internals: emit 'Animation.animationCreated'
   → handler() called → logs "Animation created!"
```

### API Surface

| Call | Signature | What it does |
|---|---|---|
| `page.target()` | `Target` | "Returns the `Target` backing the Puppeteer `Page`" |
| `target.createCDPSession()` | `Promise<CDPSession>` | "Attaches to the target and returns a bound session" |
| `session.send(method)` | `Promise<Result>` | "Sends a CDP command with no params; resolves with result" |
| `session.send(method, params)` | `Promise<Result>` | "Sends a CDP command with params object" |
| `session.on(event, handler)` | `void` | "Registers a persistent listener for a CDP event name" |

### What CDPSession Manages Automatically

| Concern | Layer 1 (`sessions.js` + `SEND.js`) | Layer 2 (`CDPSession`) |
|---|---|---|
| Generating message `id` | "Caller assigns manually (`id: 1`, `id: 2`)" | "Assigned internally, never visible" |
| Attaching to target | "Explicit `Target.attachToTarget` + storing `sessionId`" | "Done by `createCDPSession()`" |
| Routing `sessionId` in commands | "Caller appends `sessionId` to each message" | "Appended internally to every `send()` call" |
| Event routing by `sessionId` | "Caller must filter all `ws 'message'` events" | "`session.on()` receives pre-routed events" |
| Response correlation | "`SEND.js` matches `response.id === command.id`" | "Handled inside Puppeteer's connection layer" |
| Removing one-shot listeners | "`ws.removeListener('message', arguments.callee)` in SEND.js" | "Not needed; `session.send()` manages its own resolution" |

### Comparison Across Abstraction Layers

**Layer 2 — cdpsession.js:**
```js
session.send('Animation.enable')
session.on('Animation.animationCreated', handler)
session.send('Animation.setPlaybackRate', params)
```

**Layer 1 — sessions.js + SEND.js:**
```js
SEND(ws, {id:1, sessionId:S, method:'Animation.enable'})
ws.on('message', msg => { if (msg.method==='Animation.animationCreated') ... })
SEND(ws, {id:2, sessionId:S, method:'Animation.setPlaybackRate', params})
```

**Layer 0 — wsclient.js:**
```js
ws.send(JSON.stringify({id:1, sessionId:S, method:'Animation.enable'}))
ws.on('message', msg => { parse JSON; check method; route by sessionId })
ws.send(JSON.stringify({id:2, sessionId:S, method:'Animation.setPlaybackRate', params}))
```

### Session Hierarchy in cdpsession.js

```
1. puppeteer.launch()
2. Internal WebSocket browser.wsEndpoint()
3. Root Browser Session (Puppeteer-internal)
4. Page Target (opened by browser.newPage())
5. CDPSession (session) created via page.target().createCDPSession()
6. Animation domain enabled via session.send('Animation.enable')
```

### Observing CDP Traffic

```bash
DEBUG=*protocol node cdpsession.js
```

> "All CDP messages Puppeteer sends (including those routed through a `CDPSession`) can be dumped to the console by setting the `DEBUG` environment variable."

### Key Limitations

- > "`CDPSession` is still direct CDP access. It uses experimental protocol domains (such as `Animation`) that may change or be removed without notice."
- > "There is no built-in timeout on `session.send()`. A command that receives no response will produce a `Promise` that never settles."
- > "`session.on()` registers listeners that persist until explicitly removed with `session.off()` or the session is destroyed. Leaked listeners accumulate if not cleaned up."
