import type {
  ModelProbeResult,
  ModelSpec,
  ProviderConfig,
  ProviderId,
} from '../../shared/types/provider.cjs';
import type { ConnectionTokenUsage } from '../../shared/types/connector.cjs';
import { ChatError } from '../../shared/utils/errors.cjs';
import {
  isValidModelId,
  probeProviderModel,
  proxyChatCompletions,
  proxyEmbeddings,
  type ProviderCatalogStore,
  type ProviderKeyStore,
  type ProviderRegistryStore,
} from '../providers/index.cjs';
import type {
  ClientProfileStore,
  ConnectorSettingsStore,
  ModelAliasStore,
  ResourceUsageStore,
} from '../storage/connector-stores.cjs';
import { ConnectionMonitor } from './connection-monitor.cjs';

export interface ResolvedModelTarget {
  requestedModel: string;
  aliasUsed?: string;
  spec: ModelSpec;
  provider: ProviderConfig;
}

export interface ExecutionContext {
  source: 'api' | 'test-chat';
  clientId?: string;
  clientName: string;
  endpoint: string;
  signal?: AbortSignal;
}

export interface ExposedModelRecord {
  id: string;
  object: 'model';
  created: number;
  owned_by: string;
  display_name: string;
  provider: ProviderId;
  provider_name: string;
  free: boolean;
  tools: boolean;
  vision: boolean;
  alias_target?: string;
}

