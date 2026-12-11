import { useMemo, useState } from 'react';
import {
  Box,
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  IconButton,
  MenuItem,
  Paper,
  Stack,
  Switch,
  Tab,
  Tabs,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import BoltIcon from '@mui/icons-material/Bolt';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import AddIcon from '@mui/icons-material/Add';
import type { ConnectorSnapshot } from '../../../shared/contracts/connector-api.cjs';
import type { ModelExposureMode } from '../../../shared/types/connector.cjs';
import { formatMs, getConnectorApi } from '../../api/connector-client';
import { monoFont } from '../../theme/gateway-theme';

interface ModelsViewProps {
  snapshot: ConnectorSnapshot;
  onSnapshot: (next: ConnectorSnapshot) => void;
  onNotify: (message: string) => void;
}

export function ModelsView({ snapshot, onSnapshot, onNotify }: ModelsViewProps) {
  const api = getConnectorApi();
  const [tab, setTab] = useState(0);
  const [search, setSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState('all');
  const [freeOnlyFilter, setFreeOnlyFilter] = useState(false);
  const [toolsOnlyFilter, setToolsOnlyFilter] = useState(false);
  const [probingId, setProbingId] = useState<string | null>(null);

  const [aliasName, setAliasName] = useState('bava/coder');
  const [aliasTarget, setAliasTarget] = useState(snapshot.models[0]?.id ?? '');
  const [aliasDesc, setAliasDesc] = useState('');

  const { curation } = snapshot.settings;
  const selectedSet = useMemo(() => new Set(curation.exposedModels), [curation.exposedModels]);
  const exposedSet = useMemo(() => new Set(snapshot.exposedModelIds), [snapshot.exposedModelIds]);
  const providerNameById = useMemo(
    () => new Map(snapshot.providers.map((p) => [p.id, p.name])),
    [snapshot.providers],
  );

  const filteredModels = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.models.filter((m) => {
      if (providerFilter !== 'all' && m.provider !== providerFilter) return false;
      if (freeOnlyFilter && !m.free) return false;
      if (toolsOnlyFilter && !m.tools) return false;
      if (q && !m.id.toLowerCase().includes(q) && !m.label.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [snapshot.models, search, providerFilter, freeOnlyFilter, toolsOnlyFilter]);

  const handleExposureMode = async (mode: ModelExposureMode) => {
    onSnapshot(await api.updateCuration({ exposureMode: mode }));
  };

  const handleToggleExposed = async (modelId: string) => {
    const next = new Set(curation.exposedModels);
    if (next.has(modelId)) next.delete(modelId);
    else next.add(modelId);
    onSnapshot(await api.updateCuration({ exposureMode: 'selected', exposedModels: [...next] }));
  };

  const handleProbe = async (modelId: string) => {
    setProbingId(modelId);
    try {
      const res = await api.probeModel(modelId);
      if (res.snapshot) onSnapshot(res.snapshot);
      onNotify(
        res.ok
          ? `Probe OK (${modelId}): TTFT ${formatMs(res.result.ttftMs)}, ${res.result.tokensPerSec ?? '—'} tok/s.`
          : `Probe failed (${modelId}): ${res.result.error ?? 'Unknown error'}`,
      );
    } finally {
      setProbingId(null);
    }
  };

  const handleUpsertAlias = async () => {
    try {
      const next = await api.upsertAlias(aliasName, aliasTarget, aliasDesc);
      onSnapshot(next);
      setAliasDesc('');
      onNotify(`Alias "${aliasName}" saved.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Could not save alias.');
    }
  };

  const handleRemoveAlias = async (alias: string) => {
    onSnapshot(await api.removeAlias(alias));
    onNotify(`Alias "${alias}" removed.`);
  };

  return (
    <Stack spacing={2}>
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Box>
          <Typography variant="h5">Models &amp; Aliases</Typography>
          <Typography variant="body2" color="text.secondary">
            Curate which models are exposed on /v1/models, enforce Paid Lock, run 1-click Probes, and map bava/* aliases.
          </Typography>
        </Box>
      </Stack>

      <Tabs value={tab} onChange={(_e, v) => setTab(v)}>
        <Tab label={`Catalog & Curation (${snapshot.models.length})`} />
        <Tab label={`Model Aliases (${snapshot.aliases.length})`} />
      </Tabs>

      {tab === 0 && (
        <Stack spacing={2}>
          <Paper sx={{ p: 1.75 }}>
            <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap alignItems="center">
              <TextField
                size="small"
                placeholder="Search models..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                sx={{ minWidth: 220 }}
              />
              <TextField
                select
                size="small"
                label="Provider"
                value={providerFilter}
                onChange={(e) => setProviderFilter(e.target.value)}
                sx={{ minWidth: 150 }}
              >
                <MenuItem value="all">All providers</MenuItem>
                {snapshot.providers.map((p) => (
                  <MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>
                ))}
              </TextField>
              <TextField
                select
                size="small"
                label="API Exposure"
                value={curation.exposureMode}
                onChange={(e) => handleExposureMode(e.target.value as ModelExposureMode)}
                sx={{ minWidth: 165 }}
              >
                <MenuItem value="all">All enabled models</MenuItem>
                <MenuItem value="free-only">Free models only</MenuItem>
                <MenuItem value="selected">Selected only ({curation.exposedModels.length})</MenuItem>
              </TextField>
              <FormControlLabel
                control={<Checkbox size="small" checked={freeOnlyFilter} onChange={(_e, v) => setFreeOnlyFilter(v)} />}
                label={<Typography variant="body2">Free</Typography>}
              />
              <FormControlLabel
                control={<Checkbox size="small" checked={toolsOnlyFilter} onChange={(_e, v) => setToolsOnlyFilter(v)} />}
                label={<Typography variant="body2">Tools</Typography>}
              />
              <FormControlLabel
                control={
                  <Switch
                    size="small"
                    color="warning"
                    checked={curation.paidLock}
                    onChange={async (_e, v) => onSnapshot(await api.updateCuration({ paidLock: v }))}
                  />
                }
                label={<Typography variant="body2" sx={{ fontWeight: 600 }}>Paid Lock</Typography>}
              />
            </Stack>
          </Paper>

          <Paper sx={{ overflow: 'hidden' }}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell width={44}>API</TableCell>
                  <TableCell>Model ID</TableCell>
                  <TableCell>Capabilities</TableCell>
                  <TableCell>Probe Status</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredModels.slice(0, 150).map((m) => {
                  const isExposed = exposedSet.has(m.id);
                  const isProbing = probingId === m.id;
                  return (
                    <TableRow key={m.id} hover>
                      <TableCell>
                        <Tooltip title={curation.exposureMode === 'selected' ? 'Toggle visibility on /v1/models' : `Currently ${isExposed ? 'exposed' : 'hidden'} by ${curation.exposureMode} mode`}>
                          <Checkbox
                            size="small"
                            checked={curation.exposureMode === 'selected' ? selectedSet.has(m.id) : isExposed}
                            onChange={() => handleToggleExposed(m.id)}
                          />
                        </Tooltip>
                      </TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
                          <Chip
                            size="small"
                            color="primary"
                            variant="outlined"
                            label={providerNameById.get(m.provider) ?? m.provider}
                            sx={{ height: 20, fontSize: 10.5 }}
                          />
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>{m.label}</Typography>
                        </Stack>
                        <Typography variant="caption" color="text.secondary" sx={{ fontFamily: monoFont }}>
                          {m.id.startsWith(`${m.provider}:`) ? m.id : `${m.provider}:${m.id}`}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                          {m.free ? (
                            <Chip size="small" label="FREE" color="success" sx={{ height: 20, fontSize: 10.5 }} />
                          ) : (
                            <Chip size="small" label="PAID" color="warning" variant="outlined" sx={{ height: 20, fontSize: 10.5 }} />
                          )}
                          {m.tools && <Chip size="small" label="Tools" variant="outlined" sx={{ height: 20, fontSize: 10.5 }} />}
                          {m.vision && <Chip size="small" label="Vision" variant="outlined" sx={{ height: 20, fontSize: 10.5 }} />}
                        </Stack>
                      </TableCell>
                      <TableCell>
                        {m.probe ? (
                          m.probe.ok ? (
                            <Typography variant="caption" color="success.main" sx={{ fontFamily: monoFont }}>
                              OK · {formatMs(m.probe.ttftMs)} · {m.probe.tokensPerSec ?? '—'} t/s
                              {m.probe.toolsVerified !== undefined ? ` · tools:${m.probe.toolsVerified ? 'yes' : 'no'}` : ''}
                            </Typography>
                          ) : (
                            <Typography variant="caption" color="error.main" noWrap title={m.probe.error}>
                              Fail: {m.probe.error?.slice(0, 40)}
                            </Typography>
                          )
                        ) : (
                          <Typography variant="caption" color="text.secondary">Not probed</Typography>
                        )}
                      </TableCell>
                      <TableCell align="right">
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={<BoltIcon fontSize="small" />}
                          disabled={isProbing}
                          onClick={() => handleProbe(m.id)}
                        >
                          {isProbing ? 'Probing...' : 'Probe'}
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            {filteredModels.length > 150 && (
              <Box sx={{ p: 1.25, textAlign: 'center', borderTop: 1, borderColor: 'divider' }}>
                <Typography variant="caption" color="text.secondary">
                  Showing first 150 of {filteredModels.length} matching models. Narrow your search to view more.
                </Typography>
              </Box>
            )}
          </Paper>
        </Stack>
      )}

      {tab === 1 && (
        <Stack spacing={2}>
          <Paper sx={{ p: 2 }}>
            <Typography variant="subtitle2" sx={{ mb: 1.25 }}>Create or Update Alias</Typography>
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} alignItems="center">
              <TextField
                size="small"
                label="Alias (bava/*)"
                value={aliasName}
                onChange={(e) => setAliasName(e.target.value)}
                placeholder="bava/coder"
                sx={{ minWidth: 180 }}
                slotProps={{ htmlInput: { style: { fontFamily: monoFont } } }}
              />
              <TextField
                select
                size="small"
                label="Target Model"
                value={aliasTarget}
                onChange={(e) => setAliasTarget(e.target.value)}
                sx={{ flex: 1, minWidth: 260 }}
              >
                {snapshot.models.map((m) => (
                  <MenuItem key={m.id} value={m.id}>{m.id}</MenuItem>
                ))}
              </TextField>
              <TextField
                size="small"
                label="Note (optional)"
                value={aliasDesc}
                onChange={(e) => setAliasDesc(e.target.value)}
                sx={{ minWidth: 180 }}
              />
              <Button variant="contained" startIcon={<AddIcon />} onClick={handleUpsertAlias} disabled={!aliasName.trim() || !aliasTarget}>
                Save Alias
              </Button>
            </Stack>
          </Paper>

          <Paper sx={{ overflow: 'hidden' }}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Alias</TableCell>
                  <TableCell>Target Model</TableCell>
                  <TableCell>Description</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {snapshot.aliases.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} sx={{ py: 3, textAlign: 'center', color: 'text.secondary' }}>
                      No aliases configured yet. Create e.g. bava/coder so all connected agents switch models in 1 click.
                    </TableCell>
                  </TableRow>
                ) : (
                  snapshot.aliases.map((item) => (
                    <TableRow key={item.alias} hover>
                      <TableCell sx={{ fontFamily: monoFont, fontWeight: 700, color: 'primary.main' }}>{item.alias}</TableCell>
                      <TableCell sx={{ fontFamily: monoFont, fontSize: 12 }}>{item.targetModelId}</TableCell>
                      <TableCell sx={{ fontSize: 12.5, color: 'text.secondary' }}>{item.description ?? '—'}</TableCell>
                      <TableCell align="right">
                        <IconButton size="small" color="error" onClick={() => handleRemoveAlias(item.alias)}>
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Paper>
        </Stack>
      )}
    </Stack>
  );
}
