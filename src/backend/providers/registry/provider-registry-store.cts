import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type {
  AddProviderInput,
  ProviderConfig,
  ProviderId,
  ProviderKind,
  ProviderSummary,
  UpdateProviderInput,
} from '../../../shared/types/provider.cjs';
import {
  isBuiltinProviderId,
  isProviderId,
  normalizeProviderBaseUrl,
  providerPresets,
  providers as builtinProviders,
} from '../catalog/provider-catalog.cjs';
import { ChatError, isRecord } from '../contract/llm-provider.cjs';

export interface StoredProviderEntry {
  id: ProviderId;
  name: string;
  baseUrl: string;
  presetId?: string;
  kind: ProviderKind;
  apiKeyOptional?: boolean;
  enabled: boolean;
  headers?: Record<string, string>;
  createdAt: number;
}

interface StoredProviders {
  version: 1;
  custom: StoredProviderEntry[];
  builtinDisabled?: ProviderId[];
}

export function validateProviderName(rawName: string): string {
  const name = rawName.replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 40 || /[\x00-\x1f\x7f<>]/.test(name)) {
    throw new ChatError('Enter a provider name between 2 and 40 characters.');
  }
  return name;
}

export function sanitizeCustomHeaders(raw: unknown): Record<string, string> | undefined {
  if (!isRecord(raw)) return undefined;
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const key = k.trim();
    if (!key || !/^[A-Za-z0-9-]+$/.test(key) || key.toLowerCase() === 'authorization' || typeof v !== 'string') continue;
    const value = v.replace(/[\r\n\x00-\x1f\x7f]/g, '').trim();
    if (value) result[key] = value.slice(0, 256);
  }
  return Object.keys(result).length ? result : undefined;
}

export function toProviderConfig(entry: StoredProviderEntry): ProviderConfig {
  return {
    id: entry.id,
    name: entry.name,
    baseUrl: entry.baseUrl,
    endpoint: `${entry.baseUrl}/chat/completions`,
    modelsEndpoint: `${entry.baseUrl}/models`,
    embeddingsEndpoint: `${entry.baseUrl}/embeddings`,
    headers: { 'X-Title': 'AI-Bava-Connector', ...entry.headers },
    builtin: false,
    presetId: entry.presetId,
    kind: entry.kind,
    apiKeyOptional: Boolean(entry.apiKeyOptional),
    enabled: entry.enabled !== false,
  };
}

function nextProviderSlug(base: string, existing: ReadonlySet<string>): ProviderId {
  let clean = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 26);
  if (!/^[a-z]/.test(clean)) clean = `custom-${clean || 'api'}`;
  if (clean.length < 2) clean = `${clean}-api`;
  if (clean === 'all' || clean === 'bava' || clean === 'nvidia' || clean === 'openrouter') clean = `custom-${clean}`;
  let candidate = clean.slice(0, 32);
  let suffix = 2;
  while (existing.has(candidate) || !isProviderId(candidate)) {
    const tail = `-${suffix++}`;
    candidate = `${clean.slice(0, 32 - tail.length)}${tail}`;
  }
  return candidate;
}

function parseEntry(raw: unknown): StoredProviderEntry | undefined {
  if (!isRecord(raw) || !isProviderId(raw.id) || isBuiltinProviderId(raw.id) ||
      typeof raw.name !== 'string' || typeof raw.baseUrl !== 'string') {
    return undefined;
  }
  try {
    const kind: ProviderKind = raw.kind === 'local' || raw.kind === 'lan' ? raw.kind : 'cloud';
    const name = validateProviderName(raw.name);
    const baseUrl = normalizeProviderBaseUrl(raw.baseUrl, kind !== 'cloud');
    const presetId = typeof raw.presetId === 'string' && raw.presetId.trim() ? raw.presetId.trim() : undefined;
    const createdAt = typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : 0;
    const headers = sanitizeCustomHeaders(raw.headers);
    return {
      id: raw.id,
      name,
      baseUrl,
      ...(presetId ? { presetId } : {}),
      kind,
      ...(raw.apiKeyOptional === true ? { apiKeyOptional: true } : {}),
      enabled: raw.enabled !== false,
      ...(headers ? { headers } : {}),
      createdAt,
    };
  } catch {
    return undefined;
  }
}