export class ConnectorCore {
  constructor(
    readonly registry: ProviderRegistryStore,
    readonly catalog: ProviderCatalogStore,
    readonly keys: ProviderKeyStore,
    readonly settings: ConnectorSettingsStore,
    readonly aliases: ModelAliasStore,
    readonly clients: ClientProfileStore,
    readonly usage: ResourceUsageStore,
    readonly monitor: ConnectionMonitor,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  activeProviderIds(): ProviderId[] {
    return this.registry.list().filter((p) => p.enabled !== false).map((p) => p.id);
  }

  resolveTarget(requestedModel: string): ResolvedModelTarget {
    const raw = requestedModel.trim();
    if (!raw) throw new ChatError('Model identifier is required.', 'invalid_model');

    let targetId = raw;
    let aliasUsed: string | undefined;
    if (raw.toLowerCase().startsWith('bava/')) {
      const alias = this.aliases.resolve(raw);
      if (!alias) {
        throw new ChatError(`Model alias "${raw}" is not configured.`, 'alias_not_found');
      }
      targetId = alias.targetModelId;
      aliasUsed = alias.alias;
    }

    if (!isValidModelId(targetId)) {
      throw new ChatError(`Unsupported model identifier: "${targetId}".`, 'invalid_model');
    }

    const spec = this.catalog.resolve(targetId, (id) => this.registry.get(id)?.name);
    const provider = this.registry.get(spec.provider);
    if (!provider) {
      throw new ChatError(`Provider "${spec.provider}" is not configured.`, 'provider_not_found');
    }
    if (provider.enabled === false) {
      throw new ChatError(`Provider "${provider.name}" is currently disabled.`, 'provider_disabled');
    }

    const { curation } = this.settings.get();
    if (curation.paidLock && !spec.free) {
      throw new ChatError(
        `Model "${spec.id}" is blocked because Paid Lock (Free-Only mode) is enabled.`,
        'paid_model_locked',
      );
    }

    return { requestedModel: raw, aliasUsed, spec, provider };
  }

  listExposedModels(): ExposedModelRecord[] {
    const enabledProviders = this.activeProviderIds();
    const { curation } = this.settings.get();
    const allSpecs = this.catalog.allSpecs(enabledProviders);
    const selectedSet = new Set(curation.exposedModels);

    const visibleSpecs = allSpecs.filter((spec) => {
      if (curation.paidLock && !spec.free) return false;
      if (curation.exposureMode === 'free-only') return Boolean(spec.free);
      if (curation.exposureMode === 'selected') return selectedSet.has(spec.id);
      return true;
    });

    const created = Math.floor(Date.now() / 1000);
    const records: ExposedModelRecord[] = [];

    // Expose configured aliases first so client dropdowns surface bava/* slots immediately.
    for (const alias of this.aliases.list()) {
      try {
        const target = this.resolveTarget(alias.alias);
        records.push({
          id: alias.alias,
          object: 'model',
          created,
          owned_by: 'ai-bava-connector',
          display_name: `${alias.alias} → ${target.provider.name} / ${target.spec.apiModel}`,
          provider: target.provider.id,
          provider_name: target.provider.name,
          free: Boolean(target.spec.free),
          tools: target.spec.tools,
          vision: target.spec.vision,
          alias_target: target.spec.id,
        });
      } catch {
        // Skip aliases pointing to disabled/locked/removed targets.
      }
    }

    for (const spec of visibleSpecs) {
      const exposedId = spec.id.startsWith(`${spec.provider}:`) ? spec.id : `${spec.provider}:${spec.id}`;
      const providerName = this.registry.get(spec.provider)?.name ?? spec.provider;
      records.push({
        id: exposedId,
        object: 'model',
        created,
        owned_by: spec.provider,
        display_name: `${providerName} / ${spec.apiModel}`,
        provider: spec.provider,
        provider_name: providerName,
        free: Boolean(spec.free),
        tools: spec.tools,
        vision: spec.vision,
      });
    }

    return records;
  }

  private async readApiKeyFor(provider: ProviderConfig): Promise<string> {
    const key = await this.keys.read(provider.id, provider.name);
    if (!key && !provider.apiKeyOptional) {
      throw new ChatError(`API key for ${provider.name} is not configured in AI Bava Connector.`, 'provider_auth');
    }
    return key ?? '';
  }

  async openChatCompletion(
    requestBody: Record<string, unknown>,
    ctx: ExecutionContext,
  ): Promise<{
    connectionId: string;
    signal: AbortSignal;
    target: ResolvedModelTarget;
    response: Response;
    retries: number;
    finish: (outcome: 'completed' | 'error' | 'aborted', usage?: ConnectionTokenUsage, statusCode?: number, error?: string) => void;
    markFirstToken: () => void;
  }> {
    const requestedModel = typeof requestBody.model === 'string' ? requestBody.model : '';
    const target = this.resolveTarget(requestedModel);
    const stream = requestBody.stream === true;
    const apiKey = await this.readApiKeyFor(target.provider);

    const startedPerf = performance.now();
    const { id: connectionId, signal } = this.monitor.begin({
      source: ctx.source,
      clientId: ctx.clientId,
      clientName: ctx.clientName,
      method: 'POST',
      endpoint: ctx.endpoint,
      requestedModel: target.requestedModel,
      resolvedModel: target.spec.id,
      providerId: target.provider.id,
      providerName: target.provider.name,
      stream,
      externalSignal: ctx.signal,
    });

    let retries = 0;
    let finished = false;
    const finish = (
      outcome: 'completed' | 'error' | 'aborted',
      usage?: ConnectionTokenUsage,
      statusCode?: number,
      error?: string,
    ) => {
      if (finished) return;
      finished = true;
      this.monitor.finish(connectionId, outcome, { statusCode, usage, retries, error });
      this.usage.record({
        providerId: target.provider.id,
        modelId: target.spec.id,
        clientName: ctx.clientName,
        outcome,
        retries,
        usage,
      });
    };

    try {
      const upstream = await proxyChatCompletions(target.provider, target.spec, apiKey, requestBody, {
        signal,
        fetchImpl: this.fetchImpl,
        onRetry: (attempt, statusCode) => {
          retries = attempt;
          this.monitor.update(connectionId, { phase: 'retrying', retries: attempt, statusCode });
        },
      });
      retries = upstream.retries;
      this.monitor.update(connectionId, {
        phase: stream ? 'streaming' : 'connecting',
        statusCode: upstream.response.status,
        retries,
      });
      return {
        connectionId,
        signal,
        target,
        response: upstream.response,
        retries,
        finish,
        markFirstToken: () => {
          this.monitor.update(connectionId, {
            phase: 'streaming',
            ttftMs: Math.max(1, Math.round(performance.now() - startedPerf)),
          });
        },
      };
    } catch (error) {
      const aborted = signal.aborted;
      const statusCode = (error as { statusCode?: number }).statusCode;
      const message = error instanceof Error ? error.message : 'Upstream request failed.';
      finish(aborted ? 'aborted' : 'error', undefined, statusCode, message);
      throw error;
    }
  }

  async openEmbeddings(
    requestBody: Record<string, unknown>,
    ctx: ExecutionContext,
  ): Promise<{
    connectionId: string;
    target: ResolvedModelTarget;
    response: Response;
    finish: (outcome: 'completed' | 'error' | 'aborted', usage?: ConnectionTokenUsage, statusCode?: number, error?: string) => void;
  }> {
    const requestedModel = typeof requestBody.model === 'string' ? requestBody.model : '';
    const target = this.resolveTarget(requestedModel);
    const apiKey = await this.readApiKeyFor(target.provider);
    const { id: connectionId, signal } = this.monitor.begin({
      source: ctx.source,
      clientId: ctx.clientId,
      clientName: ctx.clientName,
      method: 'POST',
      endpoint: ctx.endpoint,
      requestedModel: target.requestedModel,
      resolvedModel: target.spec.id,
      providerId: target.provider.id,
      providerName: target.provider.name,
      stream: false,
      externalSignal: ctx.signal,
    });

    let retries = 0;
    let finished = false;
    const finish = (
      outcome: 'completed' | 'error' | 'aborted',
      usage?: ConnectionTokenUsage,
      statusCode?: number,
      error?: string,
    ) => {
      if (finished) return;
      finished = true;
      this.monitor.finish(connectionId, outcome, { statusCode, usage, retries, error });
      this.usage.record({
        providerId: target.provider.id,
        modelId: target.spec.id,
        clientName: ctx.clientName,
        outcome,
        retries,
        usage,
      });
    };

    try {
      const upstream = await proxyEmbeddings(target.provider, target.spec, apiKey, requestBody, {
        signal,
        fetchImpl: this.fetchImpl,
        onRetry: (attempt, statusCode) => {
          retries = attempt;
          this.monitor.update(connectionId, { phase: 'retrying', retries: attempt, statusCode });
        },
      });
      retries = upstream.retries;
      return { connectionId, target, response: upstream.response, finish };
    } catch (error) {
      const aborted = signal.aborted;
      const statusCode = (error as { statusCode?: number }).statusCode;
      const message = error instanceof Error ? error.message : 'Upstream embeddings request failed.';
      finish(aborted ? 'aborted' : 'error', undefined, statusCode, message);
      throw error;
    }
  }

  async probeModel(modelId: string): Promise<ModelProbeResult> {
    const target = this.resolveTarget(modelId);
    const apiKey = await this.readApiKeyFor(target.provider);
    const { id: connectionId, signal } = this.monitor.begin({
      source: 'probe',
      clientName: 'Model Probe',
      method: 'POST',
      endpoint: '/probe',
      requestedModel: target.requestedModel,
      resolvedModel: target.spec.id,
      providerId: target.provider.id,
      providerName: target.provider.name,
      stream: true,
    });

    const result = await probeProviderModel(target.provider, target.spec, apiKey, signal, this.fetchImpl);
    this.monitor.finish(connectionId, result.ok ? 'completed' : (signal.aborted ? 'aborted' : 'error'), {
      statusCode: result.ok ? 200 : 502,
      ...(result.error ? { error: result.error } : {}),
    });
    await this.catalog.saveModelProbe(target.spec.id, result);
    return result;
  }
}
