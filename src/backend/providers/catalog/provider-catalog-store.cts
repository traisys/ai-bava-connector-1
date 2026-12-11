import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type {
  ModelProbeResult,
  ModelSpec,
  ProviderConnectionStatus,
  ProviderId,
  ProviderModelEntry,
} from '../../../shared/types/provider.cjs';
import {
  aiModelLabels,
  aiModels,
  isProviderId,
  isValidModelId,
  modelSpec,
  modelSpecs,
  providerOfModel,
} from './provider-catalog.cjs';
import { isRecord } from '../contract/llm-provider.cjs';

interface StoredCatalog {
  version: 1;
  providers: Record<string, { checkedAt: number; models: ModelSpec[] }>;
  probes?: Record<string, ModelProbeResult>;
}

function parseProbe(raw: unknown): ModelProbeResult | undefined {
  if (!isRecord(raw) || typeof raw.checkedAt !== 'number' || typeof raw.ok !== 'boolean') return undefined;
  return {
    checkedAt: raw.checkedAt,
    ok: raw.ok,
    ...(typeof raw.ttftMs === 'number' && Number.isFinite(raw.ttftMs) ? { ttftMs: raw.ttftMs } : {}),
    ...(typeof raw.totalMs === 'number' && Number.isFinite(raw.totalMs) ? { totalMs: raw.totalMs } : {}),
    ...(typeof raw.tokensPerSec === 'number' && Number.isFinite(raw.tokensPerSec) ? { tokensPerSec: raw.tokensPerSec } : {}),
    ...(typeof raw.streamingVerified === 'boolean' ? { streamingVerified: raw.streamingVerified } : {}),
    ...(typeof raw.toolsVerified === 'boolean' ? { toolsVerified: raw.toolsVerified } : {}),
    ...(typeof raw.error === 'string' && raw.error ? { error: raw.error } : {}),
  };
}

function parseEntry(raw: unknown): ModelSpec | undefined {
  if (!isRecord(raw) || !isValidModelId(raw.id) || typeof raw.apiModel !== 'string' || !raw.apiModel.trim() ||
      !isProviderId(raw.provider) || typeof raw.label !== 'string' || !raw.label.trim() ||
      typeof raw.tools !== 'boolean' || typeof raw.vision !== 'boolean') {
    return undefined;
  }
  const probe = parseProbe(raw.probe);
  return {
    id: raw.id,
    apiModel: raw.apiModel,
    provider: raw.provider,
    label: raw.label,
    tools: raw.tools,
    vision: raw.vision,
    ...(typeof raw.free === 'boolean' ? { free: raw.free } : {}),
    ...(typeof raw.contextLength === 'number' && Number.isSafeInteger(raw.contextLength) && raw.contextLength > 0 ? { contextLength: raw.contextLength } : {}),
    ...(typeof raw.maxOutputTokens === 'number' && Number.isSafeInteger(raw.maxOutputTokens) && raw.maxOutputTokens > 0 ? { maxOutputTokens: raw.maxOutputTokens } : {}),
    ...(raw.outputTokenParameter === 'max_tokens' || raw.outputTokenParameter === 'max_completion_tokens' ? { outputTokenParameter: raw.outputTokenParameter } : {}),
    ...(isRecord(raw.extraBody) ? { extraBody: raw.extraBody } : {}),
    ...(probe ? { probe } : {}),
  };
}

export class ProviderCatalogStore {
  private data: StoredCatalog = { version: 1, providers: {}, probes: {} };
  private pendingWrite: Promise<void> = Promise.resolve();

  constructor(private readonly path: string) {}

