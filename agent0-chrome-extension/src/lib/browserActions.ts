/**
 * Browser Action Execution Engine
 * Core DOM manipulation functions for executing browser actions on the page.
 * Runs in the content script context (page DOM access).
 */

import { ActionCommand, ActionParams, ElementSelector, ActionResult } from './actionProtocol';

/** Error codes for action failures */
export const ActionErrorCodes = {
  ELEMENT_NOT_FOUND: 'ELEMENT_NOT_FOUND',
  ELEMENT_NOT_INTERACTABLE: 'ELEMENT_NOT_INTERACTABLE',
  NAVIGATION_FAILED: 'NAVIGATION_FAILED',
  SCRIPT_ERROR: 'SCRIPT_ERROR',
  TIMEOUT: 'TIMEOUT',
  INVALID_PARAMS: 'INVALID_PARAMS',
  UNKNOWN_COMMAND: 'UNKNOWN_COMMAND',
  SELECTOR_INVALID: 'SELECTOR_INVALID',
  ACTION_BLOCKED: 'ACTION_BLOCKED',
} as const;

/**
 * Find an element using various selector strategies with fallback
 */
export function findElement(selector: string | ElementSelector): Element | null {
  // Normalize string selector to ElementSelector
  const sel: ElementSelector = typeof selector === 'string'
    ? { css: selector, strategy: 'css' }
    : selector;

  // Try each strategy in order of specificity
  if (sel.css) {
    try {
      const el = document.querySelector(sel.css);
      if (el) return el;
    } catch {
      // Invalid CSS selector - try fallback
    }
  }

  if (sel.xpath) {
    try {
      const result = document.evaluate(
        sel.xpath,
        document,
        null,
        XPathResult.FIRST_ORDERED_NODE_TYPE,
        null
      );
      if (result.singleNodeValue instanceof Element) return result.singleNodeValue;
    } catch {
      // Invalid XPath
    }
  }

  if (sel.ariaLabel) {
    const el = document.querySelector(`[aria-label="${CSS.escape(sel.ariaLabel)}"]`)
      || document.querySelector(`[aria-label~="${CSS.escape(sel.ariaLabel)}"]`);
    if (el) return el;
    // Fallback: search by title attribute
    const byTitle = document.querySelector(`[title="${CSS.escape(sel.ariaLabel)}"]`);
    if (byTitle) return byTitle;
  }

  if (sel.text) {
    // Find element by visible text content
    const allElements = document.querySelectorAll('button, a, label, span, div, p, h1, h2, h3, h4, h5, h6, li, option');
    const lowerText = sel.text.toLowerCase();
    for (const el of allElements) {
      if (el.textContent?.toLowerCase().trim().includes(lowerText)) {
        // Prefer exact matches and smaller elements
        if (el.textContent?.toLowerCase().trim() === lowerText) return el;
      }
    }
    // Partial match fallback
    for (const el of allElements) {
      if (el.textContent?.toLowerCase().trim().includes(lowerText)) {
        return el;
      }
    }
  }

  return null;
}

/**
 * Dispatch mouse events properly for click simulation
 */
function dispatchMouseEvents(element: Element, eventType: string = 'click'): void {
  const events = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', eventType];
  for (const eventName of events) {
    const event = new MouseEvent(eventName, {
      bubbles: true,
      cancelable: true,
      view: window,
    });
    element.dispatchEvent(event);
  }
}

/**
 * Click on an element
 */
export function clickElement(selector: string | ElementSelector): ActionResult {
  const element = findElement(selector);
  if (!element) {
    return {
      action_id: '',
      success: false,
      error: {
        code: ActionErrorCodes.ELEMENT_NOT_FOUND,
        message: `Element not found: ${JSON.stringify(selector)}`,
      },
    };
  }

  if (!(element instanceof HTMLElement)) {
    return {
      action_id: '',
      success: false,
      error: {
        code: ActionErrorCodes.ELEMENT_NOT_INTERACTABLE,
        message: 'Element is not an HTMLElement',
      },
    };
  }

  // Scroll into view first
  element.scrollIntoView({ behavior: 'instant', block: 'center' });

  // Focus the element
  if (element instanceof HTMLButtonElement || element instanceof HTMLAnchorElement || element instanceof HTMLInputElement) {
    element.focus();
  }

  // Dispatch events
  dispatchMouseEvents(element, 'click');
  // Also call native click as backup
  element.click();

  return {
    action_id: '',
    success: true,
    result: {
      tagName: element.tagName,
      text: element.textContent?.slice(0, 100),
    },
  };
}

/**
 * Type text into an input field
 */
