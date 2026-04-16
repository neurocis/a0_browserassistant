/**
 * Action Protocol Definitions for Agent0 Browser Interaction
 * Defines TypeScript interfaces for all action types, parsing, and security classification.
 */

/** All supported browser action commands */
export enum ActionCommand {
  Click = 'click',
  Type = 'type',
  Navigate = 'navigate',
  Scroll = 'scroll',
  Select = 'select',
  Hover = 'hover',
  Wait = 'wait',
  Extract = 'extract',
  Evaluate = 'evaluate',
  Snapshot = 'snapshot',
  GoBack = 'go_back',
  GoForward = 'go_forward',
  Reload = 'reload',
}

/** Element finding strategy */
export type SelectorStrategy = 'css' | 'xpath' | 'text' | 'aria-label';

/** Parameters for element selector */
export interface ElementSelector {
  /** CSS selector string */
  css?: string;
  /** XPath expression */
  xpath?: string;
  /** Text content to match (case-insensitive, partial match) */
  text?: string;
  /** ARIA label to match */
  ariaLabel?: string;
  /** Strategy hint - auto-detected if omitted */
  strategy?: SelectorStrategy;
}

/** Parameters for each action command */
export interface ActionParams {
  // Click, Hover
  selector?: string | ElementSelector;
  // Type
  text?: string;
  clear?: boolean;
  // Navigate
  url?: string;
  // Scroll
  direction?: 'up' | 'down' | 'left' | 'right' | 'top' | 'bottom';
  amount?: number;
  // Select
  value?: string;
  // Wait
  timeout?: number;
  // Extract
  attribute?: string;
  // Evaluate
  script?: string;
}

/** A single browser action to execute */
export interface Action {
  /** Unique action identifier */
  id: string;
  /** The command to execute */
  command: ActionCommand;
  /** Action parameters */
  params: ActionParams;
  /** Human-readable description */
  description?: string;
}

/** Result of an action execution */
export interface ActionResult {
  /** ID of the action that was executed */
  action_id: string;
  /** Whether the action succeeded */
  success: boolean;
  /** Result data on success */
  result?: any;
  /** Error info on failure */
  error?: {
    code: string;
    message: string;
  };
}

/** Parsed response from Agent Zero containing text + actions */
export interface ParsedResponse {
  /** Text portion of the response */
  text: string;
  /** Extracted action commands */
  actions: Action[];
}

/** High-risk actions requiring user confirmation */
const HIGH_RISK_COMMANDS: ActionCommand[] = [
  ActionCommand.Navigate,
  ActionCommand.Evaluate,
];

/**
 * Check if an action is high-risk and requires confirmation
 */
export function isHighRiskAction(action: Action): boolean {
  return HIGH_RISK_COMMANDS.includes(action.command);
}

/**
 * Generate a unique action ID
 */
export function generateActionId(): string {
  return `action_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Parse actions from Agent Zero text responses.
 * Actions can be embedded as:
 * 1. JSON blocks: ```json\n[{...}]\n```
 * 2. Single JSON objects: ```json\n{...}\n```
 * 3. Inline JSON arrays or objects
 * 4. Actions with "action" type marker: {"type":"action", ...}
 */
export function parseActionsFromResponse(text: string): ParsedResponse {
  const actions: Action[] = [];
  let cleanText = text;

  // Pattern 1: ```json blocks containing action arrays or objects
  const jsonBlockRegex = /```json\s*\n([\s\S]*?)\n```/g;
  let match: RegExpExecArray | null;

  while ((match = jsonBlockRegex.exec(text)) !== null) {
    try {
      const parsed = JSON.parse(match[1]);
      const extracted = extractActionsFromJson(parsed);
      if (extracted.length > 0) {
        actions.push(...extracted);
        // Remove the action block from displayed text
        cleanText = cleanText.replace(match[0], '');
      }
    } catch {
      // Not valid JSON - leave as-is in text
    }
  }

  // Pattern 2: Inline action objects marked with type: "action" or "browser_action"
  const inlineActionRegex = /\{\s*"(?:type|command)"\s*:\s*"(?:action|browser_action|click|type|navigate|scroll|select|hover|wait|extract|evaluate|snapshot|go_back|go_forward|reload)"[\s\S]*?\}/g;
  while ((match = inlineActionRegex.exec(text)) !== null) {
    // Skip if this was already captured inside a ```json block
    if (text.indexOf(match[0]) < text.indexOf('```json') && text.indexOf('```') > -1) continue;
    try {
      const parsed = JSON.parse(match[0]);
      const extracted = extractActionsFromJson(parsed);
      if (extracted.length > 0) {
        actions.push(...extracted);
        cleanText = cleanText.replace(match[0], '');
      }
    } catch {
      // Not valid JSON - leave as-is
    }
  }

  // Clean up extra whitespace from removed blocks
  cleanText = cleanText.replace(/\n{3,}/g, '\n\n').trim();

  return { text: cleanText, actions };
}

