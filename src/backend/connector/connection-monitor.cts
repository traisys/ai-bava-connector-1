import { randomUUID } from 'node:crypto';
import type {
  ConnectionMonitorEvent,
  ConnectionPhase,
  ConnectionTokenUsage,
  LiveConnectionRecord,
} from '../../shared/types/connector.cjs';
import type { ProviderId } from '../../shared/types/provider.cjs';

interface ActiveEntry {
  record: LiveConnectionRecord;
  controller: AbortController;
}

export interface BeginConnectionInput {
  source: 'api' | 'test-chat' | 'probe';
  clientId?: string;
  clientName: string;
  method: string;
  endpoint: string;
  requestedModel: string;
  resolvedModel: string;
  providerId: ProviderId;
  providerName: string;
  stream: boolean;
  externalSignal?: AbortSignal;
}

const maxRecentConnections = 100;

export class ConnectionMonitor {
  private readonly active = new Map<string, ActiveEntry>();
  private recent: LiveConnectionRecord[] = [];
  private readonly listeners = new Set<(event: ConnectionMonitorEvent) => void>();

  subscribe(listener: (event: ConnectionMonitorEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private emit(event: ConnectionMonitorEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Telemetry listeners must never interrupt active API requests.
      }
    }
  }

  begin(input: BeginConnectionInput): { id: string; signal: AbortSignal; record: LiveConnectionRecord } {
    const id = randomUUID().slice(0, 12);
    const controller = new AbortController();
    if (input.externalSignal) {
      if (input.externalSignal.aborted) {
        controller.abort(input.externalSignal.reason);
      } else {
        input.externalSignal.addEventListener('abort', () => controller.abort(input.externalSignal!.reason), { once: true });
      }
    }
    const record: LiveConnectionRecord = {
      id,
      source: input.source,
      ...(input.clientId ? { clientId: input.clientId } : {}),
      clientName: input.clientName,
      method: input.method,
      endpoint: input.endpoint,
      requestedModel: input.requestedModel,
      resolvedModel: input.resolvedModel,
      providerId: input.providerId,
      providerName: input.providerName,
      stream: input.stream,
      phase: 'connecting',
      startedAt: Date.now(),
      retries: 0,
    };
    this.active.set(id, { record, controller });
    this.emit({ type: 'upsert', connection: { ...record } });
    return { id, signal: controller.signal, record };
  }

  update(
    id: string,
    patch: {
      phase?: ConnectionPhase;
      ttftMs?: number;
      retries?: number;
      statusCode?: number;
      usage?: ConnectionTokenUsage;
    },
  ): void {
    const entry = this.active.get(id);
    if (!entry) return;
    if (patch.phase !== undefined) entry.record.phase = patch.phase;
    if (patch.ttftMs !== undefined && entry.record.ttftMs === undefined) entry.record.ttftMs = patch.ttftMs;
    if (patch.retries !== undefined) entry.record.retries = patch.retries;
    if (patch.statusCode !== undefined) entry.record.statusCode = patch.statusCode;
    if (patch.usage !== undefined) entry.record.usage = patch.usage;
    this.emit({ type: 'upsert', connection: { ...entry.record } });
  }

  finish(
    id: string,
    outcome: 'completed' | 'error' | 'aborted',
    patch?: {
      statusCode?: number;
      usage?: ConnectionTokenUsage;
      retries?: number;
      error?: string;
    },
  ): LiveConnectionRecord | undefined {
    const entry = this.active.get(id);
    if (!entry) return undefined;
    this.active.delete(id);
    const finishedAt = Date.now();
    entry.record.phase = outcome;
    entry.record.finishedAt = finishedAt;
    entry.record.durationMs = Math.max(1, finishedAt - entry.record.startedAt);
    if (patch?.statusCode !== undefined) entry.record.statusCode = patch.statusCode;
    if (patch?.usage !== undefined) entry.record.usage = patch.usage;
    if (patch?.retries !== undefined) entry.record.retries = patch.retries;
    if (patch?.error !== undefined) entry.record.error = patch.error;
    const finalized = { ...entry.record };
    this.recent.unshift(finalized);
    if (this.recent.length > maxRecentConnections) {
      this.recent.length = maxRecentConnections;
    }
    this.emit({ type: 'upsert', connection: finalized });
    return finalized;
  }

  abort(id: string): boolean {
    const entry = this.active.get(id);
    if (!entry) return false;
    entry.controller.abort(new Error('Connection aborted by user in Live Connections Monitor.'));
    this.finish(id, 'aborted', { error: 'Aborted by user' });
    return true;
  }

  abortAll(): void {
    for (const id of [...this.active.keys()]) {
      const entry = this.active.get(id);
      if (!entry) continue;
      entry.controller.abort(new Error('Connector server shutting down.'));
      this.finish(id, 'aborted', { error: 'Server shutdown' });
    }
  }

  activeList(): LiveConnectionRecord[] {
    return [...this.active.values()].map((entry) => ({ ...entry.record }));
  }

  recentList(): LiveConnectionRecord[] {
    return this.recent.map((record) => ({ ...record }));
  }

  clearRecent(): void {
    this.recent = [];
    this.emit({ type: 'clear' });
  }
}
