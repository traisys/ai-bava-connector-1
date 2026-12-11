import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Divider,
  FormControlLabel,
  MenuItem,
  Paper,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import type { ConnectorSnapshot } from '../../../shared/contracts/connector-api.cjs';
import type { ThemeSource } from '../../../shared/types/connector.cjs';
import { getConnectorApi } from '../../api/connector-client';
import { monoFont } from '../../theme/gateway-theme';

interface SettingsViewProps {
  snapshot: ConnectorSnapshot;
  onSnapshot: (next: ConnectorSnapshot) => void;
  onNotify: (message: string) => void;
}

export function SettingsView({ snapshot, onSnapshot, onNotify }: SettingsViewProps) {
  const api = getConnectorApi();
  const { settings } = snapshot;

  const [host, setHost] = useState(settings.api.host);
  const [port, setPort] = useState(String(settings.api.port));
  const [autoStart, setAutoStart] = useState(settings.api.autoStart);
  const [requireAuth, setRequireAuth] = useState(settings.api.requireAuth);
  const [saving, setSaving] = useState(false);

  const isNonLoopback = host.trim() !== '127.0.0.1' && host.trim() !== 'localhost' && host.trim() !== '::1';

  const handleSaveApi = async () => {
    setSaving(true);
    try {
      const parsedPort = Number.parseInt(port, 10);
      const next = await api.updateApiConfig({
        host: host.trim(),
        port: parsedPort,
        autoStart,
        requireAuth,
      });
      onSnapshot(next);
      onNotify('Local API server settings saved.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Could not update API server settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 760 }}>
      <Box>
        <Typography variant="h5">Settings</Typography>
        <Typography variant="body2" color="text.secondary">
          Configure local Unified API Server binding, authentication, theme, and Windows System Tray behavior.
        </Typography>
      </Box>

      <Paper sx={{ p: 2.5 }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1.5 }}>Local Unified API Server</Typography>
        <Stack spacing={2}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              size="small"
              label="Bind Host"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              helperText="Default: 127.0.0.1 (loopback only)"
              sx={{ flex: 1 }}
              slotProps={{ htmlInput: { style: { fontFamily: monoFont } } }}
            />
            <TextField
              size="small"
              label="Port"
              type="number"
              value={port}
              onChange={(e) => setPort(e.target.value)}
              helperText="1024 – 65535 (default: 11435)"
              sx={{ width: 180 }}
              slotProps={{ htmlInput: { style: { fontFamily: monoFont } } }}
            />
          </Stack>

          {isNonLoopback && (
            <Alert severity="warning">
              Binding to <code>{host}</code> exposes the Unified API outside loopback. Keep <strong>Require Client Auth</strong> enabled on LAN interfaces.
            </Alert>
          )}

          <FormControlLabel
            control={<Switch checked={autoStart} onChange={(_e, v) => setAutoStart(v)} />}
            label="Auto-start Unified API server when AI Bava Connector launches"
          />
          <FormControlLabel
            control={<Switch checked={requireAuth} onChange={(_e, v) => setRequireAuth(v)} />}
            label="Require valid Client Profile Bearer token on /v1/* endpoints"
          />

          <Box>
            <Button variant="contained" startIcon={<SaveOutlinedIcon />} onClick={handleSaveApi} disabled={saving}>
              {saving ? 'Applying...' : 'Save & Apply API Settings'}
            </Button>
          </Box>
        </Stack>
      </Paper>

      <Paper sx={{ p: 2.5 }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1.5 }}>Desktop &amp; System Tray</Typography>
        <Stack spacing={2}>
          <TextField
            select
            size="small"
            label="Color Theme"
            value={settings.theme}
            onChange={async (e) => {
              onSnapshot(await api.setTheme(e.target.value as ThemeSource));
              onNotify('Theme updated.');
            }}
            sx={{ maxWidth: 260 }}
          >
            <MenuItem value="dark">Dark (Gateway Console)</MenuItem>
            <MenuItem value="light">Light</MenuItem>
            <MenuItem value="system">Follow Windows System Theme</MenuItem>
          </TextField>

          <FormControlLabel
            control={
              <Switch
                checked={settings.minimizeToTray}
                onChange={async (_e, checked) => {
                  onSnapshot(await api.setMinimizeToTray(checked));
                  onNotify(checked ? 'Closing window will minimize to System Tray.' : 'Closing window will exit the application.');
                }}
              />
            }
            label="Minimize to Windows System Tray when closing window (keeps local API running for AI Bava Coder)"
          />
        </Stack>
      </Paper>

      <Paper sx={{ p: 2.5 }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1 }}>Profile Isolation &amp; About</Typography>
        <Divider sx={{ mb: 1.5 }} />
        <Stack spacing={0.5}>
          <Typography variant="body2"><strong>Product:</strong> AI Bava Connector v{snapshot.version}</Typography>
          <Typography variant="body2"><strong>App ID:</strong> <code>com.bavastudio.aibavaconnector</code></Typography>
          <Typography variant="body2"><strong>Data Directory:</strong> <code>%APPDATA%\AI-Bava-Connector</code> (isolated from AI Bava Coder)</Typography>
          <Typography variant="body2"><strong>Credential Protection:</strong> Windows DPAPI (<code>safeStorage</code>)</Typography>
        </Stack>
      </Paper>
    </Stack>
  );
}