/**
 * Extract Action objects from parsed JSON (handles arrays, single objects, and wrapped formats)
 */
function extractActionsFromJson(parsed: any): Action[] {
  const actions: Action[] = [];

  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      const action = normalizeAction(item);
      if (action) actions.push(action);
    }
  } else if (typeof parsed === 'object' && parsed !== null) {
    // Check if it's a wrapper with an "actions" key
    if (parsed.actions && Array.isArray(parsed.actions)) {
      for (const item of parsed.actions) {
        const action = normalizeAction(item);
        if (action) actions.push(action);
      }
    } else {
      const action = normalizeAction(parsed);
      if (action) actions.push(action);
    }
  }

  return actions;
}

/**
 * Normalize a JSON object into an Action, or return null if not an action
 */
function normalizeAction(obj: any): Action | null {
  if (!obj || typeof obj !== 'object') return null;

  // Determine the command field
  const command = obj.command || obj.type || obj.action;
  if (!command) return null;

  // Validate it's a known command
  const validCommands = Object.values(ActionCommand) as string[];
  if (!validCommands.includes(command)) return null;

  return {
    id: obj.id || generateActionId(),
    command: command as ActionCommand,
    params: obj.params || obj.parameters || {},
    description: obj.description || describeAction(command, obj.params || obj.parameters || {}),
  };
}

/**
 * Auto-generate a human-readable description for an action
 */
export function describeAction(command: string, params: ActionParams): string {
  const selectorStr = (sel: string | ElementSelector | undefined): string => {
    if (!sel) return '';
    if (typeof sel === 'string') return sel;
    return sel.css || sel.xpath || sel.text || sel.ariaLabel || '';
  };

  switch (command) {
    case ActionCommand.Click:
      return `Click on "${selectorStr(params.selector)}"`;
    case ActionCommand.Type:
      return `Type "${params.text || ''}" into "${selectorStr(params.selector)}"${params.clear ? ' (clear first)' : ''}`;
    case ActionCommand.Navigate:
      return `Navigate to ${params.url || ''}`;
    case ActionCommand.Scroll:
      return `Scroll ${params.direction || 'down'} ${params.amount || 300}px`;
    case ActionCommand.Select:
      return `Select "${params.value || ''}" in "${selectorStr(params.selector)}"`;
    case ActionCommand.Hover:
      return `Hover over "${selectorStr(params.selector)}"`;
    case ActionCommand.Wait:
      return `Wait for "${selectorStr(params.selector)}" (${params.timeout || 5000}ms)`;
    case ActionCommand.Extract:
      return `Extract ${params.attribute || 'text'} from "${selectorStr(params.selector)}"`;
    case ActionCommand.Evaluate:
      return `Execute JavaScript`;
    case ActionCommand.Snapshot:
      return `Capture page snapshot`;
    case ActionCommand.GoBack:
      return `Go back`;
    case ActionCommand.GoForward:
      return `Go forward`;
    case ActionCommand.Reload:
      return `Reload page`;
    default:
      return `Execute ${command}`;
  }
}

/** Rate limiter for action execution */
export class ActionRateLimiter {
  private timestamps: number[] = [];
  private maxActions = 30;
  private windowMs = 60000; // 1 minute

  /**
   * Check if an action can be executed
   */
  canExecute(): boolean {
    const now = Date.now();
    this.timestamps = this.timestamps.filter(
      (ts) => now - ts < this.windowMs
    );
    return this.timestamps.length < this.maxActions;
  }

  /**
   * Record an action execution
   */
  recordExecution(): void {
    this.timestamps.push(Date.now());
  }

  /**
   * Get remaining actions in current window
   */
  getRemaining(): number {
    const now = Date.now();
    this.timestamps = this.timestamps.filter(
      (ts) => now - ts < this.windowMs
    );
    return this.maxActions - this.timestamps.length;
  }
}
