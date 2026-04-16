# Puppeteer CDP Session Management Research - Part 2

> Source code analysis, additional GitHub issues/PRs, and blog findings
> Research date: 2026-04-16
> Cross-reference: puppeteer_research_part1.md, cdp_event_system_research.md

---

## Table of Contents

1. [Source Code Analysis](#1-source-code-analysis)
   - [Connection.ts](#11-connectionts)
   - [CdpSession.ts](#12-cdpsessionts)
   - [TargetManager.ts](#13-targetmanagerts)
2. [Additional GitHub Issues/PRs](#2-additional-github-issuesprs)
3. [Blog Findings](#3-blog-findings)
4. [Synthesized Insights](#4-synthesized-insights)

---

## 1. Source Code Analysis

**IMPORTANT**: File names have changed from earlier Puppeteer versions:
- `CDPSession.ts` → `CdpSession.ts`
- `ChromeTargetManager.ts` → `TargetManager.ts`

All source URLs use the `main` branch:
- https://github.com/puppeteer/puppeteer/blob/main/packages/puppeteer-core/src/cdp/Connection.ts
- https://github.com/puppeteer/puppeteer/blob/main/packages/puppeteer-core/src/cdp/CdpSession.ts
- https://github.com/puppeteer/puppeteer/blob/main/packages/puppeteer-core/src/cdp/TargetManager.ts

Raw content URLs:
- https://raw.githubusercontent.com/puppeteer/puppeteer/main/packages/puppeteer-core/src/cdp/Connection.ts
- https://raw.githubusercontent.com/puppeteer/puppeteer/main/packages/puppeteer-core/src/cdp/CdpSession.ts
- https://raw.githubusercontent.com/puppeteer/puppeteer/main/packages/puppeteer-core/src/cdp/TargetManager.ts

---

### 1.1 Connection.ts

**File URL**: https://raw.githubusercontent.com/puppeteer/puppeteer/main/packages/puppeteer-core/src/cdp/Connection.ts
**License**: Copyright 2017 Google Inc., Apache-2.0

#### Class: `Connection extends EventEmitter<CDPSessionEvents>`

##### Private Fields

~~~typescript
#url: string;
#transport: ConnectionTransport;
#delay: number;
#timeout: number;
#sessions = new Map<string, CdpCDPSession>();
#closed = false;
#manuallyAttached = new Set<string>();
#callbacks: CallbackRegistry;
#rawErrors = false;
#idGenerator: GetIdFn;
~~~

##### Session Creation, Storage, and Routing

Sessions are stored in a `Map<string, CdpCDPSession>` keyed by session ID.

**Automatic creation** happens in `onMessage()` when `Target.attachedToTarget` is received:

~~~typescript
if (object.method === 'Target.attachedToTarget') {
  const sessionId = object.params.sessionId;
  const session = new CdpCDPSession(
    this,
    object.params.targetInfo.type,
    sessionId,
    object.sessionId,
    this.#rawErrors,
  );
  this.#sessions.set(sessionId, session);
  this.emit(CDPSessionEvent.SessionAttached, session);
  const parentSession = this.#sessions.get(object.sessionId);
  if (parentSession) {
    parentSession.emit(CDPSessionEvent.SessionAttached, session);
  }
}
~~~

**Manual creation** via `_createSession()`:

~~~typescript
async _createSession(
  targetInfo: {targetId: string},
  isAutoAttachEmulated = true,
): Promise<CdpCDPSession> {
  if (!isAutoAttachEmulated) {
    this.#manuallyAttached.add(targetInfo.targetId);
  }
  const {sessionId} = await this.send('Target.attachToTarget', {
    targetId: targetInfo.targetId,
    flatten: true,
  });
  this.#manuallyAttached.delete(targetInfo.targetId);
  const session = this.#sessions.get(sessionId);
  if (!session) {
    throw new Error('CDPSession creation failed.');
  }
  return session;
}
~~~

Note: `_createSession` always sends `flatten: true`. The session is already in the `#sessions` map because `onMessage` handles the `Target.attachedToTarget` response automatically.

**Routing** in `onMessage()`:

~~~typescript
if (object.sessionId) {
  const session = this.#sessions.get(object.sessionId);
  if (session) {
    session.onMessage(object);
  }
} else if (object.id) {
  if (object.error) {
    if (this.#rawErrors) {
      this.#callbacks.rejectRaw(object.id, object.error);
    } else {
      this.#callbacks.reject(
        object.id,
        createProtocolErrorMessage(object),
        object.error.message,
      );
    }
  } else {
    this.#callbacks.resolve(object.id, object.result);
  }
} else {
  this.emit(object.method, object.params);
}
~~~

Routing priority: `sessionId` → `id` (command response) → `method` (connection-level event)

##### Event Handling and Buffering

The `#delay` field provides intentional message buffering for testing:

~~~typescript
protected async onMessage(message: string): Promise<void> {
  if (this.#delay) {
    await new Promise(r => {
      return setTimeout(r, this.#delay);
    });
  }
  debugProtocolReceive(message);
  const object = JSON.parse(message);
  // ... routing logic
}
~~~

##### Session Detachment and Destruction

**Detachment** handled in `onMessage()` when `Target.detachedFromTarget` is received:

~~~typescript
} else if (object.method === 'Target.detachedFromTarget') {
  const session = this.#sessions.get(object.params.sessionId);
  if (session) {
    session.onClosed();
    this.#sessions.delete(object.params.sessionId);
    this.emit(CDPSessionEvent.SessionDetached, session);
    const parentSession = this.#sessions.get(object.sessionId);
    if (parentSession) {
      parentSession.emit(CDPSessionEvent.SessionDetached, session);
    }
  }
}
~~~

**Connection-level close** iterates all sessions:

~~~typescript
#onClose(): void {
  if (this.#closed) {
    return;
  }
  this.#closed = true;
  this.#transport.onmessage = undefined;
  this.#transport.onclose = undefined;
  this.#callbacks.clear();
  for (const session of this.#sessions.values()) {
    session.onClosed();
  }
  this.#sessions.clear();
  this.emit(CDPSessionEvent.Disconnected, undefined);
}
~~~

##### Flatten Mode Implementation

Flatten mode is not implemented in Connection.ts itself; it is enabled by passing `flatten: true` in `Target.attachToTarget` and `Target.setAutoAttach` commands. The effect is that CDP messages from nested targets are delivered at the connection level with a top-level `sessionId` property, enabling simple `#sessions.get(object.sessionId)` routing rather than recursive nested session hierarchies.

##### Key Code Comments

~~~typescript
// There is only ever 1 param arg passed, but the Protocol defines it as an
// array of 0 or 1 items See this comment:
// https://github.com/ChromeDevTools/devtools-protocol/pull/113#issuecomment-412603285
// which explains why the protocol defines the params this way for better
// type-inference.
// So now we check if there are any params or not and deal with them accordingly.
~~~

##### Key Methods Summary

| Method | Purpose |
|--------|----------|
| `fromSession(session)` | Static: retrieve Connection from a CDPSession |
| `session(sessionId)` | Get session by ID from internal map |
| `send(method, params, options)` | Send command on main connection (no session) |
| `_rawSend(callbacks, method, params, sessionId, options)` | Core: stringify message, assign ID, send via transport |
| `createSession(targetInfo)` | Public: attach to target, return CDPSession |
| `_createSession(targetInfo, isAutoAttachEmulated)` | Internal: attach with auto-attach flag tracking |
| `isAutoAttached(targetId)` | Check if target was auto-attached (not in #manuallyAttached) |
| `dispose()` / `#onClose()` | Close connection, clear callbacks, close all sessions |
| `getPendingProtocolErrors()` | Collect all unresolved protocol errors |

---

### 1.2 CdpSession.ts

**File URL**: https://raw.githubusercontent.com/puppeteer/puppeteer/main/packages/puppeteer-core/src/cdp/CdpSession.ts
**License**: Copyright 2017 Google Inc., Apache-2.0

#### Class: `CdpCDPSession extends CDPSession`

##### Private Fields

~~~typescript
#sessionId: string;
#targetType: string;
#callbacks: CallbackRegistry;
#connection: Connection;
#parentSessionId?: string;
#target?: CdpTarget;
#rawErrors = false;
#detached = false;
~~~

##### Key Code Comments

**On parent session for DevTools pages:**

~~~typescript
override parentSession(): CDPSession | undefined {
  if (!this.#parentSessionId) {
    // In some cases, e.g., DevTools pages there is no parent session. In this
    // case, we treat the current session as the parent session.
    return this;
  }
  const parent = this.#connection?.session(this.#parentSessionId);
  return parent ?? undefined;
}
~~~

**On detach behavior:**

~~~typescript
/**
 * Detaches the cdpSession from the target. Once detached, the cdpSession object
 * won't emit any events and can't be used to send messages.
 */
override async detach(): Promise<void> {
  if (this.detached) {
    throw new Error(
      `Session already detached. Most likely the ${this.#targetType} has been closed.`,
    );
  }
  await this.#connection.send('Target.detachFromTarget', {
    sessionId: this.#sessionId,
  });
  this.#detached = true;
}
~~~

**On the `detached` getter (exposed via PR #13615):**

~~~typescript
override get detached(): boolean {
  return this.#connection._closed || this.#detached;
}
~~~

##### Message Sending

~~~typescript
override send<T extends keyof ProtocolMapping.Commands>(
  method: T,
  params?: ProtocolMapping.Commands[T]['paramsType'][0],
  options?: CommandOptions,
): Promise<ProtocolMapping.Commands[T]['returnType']> {
  if (this.detached) {
    return Promise.reject(
      new TargetCloseError(
        `Protocol error (${method}): Session closed. Most likely the ${this.#targetType} has been closed.`,
      ),
    );
  }
  return this.#connection._rawSend(
    this.#callbacks,
    method,
    params,
    this.#sessionId,
    options,
  );
}
~~~

Key: `send` delegates to `Connection._rawSend` passing `this.#sessionId`, so the message is properly addressed.

##### Event Handling (onMessage)

~~~typescript
onMessage(object: {
  id?: number;
  method: keyof CDPEvents;
  params: CDPEvents[keyof CDPEvents];
  error: {message: string; data: any; code: number};
  result?: any;
}): void {
  if (object.id) {
    if (object.error) {
      if (this.#rawErrors) {
        this.#callbacks.rejectRaw(object.id, object.error);
      } else {
        this.#callbacks.reject(
          object.id,
          createProtocolErrorMessage(object),
          object.error.message,
        );
      }
    } else {
      this.#callbacks.resolve(object.id, object.result);
    }
  } else {
    assert(!object.id);
    this.emit(object.method, object.params);
  }
}
~~~

Messages with `id` → command response (resolve/reject callback). Messages without `id` → event notification (emit on EventEmitter).

##### Session Closure

~~~typescript
onClosed(): void {
  this.#callbacks.clear();
  this.#detached = true;
  this.emit(CDPSessionEvent.Disconnected, undefined);
}