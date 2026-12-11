import { useEffect, useMemo, useState } from 'react';
import {
  Box,
  Button,
  Chip,
  Divider,
  IconButton,
  Paper,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import StopCircleOutlinedIcon from '@mui/icons-material/StopCircleOutlined';
import DeleteSweepOutlinedIcon from '@mui/icons-material/DeleteSweepOutlined';
import WifiTetheringIcon from '@mui/icons-material/WifiTethering';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import type { LiveConnectionRecord, ResourceUsageSnapshot } from '../../../shared/types/connector.cjs';
import { formatMs, formatTime, formatTokens } from '../../api/connector-client';
import { monoFont } from '../../theme/gateway-theme';

interface LiveConnectionsPanelProps {
  active: LiveConnectionRecord[];
  recent: LiveConnectionRecord[];
  usage: ResourceUsageSnapshot;
  onAbort: (connectionId: string) => void;
  onClearRecent: () => void;
}

type FilterMode = 'all' | 'active' | 'errors';

function phaseChipColor(phase: LiveConnectionRecord['phase']): 'success' | 'info' | 'warning' | 'error' | 'default' {
  switch (phase) {
    case 'streaming': return 'info';
    case 'connecting': return 'info';
    case 'retrying': return 'warning';
    case 'completed': return 'success';
    case 'error': return 'error';
    case 'aborted': return 'default';
  }
}

export function LiveConnectionsPanel({
  active,
  recent,
  usage,
  onAbort,
  onClearRecent,
}: LiveConnectionsPanelProps) {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (active.length === 0) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [active.length]);

  const filteredRecent = useMemo(() => {
    if (filter === 'active') return [];
    if (filter === 'errors') return recent.filter((c) => c.phase === 'error' || c.phase === 'aborted');
    return recent;
  }, [recent, filter]);

  return (
    <Box
      sx={{
        width: 340,
        minWidth: 300,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        borderLeft: 1,
        borderColor: 'divider',
        bgcolor: 'background.paper',
      }}
    >
      <Box sx={{ px: 1.75, py: 1.25, display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: 1, borderColor: 'divider' }}>
        <Stack direction="row" spacing={1} alignItems="center">
          <WifiTetheringIcon fontSize="small" color={active.length > 0 ? 'primary' : 'disabled'} />
          <Typography variant="subtitle2">Live Connections</Typography>
          <Chip
            size="small"
            label={`${active.length} live`}
            color={active.length > 0 ? 'primary' : 'default'}
            variant={active.length > 0 ? 'filled' : 'outlined'}
            sx={{ height: 20, fontSize: 11 }}
          />
        </Stack>
        <Tooltip title="Clear recent connection log">
          <span>
            <IconButton size="small" onClick={onClearRecent} disabled={recent.length === 0}>
              <DeleteSweepOutlinedIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
      </Box>

      <Box sx={{ px: 1.5, py: 1, borderBottom: 1, borderColor: 'divider', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={filter}
          onChange={(_e, val) => { if (val) setFilter(val as FilterMode); }}
          sx={{ '& .MuiToggleButton-root': { py: 0.25, px: 1.1, fontSize: 11 } }}
        >
          <ToggleButton value="all">All</ToggleButton>
          <ToggleButton value="active">Active ({active.length})</ToggleButton>
          <ToggleButton value="errors">Errors</ToggleButton>
        </ToggleButtonGroup>
        <Typography variant="caption" color="text.secondary" sx={{ fontSize: 10.5 }}>
          Metadata only
        </Typography>
      </Box>

      <Box sx={{ flex: 1, overflowY: 'auto', p: 1.25, display: 'flex', flexDirection: 'column', gap: 1 }}>
        {active.length > 0 && (
          <Stack spacing={1}>
            <Typography variant="caption" color="primary" sx={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Active Streams
            </Typography>
            {active.map((conn) => {
              const elapsed = Math.max(1, now - conn.startedAt);
              return (
                <Paper
                  key={conn.id}
                  sx={{
                    p: 1.25,
                    borderColor: 'primary.main',
                    bgcolor: (theme) => theme.palette.mode === 'dark' ? 'rgba(45, 212, 191, 0.06)' : 'rgba(15, 118, 110, 0.05)',
                  }}
                >
                  <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
                    <Typography variant="caption" sx={{ fontWeight: 700 }} noWrap>
                      {conn.clientName}
                    </Typography>
                    <Chip size="small" label={conn.phase} color={phaseChipColor(conn.phase)} sx={{ height: 19, fontSize: 10.5 }} />
                  </Stack>
                  <Typography
                    variant="caption"
                    sx={{ display: 'block', fontFamily: monoFont, color: 'text.primary', mt: 0.5, wordBreak: 'break-all', fontSize: 11 }}
                  >
                    {conn.requestedModel}
                  </Typography>
                  <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 0.75 }}>
                    <Typography variant="caption" color="text.secondary" sx={{ fontFamily: monoFont, fontSize: 11 }}>
                      {conn.providerName} · {formatMs(elapsed)}
                      {conn.ttftMs ? ` · TTFT ${formatMs(conn.ttftMs)}` : ''}
                      {conn.retries > 0 ? ` · retry ${conn.retries}` : ''}
                    </Typography>
                    <Button
                      size="small"
                      color="error"
                      variant="outlined"
                      startIcon={<StopCircleOutlinedIcon sx={{ fontSize: 14 }} />}
                      onClick={() => onAbort(conn.id)}
                      sx={{ py: 0.1, px: 0.85, fontSize: 11, minHeight: 24 }}
                    >
                      Abort
                    </Button>
                  </Stack>
                </Paper>
              );
            })}
            <Divider sx={{ my: 0.5 }} />
          </Stack>
        )}

        {filter !== 'active' && (
          <Stack spacing={0.75}>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Recent Traffic ({filteredRecent.length})
            </Typography>
            {filteredRecent.length === 0 ? (
              <Box sx={{ py: 4, textAlign: 'center', color: 'text.secondary' }}>
                <Typography variant="body2">No connections recorded yet.</Typography>
                <Typography variant="caption">
                  Requests from AI Bava Coder, external apps, Test Chat, and Probe appear here in real time.
                </Typography>
              </Box>
            ) : (
              filteredRecent.map((conn) => (
                <Paper key={conn.id} sx={{ p: 1, bgcolor: 'background.default' }}>
                  <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={0.5}>
                    <Stack direction="row" spacing={0.6} alignItems="center" sx={{ minWidth: 0 }}>
                      {conn.phase === 'completed' ? (
                        <CheckCircleOutlineIcon sx={{ fontSize: 14, color: 'success.main', flexShrink: 0 }} />
                      ) : conn.phase === 'aborted' ? (
                        <BlockOutlinedIcon sx={{ fontSize: 14, color: 'text.secondary', flexShrink: 0 }} />
                      ) : (
                        <ErrorOutlineIcon sx={{ fontSize: 14, color: 'error.main', flexShrink: 0 }} />
                      )}
                      <Typography variant="caption" sx={{ fontWeight: 600 }} noWrap>
                        {conn.clientName}
                      </Typography>
                    </Stack>
                    <Typography variant="caption" color="text.secondary" sx={{ fontFamily: monoFont, fontSize: 10.5, flexShrink: 0 }}>
                      {formatTime(conn.startedAt)}
                    </Typography>
                  </Stack>
                  <Typography
                    variant="caption"
                    sx={{ display: 'block', fontFamily: monoFont, fontSize: 11, color: 'text.primary', mt: 0.25 }}
                    noWrap
                    title={`${conn.endpoint} -> ${conn.resolvedModel}`}
                  >
                    {conn.requestedModel}
                  </Typography>
                  <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 0.4 }}>
                    <Typography variant="caption" color="text.secondary" sx={{ fontFamily: monoFont, fontSize: 10.5 }}>
                      {conn.statusCode ?? '—'} · {formatMs(conn.durationMs)}
                      {conn.ttftMs ? ` · TTFT ${formatMs(conn.ttftMs)}` : ''}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ fontFamily: monoFont, fontSize: 10.5 }}>
                      {conn.usage?.totalTokens !== undefined
                        ? `${formatTokens(conn.usage.inputTokens)}/${formatTokens(conn.usage.outputTokens)} tok`
                        : conn.providerName}
                    </Typography>
                  </Stack>
                  {conn.error && (
                    <Typography variant="caption" color="error.main" sx={{ display: 'block', mt: 0.3, fontSize: 10.5 }} noWrap title={conn.error}>
                      {conn.error}
                    </Typography>
                  )}
                </Paper>
              ))
            )}
          </Stack>
        )}
      </Box>

      <Box sx={{ px: 1.5, py: 1, borderTop: 1, borderColor: 'divider', bgcolor: 'background.default' }}>
        <Stack direction="row" justifyContent="space-between">
          <Typography variant="caption" color="text.secondary">
            Req: <strong style={{ fontFamily: monoFont }}>{usage.total.requests}</strong> · Err:{' '}
            <strong style={{ fontFamily: monoFont }}>{usage.total.errors}</strong>
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Tokens: <strong style={{ fontFamily: monoFont }}>{formatTokens(usage.total.totalTokens)}</strong>
          </Typography>
        </Stack>
      </Box>
    </Box>
  );
}