export class ProviderRegistryStore {
  private custom: StoredProviderEntry[] = [];
  private builtinDisabled = new Set<ProviderId>();
  private pendingWrite: Promise<void> = Promise.resolve();

  constructor(private readonly path: string) {}

  async load(): Promise<void> {
    try {
      const parsed: unknown = JSON.parse(await readFile(this.path, 'utf8'));
      if (!isRecord(parsed) || parsed.version !== 1 || !Array.isArray(parsed.custom)) return;
      const seen = new Set<string>(['nvidia', 'openrouter', 'all', 'bava']);
      const entries: StoredProviderEntry[] = [];
      for (const item of parsed.custom) {
        const entry = parseEntry(item);
        if (!entry || seen.has(entry.id)) continue;
        seen.add(entry.id);
        entries.push(entry);
      }
      this.custom = entries;
      if (Array.isArray(parsed.builtinDisabled)) {
        this.builtinDisabled = new Set(parsed.builtinDisabled.filter(isBuiltinProviderId));
      }
    } catch {
      // Start cleanly with built-in providers.
    }
  }

  private async persist(nextCustom: StoredProviderEntry[], nextBuiltinDisabled: Set<ProviderId>): Promise<void> {
    const nextData: StoredProviders = {
      version: 1,
      custom: nextCustom,
      ...(nextBuiltinDisabled.size ? { builtinDisabled: [...nextBuiltinDisabled] } : {}),
    };
    const tempPath = `${this.path}.${randomUUID()}.tmp`;
    await mkdir(dirname(this.path), { recursive: true });
    try {
      await writeFile(tempPath, `${JSON.stringify(nextData, null, 2)}\n`, { flag: 'wx' });
      await rename(tempPath, this.path);
      this.custom = nextCustom;
      this.builtinDisabled = nextBuiltinDisabled;
    } catch (error) {
      await unlink(tempPath).catch(() => undefined);
      throw error;
    }
  }

  private updateQueue<T>(change: () => Promise<T>): Promise<T> {
    const write = this.pendingWrite.then(change);
    this.pendingWrite = write.then(() => undefined, () => undefined);
    return write;
  }

  list(): ProviderConfig[] {
    return [
      { ...builtinProviders.nvidia, builtin: true, enabled: !this.builtinDisabled.has('nvidia') },
      { ...builtinProviders.openrouter, builtin: true, enabled: !this.builtinDisabled.has('openrouter') },
      ...this.custom.map(toProviderConfig),
    ];
  }

  summaries(): ProviderSummary[] {
    return this.list().map((item) => ({
      id: item.id,
      name: item.name,
      baseUrl: item.baseUrl ?? item.endpoint.replace(/\/chat\/completions$/, ''),
      builtin: item.builtin !== false && isBuiltinProviderId(item.id),
      ...(item.presetId ? { presetId: item.presetId } : {}),
      kind: item.kind ?? 'cloud',
      apiKeyOptional: Boolean(item.apiKeyOptional),
      enabled: item.enabled !== false,
      ...(item.headers ? { headers: item.headers } : {}),
    }));
  }

  get(id: unknown): ProviderConfig | undefined {
    if (!isProviderId(id)) return undefined;
    if (isBuiltinProviderId(id)) {
      return { ...builtinProviders[id], builtin: true, enabled: !this.builtinDisabled.has(id) };
    }
    const found = this.custom.find((entry) => entry.id === id);
    return found ? toProviderConfig(found) : undefined;
  }

