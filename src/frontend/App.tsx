import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  CircularProgress,
  CssBaseline,
  Snackbar,
  ThemeProvider,
  Typography,
} from '@mui/material';
import type { ConnectorSnapshot } from '../shared/contracts/connector-api.cjs';
import type { ConnectionMonitorEvent } from '../shared/types/connector.cjs';
import { copyToClipboard, getConnectorApi } from './api/connector-client';
import { buildGatewayTheme } from './theme/gateway-theme';
import { GatewayLayout, type NavSection } from './layout/GatewayLayout';
import { DashboardView } from './features/dashboard/DashboardView';
import { ProvidersView } from './features/providers/ProvidersView';
import { ModelsView } from './features/models/ModelsView';
import { ClientsView } from './features/clients/ClientsView';
import { TestChatView } from './features/test-chat/TestChatView';
import { SettingsView } from './features/settings/SettingsView';

function resolveThemeMode(source: 'dark' | 'light' | 'system', prefersDark: boolean): 'dark' | 'light' {
  if (source === 'system') return prefersDark ? 'dark' : 'light';
  return source;
}

export function App() {
  const api = getConnectorApi();
  const [snapshot, setSnapshot] = useState<ConnectorSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [section, setSection] = useState<NavSection>('dashboard');
  const [monitorOpen, setMonitorOpen] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [prefersDark, setPrefersDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    let alive = true;
    api.getSnapshot()
      .then((snap) => { if (alive) setSnapshot(snap); })
      .catch((err: unknown) => {
        if (alive) setLoadError(err instanceof Error ? err.message : 'Could not load connector state.');
      });

    const unsubState = api.onStateChanged((next) => setSnapshot(next));
    const unsubConn = api.onConnectionEvent((ev: ConnectionMonitorEvent) => {
      setSnapshot((prev) => {
        if (!prev) return prev;
        if (ev.type === 'clear') return { ...prev, recentConnections: [] };
        if (!ev.connection) return prev;
        const conn = ev.connection;
        const isLive = conn.phase === 'connecting' || conn.phase === 'streaming' || conn.phase === 'retrying';
        const active = isLive
          ? [conn, ...prev.activeConnections.filter((c) => c.id !== conn.id)]
          : prev.activeConnections.filter((c) => c.id !== conn.id);
        const recent = isLive
          ? prev.recentConnections
          : [conn, ...prev.recentConnections.filter((c) => c.id !== conn.id)].slice(0, 100);
        return { ...prev, activeConnections: active, recentConnections: recent };
      });
      if (ev.type === 'upsert' && ev.connection && (ev.connection.phase === 'completed' || ev.connection.phase === 'error' || ev.connection.phase === 'aborted')) {
        void api.getSnapshot().then((next) => setSnapshot(next)).catch(() => undefined);
      }
    });

    return () => {
      alive = false;
      unsubState();
      unsubConn();
    };
  }, [api]);

  const themeMode = resolveThemeMode(snapshot?.settings.theme ?? 'dark', prefersDark);
  const theme = useMemo(() => buildGatewayTheme(themeMode), [themeMode]);

  if (loadError) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <Box sx={{ p: 4 }}>
          <Alert severity="error">{loadError}</Alert>
        </Box>
      </ThemeProvider>
    );
  }

  if (!snapshot) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <Box sx={{ height: '100vh', display: 'grid', placeItems: 'center' }}>
          <Box sx={{ textAlign: 'center' }}>
            <CircularProgress size={32} />
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
              Starting AI Bava Connector...
            </Typography>
          </Box>
        </Box>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <GatewayLayout
        snapshot={snapshot}
        section={section}
        onSelectSection={setSection}
        monitorOpen={monitorOpen}
        onToggleMonitor={() => setMonitorOpen((v) => !v)}
        resolvedThemeMode={themeMode}
        onToggleTheme={async () => {
          const nextTheme = themeMode === 'dark' ? 'light' : 'dark';
          setSnapshot(await api.setTheme(nextTheme));
        }}
        onToggleApi={async () => {
          try {
            const next = snapshot.apiStatus.running ? await api.stopApiServer() : await api.startApiServer();
            setSnapshot(next);
            setToast(next.apiStatus.running ? `Local API started on ${next.apiStatus.baseUrl}` : 'Local API stopped.');
          } catch (err) {
            setToast(err instanceof Error ? err.message : 'Could not toggle API server.');
          }
        }}
        onTogglePaidLock={async () => {
          const nextLock = !snapshot.settings.curation.paidLock;
          setSnapshot(await api.updateCuration({ paidLock: nextLock }));
          setToast(nextLock ? 'Paid Lock enabled — only free models allowed.' : 'Paid Lock disabled.');
        }}
        onCopyBaseUrl={async () => {
          if (await copyToClipboard(snapshot.apiStatus.baseUrl)) {
            setToast(`Copied ${snapshot.apiStatus.baseUrl}`);
          }
        }}
        onAbortConnection={async (id) => {
          const ok = await api.abortConnection(id);
          if (ok) setToast('Connection aborted.');
        }}
        onClearRecent={async () => {
          setSnapshot(await api.clearRecentConnections());
        }}
      >
        {section === 'dashboard' && (
          <DashboardView
            snapshot={snapshot}
            onNotify={setToast}
            onResetUsage={async () => {
              setSnapshot(await api.resetUsage());
              setToast('Resource usage statistics reset.');
            }}
          />
        )}
        {section === 'providers' && (
          <ProvidersView snapshot={snapshot} onSnapshot={setSnapshot} onNotify={setToast} />
        )}
        {section === 'models' && (
          <ModelsView snapshot={snapshot} onSnapshot={setSnapshot} onNotify={setToast} />
        )}
        {section === 'clients' && (
          <ClientsView snapshot={snapshot} onSnapshot={setSnapshot} onNotify={setToast} />
        )}
        {section === 'test-chat' && (
          <TestChatView snapshot={snapshot} onSnapshot={setSnapshot} />
        )}
        {section === 'settings' && (
          <SettingsView snapshot={snapshot} onSnapshot={setSnapshot} onNotify={setToast} />
        )}
      </GatewayLayout>

      <Snackbar
        open={Boolean(toast)}
        autoHideDuration={3200}
        onClose={() => setToast(null)}
        message={toast}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      />
    </ThemeProvider>
  );
}
