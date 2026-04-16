# Puppeteer CDP Flatten Session & Session Management Research (Part 1)

## Extracted from GitHub Issues and PRs — Exact Quotes with Attribution

---

## 1. PR #4033 — Juggler Flatten Protocol Migration

**URL:** https://github.com/puppeteer/puppeteer/pull/4033  
**Author:** aslushnikov  
**Title:** refactor(firefox): migrate onto Juggler flatten protocol

### PR Description (aslushnikov)

> "Juggler now implements the same "flatten" protocol as CDP. This patch:
> * copies `Connection.js` from original Puppeteer (with a few renames, e.g. `CDPSesssion` -> `JugglerSession`).
> * migrates code to support protocol-level sessions"

### Key Technical Details

- **Flatten Protocol:** Juggler (Firefox debugging protocol) was updated to implement the same "flatten" protocol as CDP, enabling protocol-level session support.
- **Connection.js:** The entire `Connection.js` was copied from the original Puppeteer CDP implementation with renaming: `CDPSession` -> `JugglerSession`.
- **Protocol-Level Sessions:** The migration moves from application-level session management to protocol-level sessions, where session routing is handled by the `sessionId` field in the CDP message envelope itself rather than wrapping via `Target.sendMessageToTarget` / `Target.receivedMessageFromTarget`.
- **No additional comments** from other users were present on this PR.

### Files Changed

- `Connection.js` — copied from original Puppeteer with `CDPSession` -> `JugglerSession` renames

---

## 2. PR #6863 — Exposing Other Sessions from Connection

**URL:** https://github.com/puppeteer/puppeteer/pull/6863  
**Author:** patrickhulce  
**Title:** feat: expose other sessions from connection

### PR Description (patrickhulce)

> "This PR is aimed at providing mechanisms to allow puppeteer consumers to workaround OOPIF issues (see #2548). With this PR any consumer with a handle to a CDPSession should be able to find and listen to events from subtargets."

### Example Code (from PR description)

```javascript
const puppeteer = require('.');

async function go() {
  const browser = await puppeteer.launch({
    headless: false,
  });

  const page = await browser.newPage();
  const session = await page.target().createCDPSession();
  await session.send('Target.setAutoAttach', {
    autoAttach: true,
    flatten: true,
    waitForDebuggerOnStart: true,
  });

  const regularRequests = new Set();
  const oopifRequests = new Set();

  // Listen for regular requests
  session.on('Network.requestWillBeSent', ({ request }) =>
    regularRequests.add(request.url)
  );
  await session.send('Network.enable');

  // Listen for OOPIF requests
  session.connection().on('sessionattached', async (session) => {
    console.log('Session attached!');
    session.on('Network.requestWillBeSent', ({ request }) =>
      oopifRequests.add(request.url)
    );
    await session.send('Network.enable');
  });

  // Any URL with a YouTube embed or some ads should work.
  await page.goto(
    'https://www.theverge.com/22265570/mustang-mach-e-review-electric-ford-ev-photos-video'
  );

  await new Promise((r) => setTimeout(r, 4_000));
  await browser.close();
}

go();
```

### Key Technical Details

- **`sessionattached` event:** New event on `session.connection()` that fires when a subtarget session is attached, allowing consumers to discover and listen to events from OOPIF subtargets.
- **`Target.setAutoAttach` with `flatten: true`:** The PR demonstrates that to receive subtarget sessions, consumers must call `Target.setAutoAttach` with `{ autoAttach: true, flatten: true, waitForDebuggerOnStart: true }`.
- **Session creation:** Sessions are created via `page.target().createCDPSession()`.
- **Session routing:** The `sessionattached` event on the connection object provides access to newly attached subtarget sessions.

### Comments

**sadym-chromium:**
> "This approach creates a workaround for the OOPIF case, but from the other side, it would work only in headful chrome (headless doesn't kick frames out). FYI, there is a way to disable kicking out frame from process by using the launch flag `site-per-process` in launcher?"

**sadym-chromium:**
> "The PR is hacky, but serves its purpose. Please implement the tests and it's good to go IMO."