  async load(): Promise<void> {
    try {
      const parsed: unknown = JSON.parse(await readFile(this.path, 'utf8'));
      if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.providers)) return;
      const providers: StoredCatalog['providers'] = {};
      for (const [providerId, entry] of Object.entries(parsed.providers)) {
        if (!isProviderId(providerId) || !isRecord(entry) || typeof entry.checkedAt !== 'number' || !Array.isArray(entry.models)) continue;
        const models = entry.models.map(parseEntry).filter((item): item is ModelSpec =>
          item !== undefined && item.provider === providerId && providerOfModel(item.id) === providerId);
        if (models.length) providers[providerId] = { checkedAt: entry.checkedAt, models };
      }
      const probes: Record<string, ModelProbeResult> = {};
      if (isRecord(parsed.probes)) {
        for (const [modelId, rawProbe] of Object.entries(parsed.probes)) {
          const parsedProbe = parseProbe(rawProbe);
          if (parsedProbe) probes[modelId] = parsedProbe;
        }
      }
      this.data = { version: 1, providers, probes };
    } catch {
      // Fall back cleanly to built-in model presets if no catalog exists yet.
    }
  }

  private update(transform: (current: StoredCatalog) => StoredCatalog | undefined): Promise<void> {
    const write = this.pendingWrite.then(async () => {
      const nextData = transform(this.data);
      if (!nextData) return;
      const tempPath = `${this.path}.${randomUUID()}.tmp`;
      await mkdir(dirname(this.path), { recursive: true });
      try {
        await writeFile(tempPath, `${JSON.stringify(nextData, null, 2)}\n`, { flag: 'wx' });
        await rename(tempPath, this.path);
        this.data = nextData;
      } catch (error) {
        await unlink(tempPath).catch(() => undefined);
        throw error;
      }
    });
    this.pendingWrite = write.catch(() => undefined);
    return write;
  }

  saveProvider(provider: ProviderId, models: ModelSpec[], checkedAt = Date.now(), isCurrent = () => true): Promise<void> {
    return this.update((current) => {
      if (!isCurrent() || (current.providers[provider]?.checkedAt ?? 0) > checkedAt) return undefined;
      return {
        version: 1,
        providers: { ...current.providers, [provider]: { checkedAt, models } },
        probes: current.probes ?? {},
      };
    });
  }

  saveModelProbe(modelId: string, probe: ModelProbeResult): Promise<void> {
    return this.update((current) => ({
      version: 1,
      providers: current.providers,
      probes: { ...(current.probes ?? {}), [modelId]: probe },
    }));
  }

  removeProvider(provider: ProviderId): Promise<void> {
    return this.update((current) => {
      if (!Object.hasOwn(current.providers, provider)) return undefined;
      const providers = { ...current.providers };
      delete providers[provider];
      return { version: 1, providers, probes: current.probes ?? {} };
    });
  }

  private attachProbe(spec: ModelSpec): ModelSpec {
    const probe = this.data.probes?.[spec.id];
    if (!probe) return spec;
    return {
      ...spec,
      probe,
      ...(typeof probe.toolsVerified === 'boolean' ? { tools: probe.toolsVerified } : {}),
    };
  }

  resolve(modelId: string, providerNameLookup?: (providerId: ProviderId) => string | undefined): ModelSpec {
    const unprefixedNvidia = modelId.startsWith('nvidia:') ? modelId.slice('nvidia:'.length) : undefined;
    for (const entry of Object.values(this.data.providers)) {
      const found = entry.models.find((m) => m.id === modelId || (unprefixedNvidia !== undefined && m.id === unprefixedNvidia));
      if (found) return this.attachProbe(found);
    }
    const spec = modelSpec(modelId);
    const customName = providerNameLookup?.(spec.provider);
    return this.attachProbe(customName ? modelSpec(modelId, undefined, customName) : spec);
  }

  allSpecs(activeProviderIds: readonly ProviderId[] = [...new Set(['nvidia', 'openrouter', ...Object.keys(this.data.providers)])]): ModelSpec[] {
    const combined = new Map<string, ModelSpec>();
    for (const providerId of activeProviderIds) {
      const cached = this.data.providers[providerId]?.models;
      if (cached?.length) {
        for (const item of cached) combined.set(item.id, this.attachProbe(item));
      } else {
        for (const id of aiModels) {
          const spec = modelSpecs[id]!;
          if (spec.provider === providerId) combined.set(spec.id, this.attachProbe(spec));
        }
      }
    }
    return [...combined.values()].sort((a, b) => {
      if (Boolean(a.free) !== Boolean(b.free)) return a.free ? -1 : 1;
      const aBuiltin = Object.hasOwn(modelSpecs, a.id) ? 0 : 1;
      const bBuiltin = Object.hasOwn(modelSpecs, b.id) ? 0 : 1;
      if (aBuiltin !== bBuiltin) return aBuiltin - bBuiltin;
      return a.label.localeCompare(b.label);
    });
  }

  entries(activeProviderIds?: readonly ProviderId[]): ProviderModelEntry[] {
    return this.allSpecs(activeProviderIds).map(({ id, apiModel, provider, label, free, tools, vision, contextLength, maxOutputTokens, probe }) => ({
      id,
      apiModel,
      provider,
      label,
      free: Boolean(free),
      tools,
      vision,
      ...(contextLength ? { contextLength } : {}),
      ...(maxOutputTokens ? { maxOutputTokens } : {}),
      ...(probe ? { probe } : {}),
    }));
  }

  labels(activeProviderIds?: readonly ProviderId[]): Record<string, string> {
    const record: Record<string, string> = { ...aiModelLabels };
    for (const spec of this.allSpecs(activeProviderIds)) record[spec.id] = spec.label;
    return record;
  }

  connections(activeProviderIds: readonly ProviderId[] = [...new Set(['nvidia', 'openrouter', ...Object.keys(this.data.providers)])]): Record<string, ProviderConnectionStatus | null> {
    const summarize = (providerId: ProviderId): ProviderConnectionStatus | null => {
      const entry = this.data.providers[providerId];
      if (!entry) return null;
      return {
        checkedAt: entry.checkedAt,
        total: entry.models.length,
        freeCount: entry.models.filter((m) => m.free).length,
        toolCount: entry.models.filter((m) => m.tools).length,
      };
    };
    return Object.fromEntries(activeProviderIds.map((id) => [id, summarize(id)]));
  }
}
