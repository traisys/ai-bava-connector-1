import type { ConnectorApi } from '../shared/contracts/connector-api.cjs';

declare global {
  interface Window {
    connector: ConnectorApi;
  }
}

const el = document.getElementById('status');
if (el && window.connector) {
  window.connector.getSnapshot().then((snap) => {
    el.textContent = JSON.stringify({
      version: snap.version,
      apiStatus: snap.apiStatus,
      providers: snap.providers.map((p) => ({ id: p.id, name: p.name, enabled: p.enabled })),
      exposedModelsCount: snap.exposedModelIds.length,
      aliasesCount: snap.aliases.length,
      clientsCount: snap.clients.length,
    }, null, 2);
  }).catch((err: unknown) => {
    el.textContent = `Error loading snapshot: ${err instanceof Error ? err.message : String(err)}`;
  });
}
