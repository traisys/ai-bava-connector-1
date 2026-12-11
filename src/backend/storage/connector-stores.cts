import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type {
  ApiServerConfig,
  ClientProfile,
  ConnectionTokenUsage,
  ConnectorSettings,
  ModelAlias,
  ModelCurationConfig,
  ModelExposureMode,
  ResourceUsageSnapshot,
  ThemeSource,
  UsageBucket,
} from '../../shared/types/connector.cjs';
import { ChatError, isRecord } from '../../shared/utils/errors.cjs';

async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  const tempPath = `${filePath}.${randomUUID()}.tmp`;
  await mkdir(dirname(filePath), { recursive: true });
  try {
    await writeFile(tempPath, `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx' });
    await rename(tempPath, filePath);
  } catch (error) {
    await unlink(tempPath).catch(() => undefined);
    throw error;
  }
}

export const defaultConnectorSettings: ConnectorSettings = {
  theme: 'dark',
  minimizeToTray: true,
  api: {
    host: '127.0.0.1',
    port: 11435,
    autoStart: true,
    requireAuth: false,
  },
  curation: {
    exposureMode: 'all',
    exposedModels: [],
    paidLock: false,
  },
};

function isTheme(value: unknown): value is ThemeSource {
  return value === 'dark' || value === 'light' || value === 'system';
}

function isExposureMode(value: unknown): value is ModelExposureMode {
  return value === 'all' || value === 'free-only' || value === 'selected';
}

export function validateApiHost(rawHost: string): string {
  const host = rawHost.trim();
  if (!host || !/^[a-zA-Z0-9.:-]+$/.test(host) || host.length > 64) {
    throw new ChatError('Enter a valid bind host (for example, 127.0.0.1).');
  }
  return host;
}

export function validateApiPort(rawPort: number): number {
  if (!Number.isInteger(rawPort) || rawPort < 1024 || rawPort > 65535) {
    throw new ChatError('API port must be an integer between 1024 and 65535.');
  }
  return rawPort;
}

export class ConnectorSettingsStore {
  private settings: ConnectorSettings = structuredClone(defaultConnectorSettings);
  private pendingWrite: Promise<void> = Promise.resolve();

  constructor(private readonly path: string) {}

  async load(): Promise<void> {
    try {
      const parsed: unknown = JSON.parse(await readFile(this.path, 'utf8'));
      if (!isRecord(parsed)) return;
      const apiRaw = isRecord(parsed.api) ? parsed.api : {};
      const curRaw = isRecord(parsed.curation) ? parsed.curation : {};
      const host = typeof apiRaw.host === 'string' && /^[a-zA-Z0-9.:-]+$/.test(apiRaw.host.trim())
        ? apiRaw.host.trim() : defaultConnectorSettings.api.host;
      const port = typeof apiRaw.port === 'number' && Number.isInteger(apiRaw.port) && apiRaw.port >= 1024 && apiRaw.port <= 65535
        ? apiRaw.port : defaultConnectorSettings.api.port;
      this.settings = {
        theme: isTheme(parsed.theme) ? parsed.theme : defaultConnectorSettings.theme,
        minimizeToTray: typeof parsed.minimizeToTray === 'boolean' ? parsed.minimizeToTray : defaultConnectorSettings.minimizeToTray,
        api: {
          host,
          port,
          autoStart: typeof apiRaw.autoStart === 'boolean' ? apiRaw.autoStart : defaultConnectorSettings.api.autoStart,
          requireAuth: typeof apiRaw.requireAuth === 'boolean' ? apiRaw.requireAuth : defaultConnectorSettings.api.requireAuth,
        },
        curation: {
          exposureMode: isExposureMode(curRaw.exposureMode) ? curRaw.exposureMode : defaultConnectorSettings.curation.exposureMode,
          exposedModels: Array.isArray(curRaw.exposedModels)
            ? [...new Set(curRaw.exposedModels.filter((m): m is string => typeof m === 'string' && m.length > 0))]
            : [],
          paidLock: typeof curRaw.paidLock === 'boolean' ? curRaw.paidLock : defaultConnectorSettings.curation.paidLock,
        },
        ...(typeof parsed.defaultTestModel === 'string' && parsed.defaultTestModel.trim()
          ? { defaultTestModel: parsed.defaultTestModel.trim() }
          : {}),
      };
    } catch {
      // Use defaults on first launch.
    }
  }

  get(): ConnectorSettings {
    return structuredClone(this.settings);
  }

  private mutate(transform: (current: ConnectorSettings) => ConnectorSettings): Promise<ConnectorSettings> {
    const task = this.pendingWrite.then(async () => {
      const next = transform(structuredClone(this.settings));
      await atomicWriteJson(this.path, { version: 1, ...next });
      this.settings = next;
      return this.get();
    });
    this.pendingWrite = task.then(() => undefined, () => undefined);
    return task;
  }

  setTheme(theme: ThemeSource): Promise<ConnectorSettings> {
    if (!isTheme(theme)) throw new ChatError('Select a valid theme.');
    return this.mutate((s) => ({ ...s, theme }));
  }

  setMinimizeToTray(minimizeToTray: boolean): Promise<ConnectorSettings> {
    return this.mutate((s) => ({ ...s, minimizeToTray: Boolean(minimizeToTray) }));
  }

  setDefaultTestModel(modelId: string): Promise<ConnectorSettings> {
    return this.mutate((s) => ({ ...s, defaultTestModel: modelId.trim() || undefined }));
  }

  updateApi(patch: Partial<ApiServerConfig>): Promise<ConnectorSettings> {
    return this.mutate((s) => ({
      ...s,
      api: {
        host: patch.host !== undefined ? validateApiHost(patch.host) : s.api.host,
        port: patch.port !== undefined ? validateApiPort(patch.port) : s.api.port,
        autoStart: typeof patch.autoStart === 'boolean' ? patch.autoStart : s.api.autoStart,
        requireAuth: typeof patch.requireAuth === 'boolean' ? patch.requireAuth : s.api.requireAuth,
      },
    }));
  }

  updateCuration(patch: Partial<ModelCurationConfig>): Promise<ConnectorSettings> {
    return this.mutate((s) => ({
      ...s,
      curation: {
        exposureMode: patch.exposureMode !== undefined && isExposureMode(patch.exposureMode)
          ? patch.exposureMode : s.curation.exposureMode,
        exposedModels: patch.exposedModels !== undefined
          ? [...new Set(patch.exposedModels.filter((m): m is string => typeof m === 'string' && m.trim().length > 0))]
          : s.curation.exposedModels,
        paidLock: typeof patch.paidLock === 'boolean' ? patch.paidLock : s.curation.paidLock,
      },
    }));
  }
}

export const aliasNamePattern = /^bava\/[a-z0-9][a-z0-9._-]{0,47}$/;

export function normalizeAliasName(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  const normalized = trimmed.startsWith('bava/') ? trimmed : `bava/${trimmed}`;
  if (!aliasNamePattern.test(normalized)) {
    throw new ChatError('Alias must match bava/<name> (lowercase letters, digits, dots, underscores, or hyphens).');
  }
  return normalized;
}

export class ModelAliasStore {
  private aliases: ModelAlias[] = [];
  private pendingWrite: Promise<void> = Promise.resolve();

  constructor(private readonly path: string) {}

  async load(): Promise<void> {
    try {
      const parsed: unknown = JSON.parse(await readFile(this.path, 'utf8'));
      if (!isRecord(parsed) || !Array.isArray(parsed.aliases)) return;
      const seen = new Set<string>();
      const loaded: ModelAlias[] = [];
      for (const item of parsed.aliases) {
        if (!isRecord(item) || typeof item.alias !== 'string' || typeof item.targetModelId !== 'string') continue;
        if (!aliasNamePattern.test(item.alias) || seen.has(item.alias) || !item.targetModelId.trim()) continue;
        seen.add(item.alias);
        loaded.push({
          alias: item.alias,
          targetModelId: item.targetModelId.trim(),
          ...(typeof item.description === 'string' && item.description.trim() ? { description: item.description.trim() } : {}),
          updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
        });
      }
      this.aliases = loaded;
    } catch {
      // Empty aliases initially.
    }
  }

  list(): ModelAlias[] {
    return this.aliases.map((item) => ({ ...item }));
  }

  resolve(alias: string): ModelAlias | undefined {
    const key = alias.trim().toLowerCase();
    return this.aliases.find((item) => item.alias === key);
  }

  private persist(next: ModelAlias[]): Promise<ModelAlias[]> {
    const task = this.pendingWrite.then(async () => {
      await atomicWriteJson(this.path, { version: 1, aliases: next });
      this.aliases = next;
      return this.list();
    });
    this.pendingWrite = task.then(() => undefined, () => undefined);
    return task;
  }

  upsert(rawAlias: string, targetModelId: string, description?: string): Promise<ModelAlias[]> {
    const alias = normalizeAliasName(rawAlias);
    const target = targetModelId.trim();
    if (!target) throw new ChatError('Select a target model for the alias.');
    const desc = description?.trim().slice(0, 120);
    const entry: ModelAlias = {
      alias,
      targetModelId: target,
      ...(desc ? { description: desc } : {}),
      updatedAt: Date.now(),
    };
    const next = [...this.aliases.filter((item) => item.alias !== alias), entry]
      .sort((a, b) => a.alias.localeCompare(b.alias));
    return this.persist(next);
  }

  remove(rawAlias: string): Promise<ModelAlias[]> {
    const key = rawAlias.trim().toLowerCase();
    const next = this.aliases.filter((item) => item.alias !== key);
    return this.persist(next);
  }
}

function generateClientToken(): string {
  return `bava_${randomBytes(18).toString('base64url')}`;
}

export class ClientProfileStore {
  private profiles: ClientProfile[] = [];
  private pendingWrite: Promise<void> = Promise.resolve();

  constructor(private readonly path: string) {}

  async load(): Promise<void> {
    try {
      const parsed: unknown = JSON.parse(await readFile(this.path, 'utf8'));
      if (isRecord(parsed) && Array.isArray(parsed.profiles)) {
        this.profiles = parsed.profiles
          .filter((p): p is ClientProfile =>
            isRecord(p) && typeof p.id === 'string' && typeof p.name === 'string' &&
            typeof p.token === 'string' && p.token.length >= 8 && typeof p.enabled === 'boolean')
          .map((p) => ({
            id: p.id,
            name: p.name.trim(),
            token: p.token,
            enabled: p.enabled,
            createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
            ...(typeof p.lastUsedAt === 'number' ? { lastUsedAt: p.lastUsedAt } : {}),
          }));
      }
    } catch {
      // Seed default AI Bava Coder profile on first run.
    }
    if (this.profiles.length === 0) {
      await this.persist([{
        id: 'ai-bava-coder',
        name: 'AI Bava Coder',
        token: generateClientToken(),
        enabled: true,
        createdAt: Date.now(),
      }]);
    }
  }

  list(): ClientProfile[] {
    return this.profiles.map((p) => ({ ...p }));
  }

  authenticate(bearerToken: string | undefined): ClientProfile | undefined {
    if (!bearerToken) return undefined;
    const token = bearerToken.trim();
    if (!token) return undefined;
    return this.profiles.find((p) => p.token === token);
  }

  private persist(next: ClientProfile[]): Promise<ClientProfile[]> {
    const task = this.pendingWrite.then(async () => {
      await atomicWriteJson(this.path, { version: 1, profiles: next });
      this.profiles = next;
      return this.list();
    });
    this.pendingWrite = task.then(() => undefined, () => undefined);
    return task;
  }

  create(rawName: string): Promise<ClientProfile[]> {
    const name = rawName.replace(/\s+/g, ' ').trim();
    if (name.length < 2 || name.length > 48) {
      throw new ChatError('Enter a client name between 2 and 48 characters.');
    }
    if (this.profiles.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      throw new ChatError(`A client profile named "${name}" already exists.`);
    }
    const profile: ClientProfile = {
      id: randomUUID().slice(0, 8),
      name,
      token: generateClientToken(),
      enabled: true,
      createdAt: Date.now(),
    };
    return this.persist([...this.profiles, profile]);
  }

  toggle(id: string, enabled: boolean): Promise<ClientProfile[]> {
    const next = this.profiles.map((p) => (p.id === id ? { ...p, enabled: Boolean(enabled) } : p));
    return this.persist(next);
  }

  rotateToken(id: string): Promise<ClientProfile[]> {
    const next = this.profiles.map((p) => (p.id === id ? { ...p, token: generateClientToken() } : p));
    return this.persist(next);
  }

  remove(id: string): Promise<ClientProfile[]> {
    const next = this.profiles.filter((p) => p.id !== id);
    return this.persist(next);
  }

  noteUsed(id: string): void {
    const target = this.profiles.find((p) => p.id === id);
    if (!target) return;
    target.lastUsedAt = Date.now();
    void this.persist(this.list()).catch(() => undefined);
  }
}

function emptyBucket(): UsageBucket {
  return {
    requests: 0,
    succeeded: 0,
    errors: 0,
    aborted: 0,
    retries: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    cachedTokens: 0,
    costUsd: 0,
  };
}

function applyUsage(
  bucket: UsageBucket,
  outcome: 'completed' | 'error' | 'aborted',
  retries: number,
  usage: ConnectionTokenUsage | undefined,
  now: number,
): void {
  bucket.requests += 1;
  if (outcome === 'completed') bucket.succeeded += 1;
  else if (outcome === 'aborted') bucket.aborted += 1;
  else bucket.errors += 1;
  bucket.retries += retries;
  if (usage) {
    bucket.inputTokens += usage.inputTokens ?? 0;
    bucket.outputTokens += usage.outputTokens ?? 0;
    bucket.totalTokens += usage.totalTokens ?? ((usage.inputTokens ?? 0) + (usage.outputTokens ?? 0));
    bucket.cachedTokens += usage.cachedTokens ?? 0;
    bucket.costUsd = Number((bucket.costUsd + (usage.costUsd ?? 0)).toFixed(8));
  }
  bucket.lastUsedAt = now;
}

export class ResourceUsageStore {
  private data: ResourceUsageSnapshot = {
    updatedAt: Date.now(),
    total: emptyBucket(),
    byProvider: {},
    byModel: {},
    byClient: {},
  };
  private pendingWrite: Promise<void> = Promise.resolve();

  constructor(private readonly path: string) {}

  async load(): Promise<void> {
    try {
      const parsed: unknown = JSON.parse(await readFile(this.path, 'utf8'));
      if (!isRecord(parsed) || !isRecord(parsed.total)) return;
      this.data = {
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
        total: { ...emptyBucket(), ...(parsed.total as Partial<UsageBucket>) },
        byProvider: isRecord(parsed.byProvider) ? parsed.byProvider as Record<string, UsageBucket> : {},
        byModel: isRecord(parsed.byModel) ? parsed.byModel as Record<string, UsageBucket> : {},
        byClient: isRecord(parsed.byClient) ? parsed.byClient as Record<string, UsageBucket> : {},
      };
    } catch {
      // Fresh usage metrics.
    }
  }

  snapshot(): ResourceUsageSnapshot {
    return structuredClone(this.data);
  }

  private flush(): Promise<void> {
    const snap = this.snapshot();
    const write = this.pendingWrite.then(() => atomicWriteJson(this.path, { version: 1, ...snap }));
    this.pendingWrite = write.catch(() => undefined);
    return write;
  }

  record(entry: {
    providerId: string;
    modelId: string;
    clientName: string;
    outcome: 'completed' | 'error' | 'aborted';
    retries: number;
    usage?: ConnectionTokenUsage;
  }): void {
    const now = Date.now();
    applyUsage(this.data.total, entry.outcome, entry.retries, entry.usage, now);
    const provBucket = (this.data.byProvider[entry.providerId] ??= emptyBucket());
    applyUsage(provBucket, entry.outcome, entry.retries, entry.usage, now);
    const modelBucket = (this.data.byModel[entry.modelId] ??= emptyBucket());
    applyUsage(modelBucket, entry.outcome, entry.retries, entry.usage, now);
    const clientBucket = (this.data.byClient[entry.clientName] ??= emptyBucket());
    applyUsage(clientBucket, entry.outcome, entry.retries, entry.usage, now);
    this.data.updatedAt = now;
    void this.flush().catch(() => undefined);
  }

  async reset(): Promise<ResourceUsageSnapshot> {
    this.data = {
      updatedAt: Date.now(),
      total: emptyBucket(),
      byProvider: {},
      byModel: {},
      byClient: {},
    };
    await this.flush();
    return this.snapshot();
  }
}