**patrickhulce:**
> "Thanks @sadym-chromium for the pointer to the headful test file! The PR is hacky, but serves its purpose. Is there a different API you'd prefer for exposing this information? I acknowledge what the *consumer* of this API has to do feels quite hacky, but this felt like a reasonable addition to the API surface for information that is currently impossible to obtain even though it can be *requested* via CDPSession already."

**patrickhulce** (on Lighthouse use case):
> "Yes and that's what we're trying to accomplish here. Lighthouse is attempting to migrate to using puppeteer and needs to support Network data from OOPIFs. We have two main cases in mind. 1. Running Lighthouse on a headful browser that the user already launched. A chromium launch flag does not work for this, we need the headful multi-target workaround found here. 2. Running Lighthouse on a headless browser that is being launched as part of Lighthouse. There we can control the flags so the multi-target work isn't really necessary as we can already use the disable feature flag you mention."

**patrickhulce** (on Windows flaky test fix):
> "Sure! I noticed in the github actions logs that the iframe target and extra session were being emitted but just the network requests weren't being captured. There was nothing in the test that actually guaranteed the correct sequence of `create target -> listen on network -> fire new network request -> quit chrome` and it was just implicit that we would be listening during the stylesheet request. Experience on other projects' flaky tests and CI/Windows only clued me in that on that underpowered hardware you really need to be explicit about *every* wait condition, so I added a `fetch` to observe instead."

**jschfflr:**
> "I think we are good here. I updated the branch and enabled auto merge so this should land shortly."

### Files Changed

- `src/common/Connection.ts` — added `sessionattached` event
- `test/CDPSession.spec.ts` — added tests

---

## 3. PR #14400 — Tasks and Session Management in ExtensionTransport

**URL:** https://github.com/puppeteer/puppeteer/pull/14400  
**Author:** OrKoN  
**Merged by:** OrKoN on Nov 5, 2025  
**Approved by:** Lightning00Blade on Nov 5, 2025  
**Title:** fix: tasks and session management in ExtensionTransport  
**Changes:** +15 −3

### PR Description (OrKoN)

> "Puppeteer expects each CDP message to be dispatched in a separate JS task. This PR uses setTimeout to implement it as the only available method in browsers right now. It also fixes the page attach event to happen on the tab target session."

### Key Technical Details — Code Changes

#### ExtensionTransport.ts — `#dispatchResponse` method

**Before:**
```typescript
#dispatchResponse(message: object): void {
  this.onmessage?.(JSON.stringify(message));
}
```

**After:**
```typescript
#dispatchResponse(message: object): void {
  // Dispatch in a new task like other transports.
  setTimeout(() => {
    this.onmessage?.(JSON.stringify(message));
  }, 0);
}
```

**Significance:** All other Puppeteer transports (pipe, WebSocket) dispatch CDP messages in separate JS tasks via the event loop. `ExtensionTransport` was dispatching synchronously, violating Puppeteer's expectations. The `setTimeout(..., 0)` ensures each CDP message is processed in a separate macrotask.

#### ExtensionTransport.ts — Session routing fix for `Target.attachedToTarget`

**Before:**
```typescript
if (parsed.sessionId === 'tabTargetSessionId') {
  this.#dispatchResponse({
    method: 'Target.attachedToTarget',
    params: {
      targetInfo: pageTargetInfo,
      sessionId: 'pageTargetSessionId',
    },
  });
```

**After:**
```typescript
if (parsed.sessionId === 'tabTargetSessionId') {
  this.#dispatchResponse({
    method: 'Target.attachedToTarget',
    sessionId: 'tabTargetSessionId',  // <-- ADDED: top-level sessionId
    params: {
      targetInfo: pageTargetInfo,
      sessionId: 'pageTargetSessionId',
    },
  });
```

**Significance:** In CDP flatten mode, the `sessionId` field at the top level of the message (sibling to `method`, `params`, `id`) is what routes the event to the correct session handler. Without the top-level `sessionId: 'tabTargetSessionId'`, the `Target.attachedToTarget` event was being dispatched to the root session instead of the tab target session. This is the core of the "fix the page attach event to happen on the tab target session" mentioned in the PR description.

**Flatten protocol routing rule confirmed:** In flattened CDP session mode, messages are routed by the top-level `sessionId` field. The `params.sessionId` contains the *child* session ID (the newly created session), while the top-level `sessionId` identifies which *parent* session should receive the event.

