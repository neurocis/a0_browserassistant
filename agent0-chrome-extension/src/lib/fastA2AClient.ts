import { v4 as uuidv4 } from 'uuid';

export interface FastA2AMessage {
  role: 'user' | 'assistant';
  parts: Array<{
    kind: 'text';
    text: string;
  }>;
  message_id?: string;
  context_id?: string;
}

export interface FastA2ARequest {
  params: {
    message: FastA2AMessage;
  };
  configuration: {
    blocking: boolean;
    accepted_output_modes: string[];
  };
}

export interface FastA2AResponse {
  result: {
    message: FastA2AMessage;
  };
}

export class FastA2AClient {
  private baseUrl: string;
  private token: string | null = null;
  private contextId: string | null = null;
  private messageTimeout = 30000;
  private retryStrategy: RetryStrategy;

  constructor(baseUrl: string, token: string | null = null) {
    this.baseUrl = baseUrl;
    this.token = token;
    this.retryStrategy = new RetryStrategy();
  }

  /**
   * Send a message to Agent Zero via FastA2A
   */
  async sendMessage(text: string): Promise<FastA2AResponse> {
    const messageId = uuidv4();
    
    const request: FastA2ARequest = {
      params: {
        message: {
          role: 'user',
          parts: [
            {
              kind: 'text',
              text,
            },
          ],
          message_id: messageId,
          context_id: this.contextId || undefined,
        },
      },
      configuration: {
        blocking: true,
        accepted_output_modes: ['text/plain', 'application/json'],
      },
    };

    return this.retryStrategy.executeWithRetry(async () => {
      const response = await fetch(`${this.baseUrl}/a2a/message/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.token && {
            'Authorization': `Bearer ${this.token}`,
          }),
        },
        body: JSON.stringify(request),
      });

      if (!response.ok) {
        throw new Error(`FastA2A error: ${response.status} ${response.statusText}`);
      }

      const data: FastA2AResponse = await response.json();
      
      // Store context ID for conversation continuity
      if (data.result?.message?.context_id) {
        this.contextId = data.result.message.context_id;
      }

      return data;
    });
  }

  /**
   * Set or update the authentication token
   */
  setToken(token: string): void {
    this.token = token;
  }

  /**
   * Reset conversation context
   */
  resetContext(): void {
    this.contextId = null;
  }

  /**
   * Get current context ID (for persistence)
   */
  getContextId(): string | null {
    return this.contextId;
  }

  /**
   * Restore context from previous session
   */
  setContextId(contextId: string): void {
    this.contextId = contextId;
  }
}

class RetryStrategy {
  private maxAttempts = 3;
  private baseDelay = 1000; // 1 second
  private maxDelay = 10000; // 10 seconds

  async executeWithRetry<T>(
    fn: () => Promise<T>,
    attempt = 1
  ): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (attempt < this.maxAttempts) {
        const delay = Math.min(
          this.baseDelay * Math.pow(2, attempt - 1),
          this.maxDelay
        );
        console.log(
          `Retry attempt ${attempt}/${this.maxAttempts} after ${delay}ms...`
        );
        await new Promise((resolve) => setTimeout(resolve, delay));
        return this.executeWithRetry(fn, attempt + 1);
      }
      throw error;
    }
  }
}
