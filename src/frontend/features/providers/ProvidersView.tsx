import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  MenuItem,
  Paper,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import KeyOutlinedIcon from '@mui/icons-material/KeyOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import SpeedOutlinedIcon from '@mui/icons-material/SpeedOutlined';
import type { ConnectorSnapshot } from '../../../shared/contracts/connector-api.cjs';
import type { ProviderLimitsResult, ProviderSummary } from '../../../shared/types/provider.cjs';
import { getConnectorApi } from '../../api/connector-client';
import { monoFont } from '../../theme/gateway-theme';

interface ProvidersViewProps {
  snapshot: ConnectorSnapshot;
  onSnapshot: (next: ConnectorSnapshot) => void;
  onNotify: (message: string) => void;
}

export function ProvidersView({ snapshot, onSnapshot, onNotify }: ProvidersViewProps) {
  const api = getConnectorApi();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [presetId, setPresetId] = useState('gemini');
  const [newName, setNewName] = useState('Google Gemini');
  const [newBaseUrl, setNewBaseUrl] = useState('https://generativelanguage.googleapis.com/v1beta/openai');

  const [keyTarget, setKeyTarget] = useState<ProviderSummary | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');

  const [editTarget, setEditTarget] = useState<ProviderSummary | null>(null);
  const [editName, setEditName] = useState('');
  const [editBaseUrl, setEditBaseUrl] = useState('');

  const [limitsResult, setLimitsResult] = useState<ProviderLimitsResult | null>(null);

  const handlePresetChange = (id: string) => {
    setPresetId(id);
    const preset = snapshot.providerPresets.find((p) => p.id === id);
    if (preset) {
      setNewName(preset.name);
      setNewBaseUrl(preset.baseUrl);
    } else {
      setNewName('');
      setNewBaseUrl('');
    }
  };

  const handleAddProvider = async () => {
    setBusyId('add');
    try {
      const res = await api.addProvider({
        presetId: presetId === 'custom' ? undefined : presetId,
        name: newName,
        baseUrl: newBaseUrl,
      });
      if (!res.ok) {
        onNotify(res.error ?? 'Could not add provider.');
        return;
      }
      if (res.snapshot) onSnapshot(res.snapshot);
      setAddOpen(false);
      onNotify(`Provider "${res.provider?.name ?? newName}" added.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveKey = async () => {
    if (!keyTarget) return;
    setBusyId(keyTarget.id);
    try {
      const res = await api.setProviderKey(keyTarget.id, apiKeyInput);
      if (!res.ok) {
        onNotify(res.error ?? 'Could not save API key.');
        return;
      }
      if (res.snapshot) onSnapshot(res.snapshot);
      setApiKeyInput('');
      setKeyTarget(null);
      onNotify(`API key saved in Windows DPAPI for ${keyTarget.name}.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveKey = async (provider: ProviderSummary) => {
    setBusyId(provider.id);
    try {
      const res = await api.removeProviderKey(provider.id);
      if (res.snapshot) onSnapshot(res.snapshot);
      onNotify(res.ok ? `API key removed for ${provider.name}.` : (res.error ?? 'Failed to remove key.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleTest = async (provider: ProviderSummary) => {
    setBusyId(provider.id);
    try {
      const res = await api.testProvider(provider.id);
      if (res.snapshot) onSnapshot(res.snapshot);
      onNotify(
        res.ok
          ? `${provider.name}: loaded ${res.status?.total ?? 0} models (${res.status?.freeCount ?? 0} free).`
          : (res.error ?? `Connection failed for ${provider.name}.`),
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleCheckLimits = async (provider: ProviderSummary) => {
    setBusyId(provider.id);
    try {
      const res = await api.checkProviderLimits(provider.id);
      setLimitsResult(res);
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleEnabled = async (provider: ProviderSummary, enabled: boolean) => {
    const res = await api.updateProvider({ id: provider.id, enabled });
    if (res.snapshot) onSnapshot(res.snapshot);
  };

  const handleSaveEdit = async () => {
    if (!editTarget) return;
    setBusyId(editTarget.id);
    try {
      const res = await api.updateProvider({
        id: editTarget.id,
        name: editName,
        baseUrl: editBaseUrl,
      });
      if (!res.ok) {
        onNotify(res.error ?? 'Could not update provider.');
        return;
      }
      if (res.snapshot) onSnapshot(res.snapshot);
      setEditTarget(null);
      onNotify(`Provider "${editName}" updated.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveProvider = async (provider: ProviderSummary) => {
    setBusyId(provider.id);
    try {
      const res = await api.removeProvider(provider.id);
      if (res.snapshot) onSnapshot(res.snapshot);
      onNotify(res.ok ? `Removed provider "${provider.name}".` : (res.error ?? 'Could not remove provider.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Stack spacing={2.5}>
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Box>
          <Typography variant="h5">Providers</Typography>
          <Typography variant="body2" color="text.secondary">
            Configure cloud LLM providers once; keys are encrypted locally via Windows DPAPI.
          </Typography>
        </Box>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setAddOpen(true)}>
          Add Provider
        </Button>
      </Stack>

      {limitsResult && (
        <Alert
          severity={limitsResult.ok ? 'info' : 'warning'}
          onClose={() => setLimitsResult(null)}
        >
          <Typography variant="subtitle2">{limitsResult.providerName} — Limits</Typography>
          <Typography variant="body2">{limitsResult.summary ?? limitsResult.error}</Typography>
          {limitsResult.details && limitsResult.details.length > 0 && (
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 1 }}>
              {limitsResult.details.map((d) => (
                <Chip key={d.label} size="small" label={`${d.label}: ${d.value}`} variant="outlined" />
              ))}
            </Stack>
          )}
        </Alert>
      )}

      <Grid container spacing={2}>
        {snapshot.providers.map((provider) => {
          const keyStatus = snapshot.providerKeys[provider.id];
          const health = snapshot.providerHealth[provider.id];
          const conn = snapshot.providerConnections[provider.id];
          const isBusy = busyId === provider.id;

          return (
            <Grid key={provider.id} size={{ xs: 12, lg: 6 }}>
              <Paper sx={{ p: 2, opacity: provider.enabled ? 1 : 0.65 }}>
                <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1}>
                  <Box sx={{ minWidth: 0 }}>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Typography variant="subtitle1" sx={{ fontWeight: 700 }} noWrap>
                        {provider.name}
                      </Typography>
                      {provider.builtin && <Chip size="small" label="Built-in" sx={{ height: 20, fontSize: 10.5 }} />}
                      <Chip
                        size="small"
                        label={keyStatus?.saved ? 'Key saved' : 'No key'}
                        color={keyStatus?.saved ? 'success' : 'default'}
                        variant={keyStatus?.saved ? 'filled' : 'outlined'}
                        sx={{ height: 20, fontSize: 10.5 }}
                      />
                    </Stack>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ display: 'block', fontFamily: monoFont, mt: 0.4 }}
                      noWrap
                    >
                      {provider.baseUrl}
                    </Typography>
                  </Box>
                  <Switch
                    size="small"
                    checked={provider.enabled}
                    onChange={(_e, checked) => handleToggleEnabled(provider, checked)}
                  />
                </Stack>

                <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 1.25 }}>
                  <Chip
                    size="small"
                    variant="outlined"
                    label={conn ? `${conn.total} models · ${conn.freeCount} free · ${conn.toolCount} tools` : 'Catalog not synced'}
                    sx={{ fontSize: 11 }}
                  />
                  {health?.status === 'error' && (
                    <Chip size="small" color="error" label="Error" sx={{ height: 21, fontSize: 11 }} />
                  )}
                </Stack>
                {health?.error && (
                  <Typography variant="caption" color="error.main" sx={{ display: 'block', mt: 0.5 }}>
                    {health.error}
                  </Typography>
                )}

                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 1.75 }}>
                  <Button
                    variant="contained"
                    size="small"
                    startIcon={<KeyOutlinedIcon fontSize="small" />}
                    onClick={() => { setKeyTarget(provider); setApiKeyInput(''); }}
                    disabled={isBusy}
                  >
                    {keyStatus?.saved ? 'Replace Key' : 'Set API Key'}
                  </Button>
                  <Button
                    variant="outlined"
                    size="small"
                    startIcon={<RefreshIcon fontSize="small" />}
                    onClick={() => handleTest(provider)}
                    disabled={isBusy || (!keyStatus?.saved && !provider.apiKeyOptional)}
                  >
                    {isBusy ? 'Testing...' : 'Test & Sync'}
                  </Button>
                  <Button
                    variant="outlined"
                    size="small"
                    color="inherit"
                    startIcon={<SpeedOutlinedIcon fontSize="small" />}
                    onClick={() => handleCheckLimits(provider)}
                    disabled={isBusy}
                  >
                    Limits
                  </Button>
                  {keyStatus?.saved && (
                    <Button
                      variant="text"
                      size="small"
                      color="warning"
                      onClick={() => handleRemoveKey(provider)}
                      disabled={isBusy}
                    >
                      Clear Key
                    </Button>
                  )}
                  {!provider.builtin && (
                    <>
                      <Button
                        variant="text"
                        size="small"
                        startIcon={<EditOutlinedIcon fontSize="small" />}
                        onClick={() => {
                          setEditTarget(provider);
                          setEditName(provider.name);
                          setEditBaseUrl(provider.baseUrl);
                        }}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="text"
                        size="small"
                        color="error"
                        startIcon={<DeleteOutlineIcon fontSize="small" />}
                        onClick={() => handleRemoveProvider(provider)}
                        disabled={isBusy}
                      >
                        Remove
                      </Button>
                    </>
                  )}
                </Stack>
              </Paper>
            </Grid>
          );
        })}
      </Grid>

      {/* Add Provider Dialog */}
      <Dialog open={addOpen} onClose={() => setAddOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Add Cloud Provider</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField
              select
              label="Preset"
              size="small"
              value={presetId}
              onChange={(e) => handlePresetChange(e.target.value)}
            >
              {snapshot.providerPresets.map((p) => (
                <MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>
              ))}
              <MenuItem value="custom">Custom HTTPS OpenAI-Compatible Endpoint</MenuItem>
            </TextField>
            <TextField
              label="Display Name"
              size="small"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. DeepSeek Main"
            />
            <TextField
              label="Base URL (HTTPS)"
              size="small"
              value={newBaseUrl}
              onChange={(e) => setNewBaseUrl(e.target.value)}
              placeholder="https://api.example.com/v1"
              slotProps={{ htmlInput: { style: { fontFamily: monoFont } } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAddOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={handleAddProvider} disabled={busyId === 'add'}>
            Add Provider
          </Button>
        </DialogActions>
      </Dialog>

      {/* Set API Key Dialog */}
      <Dialog open={Boolean(keyTarget)} onClose={() => setKeyTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Set API Key — {keyTarget?.name}</DialogTitle>
        <DialogContent>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
            Stored encrypted on this Windows user profile via DPAPI. Never written to logs or exported configs.
          </Typography>
          <TextField
            autoFocus
            fullWidth
            size="small"
            type="password"
            label="API Key"
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            slotProps={{ htmlInput: { style: { fontFamily: monoFont } } }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setKeyTarget(null)}>Cancel</Button>
          <Button variant="contained" onClick={handleSaveKey} disabled={!apiKeyInput.trim()}>
            Save Encrypted Key
          </Button>
        </DialogActions>
      </Dialog>

      {/* Edit Provider Dialog */}
      <Dialog open={Boolean(editTarget)} onClose={() => setEditTarget(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Edit Provider — {editTarget?.name}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField
              label="Display Name"
              size="small"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
            />
            <TextField
              label="Base URL (HTTPS)"
              size="small"
              value={editBaseUrl}
              onChange={(e) => setEditBaseUrl(e.target.value)}
              slotProps={{ htmlInput: { style: { fontFamily: monoFont } } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditTarget(null)}>Cancel</Button>
          <Button variant="contained" onClick={handleSaveEdit}>Save Changes</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