#### Test Changes — Updated expectations

The test expectation was updated to include the top-level `sessionId`:

**Before:**
```
'{"method":"Target.attachedToTarget","params":{"targetInfo":{"targetId":"pageTargetId","type":"page","title":"page","url":"about:blank","attached":false,"canAccessOpener":false},"sessionId":"pageTargetSessionId"}}'
```

**After:**
```
'{"method":"Target.attachedToTarget","sessionId":"tabTargetSessionId","params":{"targetInfo":{"targetId":"pageTargetId","type":"page","title":"page","url":"about:blank","attached":false,"canAccessOpener":false},"sessionId":"pageTargetSessionId"}}'
```

### Files Changed

- `packages/puppeteer-core/src/cdp/ExtensionTransport.ts` (+5, -1)
- `packages/puppeteer-core/src/cdp/ExtensionTransport.test.ts` (+10, -2)

---

## 4. Issue #3667 — Intercept Target Creation

**URL:** https://github.com/puppeteer/puppeteer/issues/3667  
**Author:** aslushnikov  
**Date:** Dec 13, 2018  
**Title:** Intercept target creation

### Issue Description (aslushnikov)

> "In many ways, users want to intercept targets being created to attach and set them up.
> 
> Usecases:
> * when popup is getting opened, attach to it and enable request interception
> * when a link click opens a new page, set proper device emulation before website is getting loaded
> 
> We might be able to do this with CDP using `Target.setAutoAttach` and `waitForDebugger` option. I'd like this to be scoped to browser context though so that's there's a better flexibility."

### Proposed API

```javascript
await browserContext.setTargetInterception(true);
browserContext.on('targetcreated', async target => {
  if (target.type() !== 'page') {
    await target.resumeLoading();
    return;
  }
  const page = await target.page();
  await page.setViewport({width: 400, height: 400});
  await target.resumeLoading();
});
```

### Key Technical Details

- **`Target.setAutoAttach` + `waitForDebugger`:** The proposed mechanism for intercepting target creation uses CDP's `Target.setAutoAttach` with the `waitForDebugger` option, which pauses new targets until `Runtime.runIfWaitingForDebugger` is sent.
- **Browser Context scoping:** aslushnikov wanted this scoped to browser context for better flexibility.
- This issue is the original feature request that led to the auto-attach infrastructure Puppeteer now uses.

---

## 5. Issue #13251 — page.createCDPSession() Fails in Chrome Extensions

**URL:** https://github.com/puppeteer/puppeteer/issues/13251  
**Author:** lwintermelon  
**Date:** Oct 31, 2024  
**Title:** [Bug]: page.createCDPSession() fails when running Puppeteer in Chrome extensions  
**Labels:** P3, confirmed, upstream  
**Status:** Open

### Issue Description (lwintermelon)

> "Background: Running Puppeteer in Chrome extensions.
> 
> Expectation: Get the CDPSession.
> 
> Reality: When `const target = await page.createCDPSession();` runs, it fails and fires the log below. I also notice a error log **befor** it, I don't know if it's relevant."

### Minimal Reproducible Example

```javascript
import {
  connect,
  ExtensionTransport,
} from 'puppeteer-core/lib/esm/puppeteer/puppeteer-core-browser.js';

const tab = await chrome.tabs.create({ url, });
const browser = await connect({
  transport: await ExtensionTransport.connectTab(tab.id),
});
const [page] = await browser.pages();
const target = await page.createCDPSession(); // try to get the CDPSession.
browser.disconnect();
```

### Protocol Error Logs

**Error 1 — `Target.attachToTarget` with `flatten: true` returns "Not allowed":**

```
puppeteer:protocol:SEND ►: {"method":"Target.attachToTarget","params":{"targetId":"pageTargetId","flatten":true},"id":5}
puppeteer:protocol:RECV ◀: {"id":5,"sessionId":"pageTargetSessionId","method":"Target.attachToTarget","error":{"message":"{\"code\":-32000,\"message\":\"Not allowed\"}"}}
```

**Error 2 — `Runtime.runIfWaitingForDebugger` sent to already-destroyed session:**

