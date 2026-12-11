import { useState } from 'react';
import {
  Box,
  Button,
  Chip,
  IconButton,
  Paper,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import AutorenewIcon from '@mui/icons-material/Autorenew';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import type { ConnectorSnapshot } from '../../../shared/contracts/connector-api.cjs';
import { copyToClipboard, formatTime, getConnectorApi } from '../../api/connector-client';
import { monoFont } from '../../theme/gateway-theme';

interface ClientsViewProps {
  snapshot: ConnectorSnapshot;
  onSnapshot: (next: ConnectorSnapshot) => void;
  onNotify: (message: string) => void;
}

export function ClientsView({ snapshot, onSnapshot, onNotify }: ClientsViewProps) {
  const api = getConnectorApi();
  const [name, setName] = useState('');
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());

  const handleCreate = async () => {
    try {
      const next = await api.createClientProfile(name);
      onSnapshot(next);
      setName('');
      onNotify(`Client profile "${name}" created.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Could not create client profile.');
    }
  };

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <Stack spacing={2.5}>
      <Box>
        <Typography variant="h5">Client Apps</Typography>
        <Typography variant="body2" color="text.secondary">
          Issue named Bearer tokens for AI Bava Coder, scripts, and external tools so each app is clearly identified in Live Connections and Resource Usage.
        </Typography>
      </Box>

      <Paper sx={{ p: 2 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems="center">
          <TextField
            size="small"
            label="New Client Name"
            placeholder="e.g. Python Research Script"
            value={name}
            onChange={(e) => setName(e.target.value)}
            sx={{ flex: 1 }}
          />
          <Button variant="contained" startIcon={<AddIcon />} onClick={handleCreate} disabled={name.trim().length < 2}>
            Create Profile
          </Button>
          <Chip
            size="small"
            color={snapshot.settings.api.requireAuth ? 'success' : 'default'}
            variant="outlined"
            label={snapshot.settings.api.requireAuth ? 'Auth Required' : 'Auth Optional (Identifies Known Tokens)'}
          />
        </Stack>
      </Paper>

      <Paper sx={{ overflow: 'hidden' }}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Enabled</TableCell>
              <TableCell>Client Name</TableCell>
              <TableCell>Bearer Token</TableCell>
              <TableCell>Last Seen</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {snapshot.clients.map((client) => {
              const revealed = revealedIds.has(client.id);
              return (
                <TableRow key={client.id} hover>
                  <TableCell width={70}>
                    <Switch
                      size="small"
                      checked={client.enabled}
                      onChange={async (_e, checked) => onSnapshot(await api.toggleClientProfile(client.id, checked))}
                    />
                  </TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>{client.name}</TableCell>
                  <TableCell>
                    <Stack direction="row" spacing={0.5} alignItems="center">
                      <Typography variant="caption" sx={{ fontFamily: monoFont }}>
                        {revealed ? client.token : `${client.token.slice(0, 10)}••••••••••••`}
                      </Typography>
                      <Tooltip title={revealed ? 'Hide token' : 'Reveal token'}>
                        <IconButton size="small" onClick={() => toggleReveal(client.id)}>
                          {revealed ? <VisibilityOffOutlinedIcon sx={{ fontSize: 15 }} /> : <VisibilityOutlinedIcon sx={{ fontSize: 15 }} />}
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Copy Bearer token">
                        <IconButton
                          size="small"
                          onClick={async () => {
                            if (await copyToClipboard(client.token)) onNotify(`Token for "${client.name}" copied.`);
                          }}
                        >
                          <ContentCopyIcon sx={{ fontSize: 15 }} />
                        </IconButton>
                      </Tooltip>
                    </Stack>
                  </TableCell>
                  <TableCell sx={{ fontFamily: monoFont, fontSize: 12, color: 'text.secondary' }}>
                    {formatTime(client.lastUsedAt)}
                  </TableCell>
                  <TableCell align="right">
                    <Tooltip title="Rotate token">
                      <IconButton
                        size="small"
                        onClick={async () => {
                          onSnapshot(await api.rotateClientToken(client.id));
                          onNotify(`Token rotated for "${client.name}".`);
                        }}
                      >
                        <AutorenewIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Remove profile">
                      <IconButton
                        size="small"
                        color="error"
                        onClick={async () => {
                          onSnapshot(await api.removeClientProfile(client.id));
                          onNotify(`Removed client "${client.name}".`);
                        }}
                      >
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Paper>
    </Stack>
  );
}
