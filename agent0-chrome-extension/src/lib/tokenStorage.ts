export interface StoredConfig {
  agentZeroHost: string;
  bearerToken: string;
  contextId?: string;
  lastUpdated: number;
}

export class TokenStorage {
  private storageKey = 'agent0_config';

  async save(config: Partial<StoredConfig>): Promise<void> {
    const existing = await this.load();
    const data = {
      ...existing,
      ...config,
      lastUpdated: Date.now(),
    };
    await chrome.storage.sync.set({ [this.storageKey]: data });
  }

  async load(): Promise<StoredConfig | null> {
    try {
      const result = await chrome.storage.sync.get(this.storageKey);
      return result[this.storageKey] || null;
    } catch (error) {
      console.error('Failed to load config:', error);
      return null;
    }
  }

  async clear(): Promise<void> {
    await chrome.storage.sync.remove(this.storageKey);
  }

  async isConfigured(): Promise<boolean> {
    const config = await this.load();
    return config !== null && config.bearerToken !== '';
  }
}

export const tokenStorage = new TokenStorage();