```
puppeteer:protocol:SEND ►: {"method":"Runtime.runIfWaitingForDebugger","id":2,"sessionId":"tabTargetSessionId"}
// omit some logs
puppeteer:protocol:RECV ◀: {"id":2,"sessionId":"tabTargetSessionId","method":"Runtime.runIfWaitingForDebugger","error":{"message":"{\"code\":-32001,\"message\":\"Session with given id not found.\"}"}}
```

**Full stack trace:**

```
puppeteer:error: ProtocolError: Protocol error (Runtime.runIfWaitingForDebugger): {"code":-32001,"message":"Session with given id not found."}
    at <instance_members_initializer> (CallbackRegistry.js:89:14)
    at new Callback (CallbackRegistry.js:93:16)
    at CallbackRegistry.create (CallbackRegistry.js:19:26)
    at Connection._rawSend (Connection.js:86:26)
    at CdpCDPSession.send (CDPSession.js:63:33)
    at #onAttachedToTarget (ChromeTargetManager.js:283:21)
    at listener (ChromeTargetManager.js:123:42)
    at mitt.js:36:7
    at Array.map (<anonymous>)
    at Object.emit (mitt.js:35:20)
```

### Key Technical Details

- **`Target.attachToTarget` with `flatten: true`:** Puppeteer sends `Target.attachToTarget` with `flatten: true` to create a CDP session. In Chrome extensions context, this returns `{-32000, "Not allowed"}`, indicating the chrome.debugger API restricts this operation.
- **Session lifecycle:** The `tabTargetSessionId` session is already destroyed by the time `Runtime.runIfWaitingForDebugger` is sent to it, resulting in `{-32001, "Session with given id not found."}`.
- **Error chain:** The failure cascades — first the page session attach fails with "Not allowed", then the `#onAttachedToTarget` handler in `ChromeTargetManager.js` tries to send `Runtime.runIfWaitingForDebugger` to a session that no longer exists.
- **Files involved in error chain:** `Connection.js:86` (`_rawSend`), `CDPSession.js:63` (`send`), `ChromeTargetManager.js:283` (`#onAttachedToTarget`), `CallbackRegistry.js:19` (`create`)

### OrKoN Comment (Oct 31, 2024)

> "It is likely restricted by the chrome.debugger API:"

With link to Chromium source: https://source.chromium.org/chromium/chromium/src/+/main:content/browser/devtools/protocol/target_handler.cc;l=1071;drc=6e77e262cd29e63107c61db6ab140d8433dd77a9

**Labels applied:** upstream, confirmed, P3 — indicating this is a Chromium-level restriction, not a Puppeteer bug.

---

## 6. Issue #10153 — Protocol Error Target.setAutoAttach Target Closed

**URL:** https://github.com/puppeteer/puppeteer/issues/10153  
**Author:** ernst77  
**Date:** May 10, 2023  
**Title:** [Bug]: Protocol error (Target.setAutoAttach): Target closed  
**Status:** Closed (completed)

### Issue Description (ernst77)

> "Recently updated puppeteer.js to v20+ (all versions have the same issue)
> And from time to time I get
> ProtocolError: Protocol error (Target.setAutoAttach): Target closed
> 
> I run Puppeteer in Docker Alpine image
> node - v19.7.0 puppeteer@20.1.2 Chromium 112.0.5615.165
> 
> We mainly use puppeteer for pdf generation and this issue causes a lot of headaches...
> Restarting it sometimes works sometimes does not... Have no idea how to solve it as it seems random and has no pattern.
> I tried many solutions suggested with "Target closed", does not seem to take any effect.
> Any workaround or hack is helpful."

### Puppeteer Configuration

```
'--headless', '--disable-web-security', '--no-sandbox', '--disable-setuid-sandbox',
'--disable-dev-shm-usage', '--disable-accelerated-2d-canvas', '--no-first-run',
'--no-zygote', '--single-process', '--disable-gpu', usePipe: true,
disableJavascript: true, waitUntil: ["networkidle2", "domcontentloaded", "load"]
```

### Full Stack Trace

