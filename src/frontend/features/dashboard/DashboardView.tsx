import { useState } from 'react';
import {
  Box,
  Button,
  Chip,
  Grid,
  IconButton,
  Paper,
  Stack,
  Tab,
  Tabs,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import type { ConnectorSnapshot } from '../../../shared/contracts/connector-api.cjs';
import { copyToClipboard, formatTokens } from '../../api/connector-client';
import { monoFont } from '../../theme/gateway-theme';

interface DashboardViewProps {
  snapshot: ConnectorSnapshot;
  onNotify: (message: string) => void;
  onResetUsage: () => void;
}

export function DashboardView({ snapshot, onNotify, onResetUsage }: DashboardViewProps) {
  const [snippetTab, setSnippetTab] = useState(0);
  const { apiStatus, providers, providerKeys, exposedModelIds, aliases, clients, usage } = snapshot;

  const primaryClient = clients.find((c) => c.enabled) ?? clients[0];
  const sampleToken = primaryClient?.token ?? 'bava_your_client_token';
  const sampleModel = aliases[0]?.alias ?? exposedModelIds[0] ?? 'bava/coder';
  const configuredProviders = providers.filter((p) => p.enabled && (p.apiKeyOptional || providerKeys[p.id]?.saved)).length;

  const snippets = [
    {
      label: 'AI Bava Coder',
      code: [
        `Provider Name: AI Bava Connector`,
        `Base URL:      ${apiStatus.baseUrl}`,
        `API Key:       ${sampleToken}`,
        `Model / Alias: ${sampleModel}`,
      ].join('\n'),
    },
    {
      label: 'PowerShell curl',
      code: [
        `curl.exe "${apiStatus.baseUrl}/chat/completions" \``,
        `  -H "Authorization: Bearer ${sampleToken}" \``,
        `  -H "Content-Type: application/json" \``,
        `  -d "{\\"model\\":\\"${sampleModel}\\",\\"messages\\":[{\\"role\\":\\"user\\",\\"content\\":\\"Hello\\"}]}"`,
      ].join('\n'),
    },
    {
      label: 'OpenAI SDK (JS/Python)',
      code: [
        `// JavaScript / TypeScript`,
        `const client = new OpenAI({`,
        `  baseURL: "${apiStatus.baseUrl}",`,
        `  apiKey: "${sampleToken}",`,
        `});`,
        `// model: "${sampleModel}"`,
      ].join('\n'),
    },
  ];

  const handleCopy = async (text: string, label: string) => {
    if (await copyToClipboard(text)) onNotify(`${label} copied to clipboard.`);
  };

  const clientEntries = Object.entries(usage.byClient);
  const providerEntries = Object.entries(usage.byProvider);

  return (
    <Stack spacing={2.5}>
      <Box>
        <Typography variant="h5">Gateway Dashboard</Typography>
        <Typography variant="body2" color="text.secondary">
          Centralized OpenAI-compatible local gateway for AI BavaAgents and external clients.
        </Typography>
      </Box>

      {/* KPI Row */}
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
          <Paper sx={{ p: 2 }}>
            <Typography variant="caption" color="text.secondary">Local API Server</Typography>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 0.75 }}>
              <Chip
                size="small"
                label={apiStatus.running ? 'ONLINE' : 'STOPPED'}
                color={apiStatus.running ? 'success' : 'default'}
              />
              <Typography variant="subtitle2" sx={{ fontFamily: monoFont }}>
                :{apiStatus.port}
              </Typography>
            </Stack>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75, fontFamily: monoFont }}>
              {apiStatus.host}
            </Typography>
          </Paper>
        </Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
          <Paper sx={{ p: 2 }}>
            <Typography variant="caption" color="text.secondary">Configured Providers</Typography>
            <Typography variant="h5" sx={{ mt: 0.5, fontFamily: monoFont }}>
              {configuredProviders} / {providers.length}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              DPAPI encrypted keys
            </Typography>
          </Paper>
        </Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
          <Paper sx={{ p: 2 }}>
            <Typography variant="caption" color="text.secondary">Exposed Models &amp; Aliases</Typography>
            <Typography variant="h5" sx={{ mt: 0.5, fontFamily: monoFont }}>
              {exposedModelIds.length}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {aliases.length} aliases · {snapshot.settings.curation.exposureMode}
            </Typography>
          </Paper>
        </Grid>
        <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
          <Paper sx={{ p: 2 }}>
            <Typography variant="caption" color="text.secondary">Total Traffic</Typography>
            <Typography variant="h5" sx={{ mt: 0.5, fontFamily: monoFont }}>
              {usage.total.requests} req
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ fontFamily: monoFont }}>
              {formatTokens(usage.total.totalTokens)} tokens
              {usage.total.costUsd > 0 ? ` · $${usage.total.costUsd.toFixed(4)}` : ''}
            </Typography>
          </Paper>
        </Grid>
      </Grid>

      {/* Quick Connect Card */}
      <Paper sx={{ p: 2 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
          <Box>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Quick Connect</Typography>
            <Typography variant="caption" color="text.secondary">
              Point AI Bava Coder or any OpenAI-compatible client to your local gateway.
            </Typography>
          </Box>
          <Stack direction="row" spacing={1}>
            <Button
              variant="outlined"
              startIcon={<ContentCopyIcon fontSize="small" />}
              onClick={() => handleCopy(apiStatus.baseUrl, 'Base URL')}
            >
              Copy Base URL
            </Button>
            {primaryClient && (
              <Button
                variant="outlined"
                startIcon={<ContentCopyIcon fontSize="small" />}
                onClick={() => handleCopy(primaryClient.token, `${primaryClient.name} token`)}
              >
                Copy Token
              </Button>
            )}
          </Stack>
        </Stack>

        <Tabs value={snippetTab} onChange={(_e, v) => setSnippetTab(v)} sx={{ minHeight: 34, mb: 1 }}>
          {snippets.map((s) => (
            <Tab key={s.label} label={s.label} sx={{ minHeight: 34, py: 0.5, fontSize: 12.5 }} />
          ))}
        </Tabs>

        <Box sx={{ position: 'relative' }}>
          <Box
            component="pre"
            sx={{
              m: 0,
              p: 1.5,
              borderRadius: 1.5,
              bgcolor: 'background.default',
              border: 1,
              borderColor: 'divider',
              fontFamily: monoFont,
              fontSize: 12,
              overflowX: 'auto',
              userSelect: 'text',
            }}
          >
            {snippets[snippetTab]!.code}
          </Box>
          <Tooltip title="Copy snippet">
            <IconButton
              size="small"
              onClick={() => handleCopy(snippets[snippetTab]!.code, snippets[snippetTab]!.label)}
              sx={{ position: 'absolute', top: 6, right: 6 }}
            >
              <ContentCopyIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        </Box>
      </Paper>

      {/* Resource Usage Breakdown */}
      <Paper sx={{ p: 2 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
          <Box>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Resource Usage</Typography>
            <Typography variant="caption" color="text.secondary">
              Observational telemetry across providers and client apps (no artificial request limits).
            </Typography>
          </Box>
          <Button
            size="small"
            variant="outlined"
            color="inherit"
            startIcon={<RestartAltIcon fontSize="small" />}
            onClick={onResetUsage}
            disabled={usage.total.requests === 0}
          >
            Reset Stats
          </Button>
        </Stack>

        {providerEntries.length === 0 && clientEntries.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
            No API requests recorded yet. Send a message in Test Chat or connect an external client.
          </Typography>
        ) : (
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, md: 6 }}>
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>BY PROVIDER</Typography>
              <Table size="small" sx={{ mt: 0.5 }}>
                <TableHead>
                  <TableRow>
                    <TableCell>Provider</TableCell>
                    <TableCell align="right">Req</TableCell>
                    <TableCell align="right">Err</TableCell>
                    <TableCell align="right">Tokens</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {providerEntries.map(([id, b]) => (
                    <TableRow key={id}>
                      <TableCell sx={{ fontFamily: monoFont, fontSize: 12 }}>{id}</TableCell>
                      <TableCell align="right" sx={{ fontFamily: monoFont, fontSize: 12 }}>{b.requests}</TableCell>
                      <TableCell align="right" sx={{ fontFamily: monoFont, fontSize: 12 }}>{b.errors}</TableCell>
                      <TableCell align="right" sx={{ fontFamily: monoFont, fontSize: 12 }}>{formatTokens(b.totalTokens)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}>
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>BY CLIENT APP</Typography>
              <Table size="small" sx={{ mt: 0.5 }}>
                <TableHead>
                  <TableRow>
                    <TableCell>Client</TableCell>
                    <TableCell align="right">Req</TableCell>
                    <TableCell align="right">Err</TableCell>
                    <TableCell align="right">Tokens</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {clientEntries.map(([name, b]) => (
                    <TableRow key={name}>
                      <TableCell sx={{ fontSize: 12.5 }}>{name}</TableCell>
                      <TableCell align="right" sx={{ fontFamily: monoFont, fontSize: 12 }}>{b.requests}</TableCell>
                      <TableCell align="right" sx={{ fontFamily: monoFont, fontSize: 12 }}>{b.errors}</TableCell>
                      <TableCell align="right" sx={{ fontFamily: monoFont, fontSize: 12 }}>{formatTokens(b.totalTokens)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Grid>
          </Grid>
        )}
      </Paper>
    </Stack>
  );
}
