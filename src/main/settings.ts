import fs from 'node:fs';
import path from 'node:path';
import type { AiProviderKind, AppSettings } from '../core/types';
import { isValidLocaleSetting, type LocaleSetting } from '../shared/i18n';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'system',
  locale: 'auto',
  aiProvider: 'mock',
  aiModel: 'gemini-2.5-flash',
  aiBaseUrl: '',
  aiApiKey: '',
  mcpPort: 39420,
  mcpAuthToken: '',
  mcpPublicUrl: '',
  mcpAllowedRoots: [],
};

function sanitizeAllowedRoots(val: unknown): string[] | undefined {
  if (Array.isArray(val)) {
    const cleaned = val
      .filter((item): item is string => typeof item === 'string')
      .map((s) => s.trim())
      .filter(Boolean);
    return Array.from(new Set(cleaned));
  }
  if (typeof val === 'string') {
    const cleaned = val
      .split(/[\r\n;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return Array.from(new Set(cleaned));
  }
  return undefined;
}

function isValidTheme(val: unknown): val is AppSettings['theme'] {
  return val === 'system' || val === 'dark' || val === 'light';
}

function isValidAiProvider(val: unknown): val is AiProviderKind {
  return val === 'mock' || val === 'gemini' || val === 'openai-compatible';
}

function parsePort(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isInteger(val) && val >= 0 && val <= 65535) {
    return val;
  }
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val.trim());
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535) {
      return parsed;
    }
  }
  return undefined;
}

export interface SettingsManagerOptions {
  userDataDir: string;
  env?: NodeJS.ProcessEnv;
  cliMcpPort?: number;
  cliLocale?: LocaleSetting;
}

export class SettingsManager {
  private readonly settingsFilePath: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly cliMcpPort?: number;
  private cliLocale?: LocaleSetting;
  private localeOverriddenByUser = false;
  private persisted: AppSettings;

  constructor(options: SettingsManagerOptions) {
    this.settingsFilePath = path.join(path.resolve(options.userDataDir), 'settings.json');
    this.env = options.env ?? process.env;
    this.cliMcpPort = options.cliMcpPort;
    this.cliLocale = options.cliLocale;
    this.persisted = this.loadFromDisk();
  }

  public getSettings(): AppSettings {
    const effective: AppSettings = { ...this.persisted };

    if (!this.localeOverriddenByUser) {
      if (isValidLocaleSetting(this.env.QUILLVIEW_LOCALE)) {
        effective.locale = this.env.QUILLVIEW_LOCALE;
      }
      if (this.cliLocale && isValidLocaleSetting(this.cliLocale)) {
        effective.locale = this.cliLocale;
      }
    }

    if (isValidAiProvider(this.env.QUILLVIEW_AI_PROVIDER)) {
      effective.aiProvider = this.env.QUILLVIEW_AI_PROVIDER;
    }
    if (typeof this.env.QUILLVIEW_AI_MODEL === 'string' && this.env.QUILLVIEW_AI_MODEL.trim()) {
      effective.aiModel = this.env.QUILLVIEW_AI_MODEL.trim();
    }
    if (typeof this.env.QUILLVIEW_AI_BASE_URL === 'string' && this.env.QUILLVIEW_AI_BASE_URL.trim()) {
      effective.aiBaseUrl = this.env.QUILLVIEW_AI_BASE_URL.trim();
    }
    if (typeof this.env.QUILLVIEW_AI_API_KEY === 'string' && this.env.QUILLVIEW_AI_API_KEY.trim()) {
      effective.aiApiKey = this.env.QUILLVIEW_AI_API_KEY.trim();
    }
    if (typeof this.env.QUILLVIEW_MCP_AUTH_TOKEN === 'string' && this.env.QUILLVIEW_MCP_AUTH_TOKEN.trim()) {
      effective.mcpAuthToken = this.env.QUILLVIEW_MCP_AUTH_TOKEN.trim();
    }
    if (typeof this.env.QUILLVIEW_MCP_PUBLIC_URL === 'string' && this.env.QUILLVIEW_MCP_PUBLIC_URL.trim()) {
      effective.mcpPublicUrl = this.env.QUILLVIEW_MCP_PUBLIC_URL.trim();
    }
    const envAllowedRoots = sanitizeAllowedRoots(this.env.QUILLVIEW_MCP_ALLOWED_ROOTS);
    if (envAllowedRoots && envAllowedRoots.length > 0) {
      effective.mcpAllowedRoots = Array.from(
        new Set([...effective.mcpAllowedRoots, ...envAllowedRoots]),
      );
    }

    const envPort = parsePort(this.env.QUILLVIEW_MCP_PORT);
    if (envPort !== undefined) {
      effective.mcpPort = envPort;
    }
    if (this.cliMcpPort !== undefined && parsePort(this.cliMcpPort) !== undefined) {
      effective.mcpPort = this.cliMcpPort;
    }

    return effective;
  }