```
ProtocolError: Protocol error (Target.setAutoAttach): Target closed
    at new Callback (/var/www/html/node_modules/puppeteer-core/lib/cjs/puppeteer/common/Connection.js:61:35)
    at CallbackRegistry.create (/var/www/html/node_modules/puppeteer-core/lib/cjs/puppeteer/common/Connection.js:106:26)
    at Connection._rawSend (/var/www/html/node_modules/puppeteer-core/lib/cjs/puppeteer/common/Connection.js:216:26)
    at Connection.send (/var/www/html/node_modules/puppeteer-core/lib/cjs/puppeteer/common/Connection.js:210:21)
    at ChromeTargetManager.initialize (/var/www/html/node_modules/puppeteer-core/lib/cjs/puppeteer/common/ChromeTargetManager.js:242:82)
    at CDPBrowser._attach (/var/www/html/node_modules/puppeteer-core/lib/cjs/puppeteer/common/Browser.js:157:76)
    at CDPBrowser._create (/var/www/html/node_modules/puppeteer-core/lib/cjs/puppeteer/common/Browser.js:50:23)
```

### Debug Protocol Trace (from ernst77's debug output, May 11, 2023)

**Initialization sequence that fails:**

```
2023-05-11T16:17:03.844Z puppeteer:protocol:SEND ► [ '{"method":"Target.setDiscoverTargets","params":{"discover":true,"filter":[{"type":"tab","exclude":true},{}]},"id":1}' ]
2023-05-11T16:17:03.844Z puppeteer:protocol:SEND ► [ '{"method":"Target.setAutoAttach","params":{"waitForDebuggerOnStart":true,"flatten":true,"autoAttach":true},"id":2}' ]
```

**Then Chromium crashes with ECONNRESET:**

```
2023-05-11T16:17:05.388Z puppeteer:error [ Error: read ECONNRESET at Pipe.onStreamRead (node:internal/stream_base_commons:217:20) {
  errno: -104,
  code: 'ECONNRESET',
  syscall: 'read'
} ]
```

**Which causes both pending commands to fail:**

```
ProtocolError: Protocol error (Target.setDiscoverTargets): Target closed
    at new Callback (Connection.js:61:35)
    at CallbackRegistry.create (Connection.js:106:26)
    at Connection._rawSend (Connection.js:216:26)
    at Connection.send (Connection.js:210:21)
    at new ChromeTargetManager (ChromeTargetManager.js:234:14)
    at new CDPBrowser (Browser.js:140:69)
    at CDPBrowser._create (Browser.js:49:25)
    at ChromeLauncher.launch (ProductLauncher.js:144:61)

ProtocolError: Protocol error (Target.setAutoAttach): Target closed
    at new Callback (Connection.js:61:35)
    at CallbackRegistry.create (Connection.js:106:26)
    at Connection._rawSend (Connection.js:216:26)
    at Connection.send (Connection.js:210:21)
    at ChromeTargetManager.initialize (ChromeTargetManager.js:242:82)
    at CDPBrowser._attach (Browser.js:157:76)
    at CDPBrowser._create (Browser.js:50:23)
```

### OrKoN's Debugging Comments

**OrKoN (May 10, 2023):**
> "Is there any chance that you are running out of memory and pages crash?"

**OrKoN (May 10, 2023):**
> "The error might happen if a page has been shut down during the initialisation of Puppeteer. Do you open/close pages concurrently on a shared browser instance? Or do you have one Puppeteer/one browser instance?"

**OrKoN (May 10, 2023):**
> "Also, note that v20.1.2 has only been tested with Chrome for Testing 113.0.5672.63 builds and you seem to be using a slightly older build (112.0.5615.165)."

**OrKoN (May 10, 2023):**
> "Could you collect the following information for debugging? Run with `dumpio` attribute for launch and with the env var `DEBUG=puppeteer:*` to get CDP traffic when the issue happens."

**OrKoN (May 11, 2023) — Workaround suggestion:**
> "hmm... I am curious if you see the same issue if you would switch to the remote-debugging-port? e.g., `usePipe: false`"

**OrKoN (May 11, 2023) — Related Chromium issues:**
> "I see a bunch of issues filed about that [chromium bug #1440951] [nodejs/help#3220] but tbh I am not sure what the root cause is"

**OrKoN (May 11, 2023) — Dbus hypothesis:**
> "Another step would be to see if the dbus service is running on the system. Perhaps it is crashing or disabled?"

