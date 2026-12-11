import type { ReactNode } from 'react';
import {
  Box,
  Button,
  Chip,
  Divider,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import HubIcon from '@mui/icons-material/Hub';
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import CloudQueueOutlinedIcon from '@mui/icons-material/CloudQueueOutlined';
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined';
import VpnKeyOutlinedIcon from '@mui/icons-material/VpnKeyOutlined';
import ChatBubbleOutlineOutlinedIcon from '@mui/icons-material/ChatBubbleOutlineOutlined';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import StopRoundedIcon from '@mui/icons-material/StopRounded';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined';
import LightModeOutlinedIcon from '@mui/icons-material/LightModeOutlined';
import ViewSidebarOutlinedIcon from '@mui/icons-material/ViewSidebarOutlined';
import type { ConnectorSnapshot } from '../../shared/contracts/connector-api.cjs';
import { monoFont } from '../theme/gateway-theme';
import { LiveConnectionsPanel } from '../features/connections/LiveConnectionsPanel';

export type NavSection = 'dashboard' | 'providers' | 'models' | 'clients' | 'test-chat' | 'settings';

interface GatewayLayoutProps {
  snapshot: ConnectorSnapshot;
  section: NavSection;
  onSelectSection: (section: NavSection) => void;
  monitorOpen: boolean;
  onToggleMonitor: () => void;
  resolvedThemeMode: 'dark' | 'light';
  onToggleTheme: () => void;
  onToggleApi: () => void;
  onTogglePaidLock: () => void;
  onCopyBaseUrl: () => void;
  onAbortConnection: (id: string) => void;
  onClearRecent: () => void;
  children: ReactNode;
}

const navItems: { id: NavSection; label: string; icon: ReactNode }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: <DashboardOutlinedIcon fontSize="small" /> },
  { id: 'providers', label: 'Providers', icon: <CloudQueueOutlinedIcon fontSize="small" /> },
  { id: 'models', label: 'Models & Aliases', icon: <LayersOutlinedIcon fontSize="small" /> },
  { id: 'clients', label: 'Client Apps', icon: <VpnKeyOutlinedIcon fontSize="small" /> },
  { id: 'test-chat', label: 'Test Chat', icon: <ChatBubbleOutlineOutlinedIcon fontSize="small" /> },
  { id: 'settings', label: 'Settings', icon: <TuneOutlinedIcon fontSize="small" /> },
];

function healthColor(status: string | undefined): string {
  switch (status) {
    case 'ready': return '#10b981';
    case 'checking': return '#f59e0b';
    case 'error': return '#f43f5e';
    default: return '#64748b';
  }
}