export function typeText(selector: string | ElementSelector, text: string, clear: boolean = false): ActionResult {
  const element = findElement(selector);
  if (!element) {
    return {
      action_id: '',
      success: false,
      error: {
        code: ActionErrorCodes.ELEMENT_NOT_FOUND,
        message: `Element not found: ${JSON.stringify(selector)}`,
      },
    };
  }

  if (!(element instanceof HTMLInputElement) && !(element instanceof HTMLTextAreaElement)) {
    // Check for contenteditable
    if (!(element instanceof HTMLElement && element.isContentEditable)) {
      return {
        action_id: '',
        success: false,
        error: {
          code: ActionErrorCodes.ELEMENT_NOT_INTERACTABLE,
          message: `Element is not an input field: ${element.tagName}`,
        },
      };
    }
  }

  const htmlElement = element as HTMLElement;
  htmlElement.scrollIntoView({ behavior: 'instant', block: 'center' });
  htmlElement.focus();

  if (clear && htmlElement instanceof HTMLInputElement) {
    // Use native setter to clear (works with React)
    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype, 'value'
    )?.set;
    if (nativeInputValueSetter) {
      nativeInputValueSetter.call(htmlElement, '');
    } else {
      htmlElement.value = '';
    }
    htmlElement.dispatchEvent(new Event('input', { bubbles: true }));
    htmlElement.dispatchEvent(new Event('change', { bubbles: true }));
  } else if (clear && htmlElement instanceof HTMLTextAreaElement) {
    const nativeTextareaValueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype, 'value'
    )?.set;
    if (nativeTextareaValueSetter) {
      nativeTextareaValueSetter.call(htmlElement, '');
    } else {
      htmlElement.value = '';
    }
    htmlElement.dispatchEvent(new Event('input', { bubbles: true }));
    htmlElement.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // Type character by character for React compatibility
  if (htmlElement instanceof HTMLInputElement || htmlElement instanceof HTMLTextAreaElement) {
    const prototype = htmlElement instanceof HTMLInputElement
      ? window.HTMLInputElement.prototype
      : window.HTMLTextAreaElement.prototype;
    const nativeSetter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
    const currentValue = htmlElement.value;
    const newValue = clear ? text : currentValue + text;

    if (nativeSetter) {
      nativeSetter.call(htmlElement, newValue);
    } else {
      htmlElement.value = newValue;
    }
  } else if (htmlElement.isContentEditable) {
    htmlElement.textContent = (htmlElement.textContent || '') + text;
  }

  // Dispatch input events
  htmlElement.dispatchEvent(new Event('input', { bubbles: true }));
  htmlElement.dispatchEvent(new Event('change', { bubbles: true }));
  // Keyboard events for good measure
  htmlElement.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }));
  htmlElement.dispatchEvent(new KeyboardEvent('keypress', { bubbles: true }));
  htmlElement.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));

  return {
    action_id: '',
    success: true,
    result: {
      value: htmlElement instanceof HTMLInputElement || htmlElement instanceof HTMLTextAreaElement
        ? htmlElement.value
        : htmlElement.textContent?.slice(0, 200),
    },
  };
}

/**
 * Navigate to a URL
 */
export function navigateTo(url: string): ActionResult {
  try {
    window.location.href = url;
    return {
      action_id: '',
      success: true,
      result: { url },
    };
  } catch (err) {
    return {
      action_id: '',
      success: false,
      error: {
        code: ActionErrorCodes.NAVIGATION_FAILED,
        message: `Navigation failed: ${(err as Error).message}`,
      },
    };
  }
}

/**
 * Scroll the page in a direction
 */
export function scrollPage(
  direction: 'up' | 'down' | 'left' | 'right' | 'top' | 'bottom' = 'down',
  amount: number = 300
): ActionResult {
  const scrollOptions: ScrollToOptions = {};

  switch (direction) {
    case 'up':
      scrollOptions.top = -amount;
      break;
    case 'down':
      scrollOptions.top = amount;
      break;
    case 'left':
      scrollOptions.left = -amount;
      break;
    case 'right':
      scrollOptions.left = amount;
      break;
    case 'top':
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return { action_id: '', success: true, result: { direction, position: 'top' } };
    case 'bottom':
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
      return { action_id: '', success: true, result: { direction, position: 'bottom' } };
  }

  window.scrollBy({ ...scrollOptions, behavior: 'smooth' });

  return {
    action_id: '',
    success: true,
    result: { direction, amount },
  };
}

/**
 * Select an option in a dropdown
 */