**OrKoN (May 11, 2023):**
> "I am not sure, it is a sort of low-level thing in Chromium and I am not sure when exactly dbus is needed. From other reports it does not look like it is always used but other reports mention deterministic failure on Alpine."

### Root Cause (ernst77, May 16, 2023)

> "Indeed it was an issue with `Dbus` my root directory was read-only this caused issues with dbus not being able to make a socket... Still weird why it sometimes worked...
> P.S. chatgpt helped with this one :D"

### Key Technical Details

- **`Target.setAutoAttach` with `flatten: true` and `autoAttach: true`:** Puppeteer's `ChromeTargetManager.initialize()` sends `Target.setAutoAttach` with these parameters during browser initialization. If Chromium crashes (due to Dbus/pipe issues), the pending command callback resolves with "Target closed".
- **`Target.setDiscoverTargets` with filter:** Also sent during initialization with filter `[{'type': 'tab', 'exclude': true}, {}]` — excludes tab-type targets from discovery.
- **Error propagation:** The "Target closed" error originates from `Connection._rawSend` / `Connection.send` when the underlying transport (pipe) is disconnected (ECONNRESET).
- **`--single-process` + `--no-zygote` + `usePipe: true`:** This combination in Alpine/Docker was problematic due to Dbus dependencies.
- **Workaround:** `usePipe: false` (switch to remote-debugging-port) may avoid the pipe-related crashes.

---

## Cross-Cutting Themes

### Flatten Protocol Session Routing

1. **In CDP flatten mode, `sessionId` is a top-level field** in the JSON-RPC message (sibling to `id`, `method`, `params`), NOT nested inside `params`.
2. **Session routing in Connection:** When an incoming message has `object.sessionId`, Puppeteer's `Connection` routes it to `this.#sessions.get(object.sessionId).onMessage(object)`. Without the top-level sessionId, messages go to the root session.
3. **PR #14400 confirmed this routing rule:** The `Target.attachedToTarget` event needed `sessionId: 'tabTargetSessionId'` at the top level to be routed to the correct parent session. The `params.sessionId` contains the child session ID.
4. **Sessions are created via `Target.attachToTarget` with `flatten: true`** (PR #6863, Issue #13251).

### Session Lifecycle & Destruction

1. **Session creation:** `Target.attachToTarget` with `flatten: true` creates a flattened CDP session. The response includes the `sessionId`.
2. **Session destruction errors:** If a session is destroyed before `Runtime.runIfWaitingForDebugger` is sent (Issue #13251), CDP returns `{-32001, "Session with given id not found."}`.
3. **Chrome extension restrictions:** The `chrome.debugger` API restricts `Target.attachToTarget` with `flatten: true` in extension contexts, returning `{-32000, "Not allowed"}` (Issue #13251, OrKoN's comment pointing to `target_handler.cc`).

### Task Dispatch in ExtensionTransport

1. **PR #14400:** Puppeteer expects each CDP message to be dispatched in a separate JS task. `ExtensionTransport.#dispatchResponse` was dispatching synchronously, unlike other transports (pipe, WebSocket) which use the event loop.
2. **Fix:** Wrapping `this.onmessage?.(JSON.stringify(message))` in `setTimeout(() => { ... }, 0)` ensures each message is dispatched as a separate macrotask.
3. **Comment in code:** `// Dispatch in a new task like other transports.`

### Auto-Attach & Target Discovery

1. **`Target.setAutoAttach`** with `{ autoAttach: true, flatten: true, waitForDebuggerOnStart: true }` is the standard pattern for auto-attaching to new targets (PR #6863, Issue #10153).
2. **`Target.setDiscoverTargets`** with filter `[{'type': 'tab', 'exclude': true}, {}]` is used during initialization to discover non-tab targets (Issue #10153).
3. **The `sessionattached` event** (PR #6863) provides a way to discover and listen to events from subtarget sessions created by auto-attach.
4. **`Target.setAutoAttach` filter parameter** can be used to selectively auto-attach to specific target types (e.g., only iframes).
5. **`Target closed` errors** during `Target.setAutoAttach` indicate Chromium process crashes (Issue #10153), often due to infrastructure issues (Dbus, Alpine/Docker, pipe transport).

---

*Research completed: 2026-04-16*  
*Sources: GitHub puppeteer/puppeteer repository*