  public async saveSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
    const next: AppSettings = { ...this.persisted };

    if (isValidTheme(partial.theme)) {
      next.theme = partial.theme;
    }
    if (isValidLocaleSetting(partial.locale)) {
      next.locale = partial.locale;
      this.localeOverriddenByUser = true;
      this.cliLocale = undefined;
    }
    if (isValidAiProvider(partial.aiProvider)) {
      next.aiProvider = partial.aiProvider;
    }
    if (typeof partial.aiModel === 'string') {
      next.aiModel = partial.aiModel.trim() || DEFAULT_APP_SETTINGS.aiModel;
    }
    if (typeof partial.aiBaseUrl === 'string') {
      next.aiBaseUrl = partial.aiBaseUrl.trim();
    }
    if (typeof partial.aiApiKey === 'string') {
      const envKey = typeof this.env.QUILLVIEW_AI_API_KEY === 'string' ? this.env.QUILLVIEW_AI_API_KEY.trim() : '';
      // Never persist an env-injected key unless the user explicitly supplied a different key
      if (!envKey || partial.aiApiKey !== envKey) {
        next.aiApiKey = partial.aiApiKey;
      }
    }
    const parsedPort = parsePort(partial.mcpPort);
    if (parsedPort !== undefined) {
      next.mcpPort = parsedPort;
    }
    if (typeof partial.mcpAuthToken === 'string') {
      const envToken =
        typeof this.env.QUILLVIEW_MCP_AUTH_TOKEN === 'string'
          ? this.env.QUILLVIEW_MCP_AUTH_TOKEN.trim()
          : '';
      if (!envToken || partial.mcpAuthToken.trim() !== envToken) {
        next.mcpAuthToken = partial.mcpAuthToken.trim();
      }
    }
    if (typeof partial.mcpPublicUrl === 'string') {
      next.mcpPublicUrl = partial.mcpPublicUrl.trim();
    }
    const parsedRoots = sanitizeAllowedRoots(partial.mcpAllowedRoots);
    if (parsedRoots !== undefined) {
      next.mcpAllowedRoots = parsedRoots;
    }

    this.persisted = next;
    await fs.promises.mkdir(path.dirname(this.settingsFilePath), { recursive: true });
    await fs.promises.writeFile(this.settingsFilePath, JSON.stringify(next, null, 2), 'utf-8');

    return this.getSettings();
  }

  private loadFromDisk(): AppSettings {
    const result: AppSettings = { ...DEFAULT_APP_SETTINGS };
    try {
      if (!fs.existsSync(this.settingsFilePath)) {
        return result;
      }
      const raw = fs.readFileSync(this.settingsFilePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      if (!parsed || typeof parsed !== 'object') {
        return result;
      }
      if (isValidTheme(parsed.theme)) {
        result.theme = parsed.theme;
      }
      if (isValidLocaleSetting(parsed.locale)) {
        result.locale = parsed.locale;
      }
      if (isValidAiProvider(parsed.aiProvider)) {
        result.aiProvider = parsed.aiProvider;
      }
      if (typeof parsed.aiModel === 'string' && parsed.aiModel.trim()) {
        result.aiModel = parsed.aiModel.trim();
      }
      if (typeof parsed.aiBaseUrl === 'string') {
        result.aiBaseUrl = parsed.aiBaseUrl.trim();
      }
      if (typeof parsed.aiApiKey === 'string') {
        result.aiApiKey = parsed.aiApiKey;
      }
      const parsedPort = parsePort(parsed.mcpPort);
      if (parsedPort !== undefined) {
        result.mcpPort = parsedPort;
      }
      if (typeof parsed.mcpAuthToken === 'string') {
        result.mcpAuthToken = parsed.mcpAuthToken.trim();
      }
      if (typeof parsed.mcpPublicUrl === 'string') {
        result.mcpPublicUrl = parsed.mcpPublicUrl.trim();
      }
      const parsedRoots = sanitizeAllowedRoots(parsed.mcpAllowedRoots);
      if (parsedRoots !== undefined) {
        result.mcpAllowedRoots = parsedRoots;
      }
    } catch {
      // Return defaults if settings file is unreadable or invalid JSON
    }
    return result;
  }
}