export function selectOption(selector: string | ElementSelector, value: string): ActionResult {
  const element = findElement(selector);
  if (!element) {
    return {
      action_id: '',
      success: false,
      error: {
        code: ActionErrorCodes.ELEMENT_NOT_FOUND,
        message: `Select element not found: ${JSON.stringify(selector)}`,
      },
    };
  }

  if (!(element instanceof HTMLSelectElement)) {
    return {
      action_id: '',
      success: false,
      error: {
        code: ActionErrorCodes.ELEMENT_NOT_INTERACTABLE,
        message: `Element is not a select: ${element.tagName}`,
      },
    };
  }

  element.value = value;
  element.dispatchEvent(new Event('change', { bubbles: true }));

  return {
    action_id: '',
    success: true,
    result: { value: element.value },
  };
}

/**
 * Hover over an element
 */
export function hoverElement(selector: string | ElementSelector): ActionResult {
  const element = findElement(selector);
  if (!element) {
    return {
      action_id: '',
      success: false,
      error: {
        code: ActionErrorCodes.ELEMENT_NOT_FOUND,
        message: `Element not found: ${JSON.stringify(selector)}`,
      },
    };
  }

  element.scrollIntoView({ behavior: 'instant', block: 'center' });

  const events = ['pointerenter', 'mouseenter', 'pointerover', 'mouseover', 'pointermove', 'mousemove'];
  for (const eventName of events) {
    element.dispatchEvent(new MouseEvent(eventName, {
      bubbles: true,
      cancelable: true,
      view: window,
    }));
  }

  return {
    action_id: '',
    success: true,
    result: { tagName: element.tagName },
  };
}

/**
 * Wait for an element to appear
 */
export async function waitForElement(
  selector: string | ElementSelector,
  timeout: number = 5000
): Promise<ActionResult> {
  const startTime = Date.now();

  while (Date.now() - startTime < timeout) {
    const element = findElement(selector);
    if (element) {
      return {
        action_id: '',
        success: true,
        result: {
          found: true,
          tagName: element.tagName,
          waitTime: Date.now() - startTime,
        },
      };
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  return {
    action_id: '',
    success: false,
    error: {
      code: ActionErrorCodes.TIMEOUT,
      message: `Element not found within ${timeout}ms: ${JSON.stringify(selector)}`,
    },
  };
}

/**
 * Extract data from an element
 */
export function extractData(
  selector: string | ElementSelector,
  attribute?: string
): ActionResult {
  const element = findElement(selector);
  if (!element) {
    return {
      action_id: '',
      success: false,
      error: {
        code: ActionErrorCodes.ELEMENT_NOT_FOUND,
        message: `Element not found: ${JSON.stringify(selector)}`,
      },
    };
  }

  let data: string;
  if (attribute) {
    data = element.getAttribute(attribute) || '';
  } else {
    data = element.textContent?.trim() || '';
  }

  return {
    action_id: '',
    success: true,
    result: { data, attribute: attribute || 'textContent' },
  };
}

/**
 * Execute JavaScript safely
 */
export function evaluateScript(script: string): ActionResult {
  try {
    const result = new Function('return (' + script + ')')();
    return {
      action_id: '',
      success: true,
      result: result === undefined ? null : result,
    };
  } catch (err) {
    return {
      action_id: '',
      success: false,
      error: {
        code: ActionErrorCodes.SCRIPT_ERROR,
        message: `Script execution error: ${(err as Error).message}`,
      },
    };
  }
}

/**
 * Capture a page snapshot (DOM tree, accessibility info, form data)
 */
export function captureSnapshot(): ActionResult {
  // Get visible text
  const visibleText = document.body?.innerText?.slice(0, 10000) || '';

  // Get form data
  const formData: Record<string, string> = {};
  const inputs = document.querySelectorAll('input, textarea, select');
  inputs.forEach((el, i) => {
    const htmlEl = el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
    const name = htmlEl.name || htmlEl.id || `unnamed_${i}`;
    const type = htmlEl instanceof HTMLInputElement ? htmlEl.type : htmlEl.tagName.toLowerCase();
    if (type === 'password') {
      formData[name] = '***'; // Don't capture passwords
    } else {
      formData[name] = htmlEl.value?.slice(0, 500) || '';
    }
  });

  // Get interactive elements for action targeting
  const interactiveElements: Array<{ tag: string; selector: string; text: string; type?: string }> = [];
  const clickableSelectors = [
    'a[href]', 'button', 'input[type="submit"]', 'input[type="button"]',
    '[role="button"]', '[role="link"]', 'select', '[onclick]',
    'input[type="text"]', 'input[type="email"]', 'input[type="search"]',
    'input[type="number"]', 'textarea', '[contenteditable="true"]',
  ];

  clickableSelectors.forEach(sel => {
    document.querySelectorAll(sel).forEach((el, i) => {
      const htmlEl = el as HTMLElement;
      if (interactiveElements.length >= 50) return; // Cap at 50 elements
      const cssSelector = buildCssSelector(htmlEl);
      interactiveElements.push({
        tag: htmlEl.tagName.toLowerCase(),
        selector: cssSelector,
        text: htmlEl.textContent?.trim().slice(0, 50) || '',
        type: htmlEl instanceof HTMLInputElement ? htmlEl.type : undefined,
      });
    });
  });

  // Get page metadata
  const meta = {
    url: window.location.href,
    title: document.title,
    description: document.querySelector('meta[name="description"]')?.getAttribute('content'),
    viewport: {
      width: window.innerWidth,
      height: window.innerHeight,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
    },
  };

  return {
    action_id: '',
    success: true,
    result: {
      meta,
      visibleText,
      formData,
      interactiveElements,
    },
  };
}

/**
 * Build a CSS selector for an element
 */
function buildCssSelector(element: HTMLElement): string {
  // ID selector is most specific
  if (element.id) {
    return `#${CSS.escape(element.id)}`;
  }

  // Try name attribute
  if (element instanceof HTMLInputElement && element.name) {
    return `${element.tagName.toLowerCase()}[name="${CSS.escape(element.name)}"]`;
  }

  // Build from tag + classes + position
  const tag = element.tagName.toLowerCase();
  const classes = Array.from(element.classList).slice(0, 2);
  if (classes.length > 0) {
    const selector = `${tag}.${classes.map(c => CSS.escape(c)).join('.')}`;
    // Check if unique
    if (document.querySelectorAll(selector).length === 1) {
      return selector;
    }
    // Add nth-child
    const parent = element.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children).filter(c => c.tagName === element.tagName);
      const index = siblings.indexOf(element) + 1;
      return `${selector}:nth-child(${index})`;
    }
  }

  // Fallback: tag with aria-label
  const ariaLabel = element.getAttribute('aria-label');
  if (ariaLabel) {
    return `${tag}[aria-label="${CSS.escape(ariaLabel)}"]`;
  }

  // Last resort: tag with text content hint
  const text = element.textContent?.trim().slice(0, 30);
  if (text) {
    return `${tag} (text: "${text}")`;
  }

  return tag;
}