export function GatewayLayout({
  snapshot,
  section,
  onSelectSection,
  monitorOpen,
  onToggleMonitor,
  resolvedThemeMode,
  onToggleTheme,
  onToggleApi,
  onTogglePaidLock,
  onCopyBaseUrl,
  onAbortConnection,
  onClearRecent,
  children,
}: GatewayLayoutProps) {
  const { apiStatus, settings, providers, providerHealth, providerConnections, activeConnections, recentConnections, usage } = snapshot;

  return (
    <Box sx={{ height: '100vh', width: '100vw', display: 'flex', flexDirection: 'column', bgcolor: 'background.default', overflow: 'hidden' }}>
      {/* Gateway Top Bar */}
      <Box
        sx={{
          height: 54,
          px: 2,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: 1,
          borderColor: 'divider',
          bgcolor: 'background.paper',
          flexShrink: 0,
        }}
      >
        <Stack direction="row" spacing={1.25} alignItems="center">
          <Box
            sx={{
              width: 30,
              height: 30,
              borderRadius: 1.5,
              display: 'grid',
              placeItems: 'center',
              bgcolor: 'primary.main',
              color: (t) => t.palette.mode === 'dark' ? '#042f2e' : '#ffffff',
            }}
          >
            <HubIcon fontSize="small" />
          </Box>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, letterSpacing: '-0.01em' }}>
            AI Bava Connector
          </Typography>
          <Chip size="small" label={`v${snapshot.version}`} variant="outlined" sx={{ height: 21, fontSize: 11, fontFamily: monoFont }} />
        </Stack>

        <Stack direction="row" spacing={1} alignItems="center">
          {/* API Server Status Pill */}
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 0.75,
              px: 1.25,
              py: 0.4,
              borderRadius: 2,
              border: 1,
              borderColor: apiStatus.running ? 'success.main' : 'divider',
              bgcolor: 'background.default',
            }}
          >
            <Box
              sx={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                bgcolor: apiStatus.running ? 'success.main' : 'text.disabled',
              }}
            />
            <Typography variant="caption" sx={{ fontFamily: monoFont, fontWeight: 600 }}>
              {apiStatus.host}:{apiStatus.port}
            </Typography>
            <Tooltip title="Copy Unified API Base URL">
              <IconButton size="small" onClick={onCopyBaseUrl} sx={{ p: 0.3 }}>
                <ContentCopyIcon sx={{ fontSize: 14 }} />
              </IconButton>
            </Tooltip>
            <Button
              size="small"
              variant="text"
              color={apiStatus.running ? 'error' : 'success'}
              startIcon={apiStatus.running ? <StopRoundedIcon fontSize="small" /> : <PlayArrowRoundedIcon fontSize="small" />}
              onClick={onToggleApi}
              sx={{ py: 0.1, px: 0.75, minWidth: 0, fontSize: 12 }}
            >
              {apiStatus.running ? 'Stop' : 'Start'}
            </Button>
          </Box>

          {/* Paid Lock Quick Toggle */}
          <Tooltip title={settings.curation.paidLock ? 'Paid Lock ON — only free models allowed. Click to unlock.' : 'Paid Lock OFF — click to restrict API to free models only.'}>
            <Chip
              size="small"
              icon={settings.curation.paidLock ? <LockOutlinedIcon sx={{ fontSize: 15 }} /> : <LockOpenOutlinedIcon sx={{ fontSize: 15 }} />}
              label={settings.curation.paidLock ? 'Free-Only Lock' : 'Paid Allowed'}
              color={settings.curation.paidLock ? 'warning' : 'default'}
              variant={settings.curation.paidLock ? 'filled' : 'outlined'}
              onClick={onTogglePaidLock}
              sx={{ cursor: 'pointer' }}
            />
          </Tooltip>

          <Tooltip title={resolvedThemeMode === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}>
            <IconButton size="small" onClick={onToggleTheme}>
              {resolvedThemeMode === 'dark' ? <LightModeOutlinedIcon fontSize="small" /> : <DarkModeOutlinedIcon fontSize="small" />}
            </IconButton>
          </Tooltip>

          <Tooltip title={monitorOpen ? 'Hide Live Connections Monitor' : 'Show Live Connections Monitor'}>
            <IconButton size="small" color={monitorOpen ? 'primary' : 'default'} onClick={onToggleMonitor}>
              <ViewSidebarOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Stack>
      </Box>

      {/* Main 3-Column Body */}
      <Box sx={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
        {/* Left Navigation + Live Provider Health Rail */}
        <Box
          sx={{
            width: 224,
            minWidth: 204,
            display: 'flex',
            flexDirection: 'column',
            borderRight: 1,
            borderColor: 'divider',
            bgcolor: 'background.paper',
            flexShrink: 0,
          }}
        >
          <List dense sx={{ px: 1, py: 1.25 }}>
            {navItems.map((item) => (
              <ListItemButton
                key={item.id}
                selected={section === item.id}
                onClick={() => onSelectSection(item.id)}
                sx={{
                  borderRadius: 1.5,
                  mb: 0.35,
                  '&.Mui-selected': {
                    bgcolor: (t) => t.palette.mode === 'dark' ? 'rgba(45, 212, 191, 0.14)' : 'rgba(15, 118, 110, 0.1)',
                    color: 'primary.main',
                    '& .MuiListItemIcon-root': { color: 'primary.main' },
                  },
                }}
              >
                <ListItemIcon sx={{ minWidth: 32 }}>{item.icon}</ListItemIcon>
                <ListItemText primary={item.label} primaryTypographyProps={{ fontSize: 13.5, fontWeight: section === item.id ? 700 : 500 }} />
              </ListItemButton>
            ))}
          </List>

          <Divider />

          <Box sx={{ p: 1.5, flex: 1, overflowY: 'auto' }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Providers ({providers.length})
            </Typography>
            <Stack spacing={0.75} sx={{ mt: 1 }}>
              {providers.map((p) => {
                const health = providerHealth[p.id];
                const conn = providerConnections[p.id];
                return (
                  <Box
                    key={p.id}
                    onClick={() => onSelectSection('providers')}
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      px: 1,
                      py: 0.6,
                      borderRadius: 1.25,
                      cursor: 'pointer',
                      opacity: p.enabled ? 1 : 0.45,
                      '&:hover': { bgcolor: 'action.hover' },
                    }}
                  >
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0 }}>
                      <Box
                        sx={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          bgcolor: p.enabled ? healthColor(health?.status) : 'text.disabled',
                          flexShrink: 0,
                        }}
                      />
                      <Typography variant="caption" sx={{ fontWeight: 600 }} noWrap>
                        {p.name}
                      </Typography>
                    </Stack>
                    <Typography variant="caption" color="text.secondary" sx={{ fontFamily: monoFont, fontSize: 10.5 }}>
                      {conn ? conn.total : '—'}
                    </Typography>
                  </Box>
                );
              })}
            </Stack>
          </Box>
        </Box>

        {/* Center Workspace */}
        <Box sx={{ flex: 1, minWidth: 0, height: '100%', overflowY: 'auto', p: 2.5 }}>
          {children}
        </Box>

        {/* Right Live Connections Monitor */}
        {monitorOpen && (
          <LiveConnectionsPanel
            active={activeConnections}
            recent={recentConnections}
            usage={usage}
            onAbort={onAbortConnection}
            onClearRecent={onClearRecent}
          />
        )}
      </Box>
    </Box>
  );
}