  add(input: AddProviderInput): Promise<ProviderConfig> {
    return this.updateQueue(async () => {
      if (!isRecord(input)) throw new ChatError('Invalid provider configuration.');
      const preset = typeof input.presetId === 'string' && input.presetId && input.presetId !== 'custom'
        ? providerPresets.find((item) => item.id === input.presetId)
        : undefined;
      if (typeof input.presetId === 'string' && input.presetId && input.presetId !== 'custom' && !preset) {
        throw new ChatError('Selected provider preset was not found.');
      }
      const kind: ProviderKind = input.kind === 'local' || input.kind === 'lan' ? input.kind : (preset?.kind ?? 'cloud');
      const name = validateProviderName(
        typeof input.name === 'string' && input.name.trim() ? input.name : (preset?.name ?? ''),
      );
      const rawUrl = typeof input.baseUrl === 'string' && input.baseUrl.trim() ? input.baseUrl : (preset?.baseUrl ?? '');
      const baseUrl = normalizeProviderBaseUrl(rawUrl, kind !== 'cloud');
      if (this.list().some((item) => item.name.toLowerCase() === name.toLowerCase())) {
        throw new ChatError(`A provider named "${name}" already exists.`);
      }
      const existingIds = new Set(this.list().map((item) => item.id));
      const slugSeed = preset && !existingIds.has(preset.id) ? preset.id : name;
      const id = nextProviderSlug(slugSeed, existingIds);
      const headers = sanitizeCustomHeaders(input.headers);
      const entry: StoredProviderEntry = {
        id,
        name,
        baseUrl,
        ...(preset ? { presetId: preset.id } : {}),
        kind,
        ...(input.apiKeyOptional || preset?.apiKeyOptional ? { apiKeyOptional: true } : {}),
        enabled: true,
        ...(headers ? { headers } : {}),
        createdAt: Date.now(),
      };
      const nextCustom = [...this.custom, entry];
      await this.persist(nextCustom, this.builtinDisabled);
      return toProviderConfig(entry);
    });
  }

  update(input: UpdateProviderInput): Promise<ProviderConfig> {
    return this.updateQueue(async () => {
      if (!isRecord(input) || !isProviderId(input.id)) {
        throw new ChatError('Selected provider was not found.');
      }
      if (isBuiltinProviderId(input.id)) {
        const nextDisabled = new Set(this.builtinDisabled);
        if (typeof input.enabled === 'boolean') {
          if (input.enabled) nextDisabled.delete(input.id);
          else nextDisabled.add(input.id);
        }
        await this.persist(this.custom, nextDisabled);
        return this.get(input.id)!;
      }
      const index = this.custom.findIndex((entry) => entry.id === input.id);
      if (index === -1) throw new ChatError('Selected provider was not found.');
      const current = this.custom[index]!;
      const name = input.name !== undefined ? validateProviderName(input.name) : current.name;
      if (this.list().some((item) => item.id !== current.id && item.name.toLowerCase() === name.toLowerCase())) {
        throw new ChatError(`A provider named "${name}" already exists.`);
      }
      const baseUrl = input.baseUrl !== undefined
        ? normalizeProviderBaseUrl(input.baseUrl, current.kind !== 'cloud')
        : current.baseUrl;
      const headers = input.headers !== undefined ? sanitizeCustomHeaders(input.headers) : current.headers;
      const nextEntry: StoredProviderEntry = {
        ...current,
        name,
        baseUrl,
        apiKeyOptional: typeof input.apiKeyOptional === 'boolean' ? input.apiKeyOptional : current.apiKeyOptional,
        enabled: typeof input.enabled === 'boolean' ? input.enabled : current.enabled,
        ...(headers ? { headers } : {}),
      };
      if (!headers) delete nextEntry.headers;
      const nextCustom = [...this.custom];
      nextCustom[index] = nextEntry;
      await this.persist(nextCustom, this.builtinDisabled);
      return toProviderConfig(nextEntry);
    });
  }

  remove(id: unknown): Promise<void> {
    return this.updateQueue(async () => {
      if (!isProviderId(id) || isBuiltinProviderId(id)) {
        throw new ChatError('Built-in NVIDIA and OpenRouter providers cannot be removed.');
      }
      const nextCustom = this.custom.filter((entry) => entry.id !== id);
      if (nextCustom.length === this.custom.length) {
        throw new ChatError('Selected provider was not found.');
      }
      await this.persist(nextCustom, this.builtinDisabled);
    });
  }
}