/**
 * Navigate back
 */
export function goBack(): ActionResult {
  window.history.back();
  return { action_id: '', success: true, result: { action: 'go_back' } };
}

/**
 * Navigate forward
 */
export function goForward(): ActionResult {
  window.history.forward();
  return { action_id: '', success: true, result: { action: 'go_forward' } };
}

/**
 * Reload the page
 */
export function reload(): ActionResult {
  window.location.reload();
  return { action_id: '', success: true, result: { action: 'reload' } };
}

/**
 * Execute an action by command name
 */
export async function executeAction(
  command: ActionCommand,
  params: ActionParams
): Promise<ActionResult> {
  switch (command) {
    case ActionCommand.Click:
      if (!params.selector) return makeError(ActionErrorCodes.INVALID_PARAMS, 'Missing selector for click');
      return clickElement(params.selector);

    case ActionCommand.Type:
      if (!params.selector) return makeError(ActionErrorCodes.INVALID_PARAMS, 'Missing selector for type');
      return typeText(params.selector, params.text || '', params.clear);

    case ActionCommand.Navigate:
      if (!params.url) return makeError(ActionErrorCodes.INVALID_PARAMS, 'Missing url for navigate');
      return navigateTo(params.url);

    case ActionCommand.Scroll:
      return scrollPage(params.direction, params.amount);

    case ActionCommand.Select:
      if (!params.selector) return makeError(ActionErrorCodes.INVALID_PARAMS, 'Missing selector for select');
      return selectOption(params.selector, params.value || '');

    case ActionCommand.Hover:
      if (!params.selector) return makeError(ActionErrorCodes.INVALID_PARAMS, 'Missing selector for hover');
      return hoverElement(params.selector);

    case ActionCommand.Wait:
      if (!params.selector) return makeError(ActionErrorCodes.INVALID_PARAMS, 'Missing selector for wait');
      return waitForElement(params.selector, params.timeout);

    case ActionCommand.Extract:
      if (!params.selector) return makeError(ActionErrorCodes.INVALID_PARAMS, 'Missing selector for extract');
      return extractData(params.selector, params.attribute);

    case ActionCommand.Evaluate:
      if (!params.script) return makeError(ActionErrorCodes.INVALID_PARAMS, 'Missing script for evaluate');
      return evaluateScript(params.script);

    case ActionCommand.Snapshot:
      return captureSnapshot();

    case ActionCommand.GoBack:
      return goBack();

    case ActionCommand.GoForward:
      return goForward();

    case ActionCommand.Reload:
      return reload();

    default:
      return makeError(ActionErrorCodes.UNKNOWN_COMMAND, `Unknown command: ${command}`);
  }
}

function makeError(code: string, message: string): ActionResult {
  return {
    action_id: '',
    success: false,
    error: { code, message },
  };
}
