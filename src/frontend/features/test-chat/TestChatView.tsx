import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import SendRoundedIcon from '@mui/icons-material/SendRounded';
import StopRoundedIcon from '@mui/icons-material/StopRounded';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import type { ConnectorSnapshot } from '../../../shared/contracts/connector-api.cjs';
import type { ConnectionTokenUsage, TestChatEvent, TestChatMessage } from '../../../shared/types/connector.cjs';
import { formatMs, formatTokens, getConnectorApi } from '../../api/connector-client';
import { monoFont } from '../../theme/gateway-theme';

interface TestChatViewProps {
  snapshot: ConnectorSnapshot;
  onSnapshot: (next: ConnectorSnapshot) => void;
}

interface ChatItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  model?: string;
  ttftMs?: number;
  durationMs?: number;
  usage?: ConnectionTokenUsage;
  error?: string;
  aborted?: boolean;
}

export function TestChatView({ snapshot, onSnapshot }: TestChatViewProps) {
  const api = getConnectorApi();
  const modelOptions = useMemo(() => {
    const aliasOpts = snapshot.aliases.map((a) => ({ id: a.alias, label: `${a.alias} → ${a.targetModelId}` }));
    const modelOpts = snapshot.models.map((m) => ({ id: m.id, label: m.label }));
    return [...aliasOpts, ...modelOpts];
  }, [snapshot.aliases, snapshot.models]);

  const [selectedModel, setSelectedModel] = useState(
    () => snapshot.settings.defaultTestModel || modelOptions[0]?.id || '',
  );
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!selectedModel && modelOptions[0]) setSelectedModel(modelOptions[0].id);
  }, [modelOptions, selectedModel]);

  useEffect(() => {
    return api.onTestChatEvent((ev: TestChatEvent) => {
      if (ev.type === 'delta' && ev.delta) {
        setMessages((prev) =>
          prev.map((m) => (m.id === ev.requestId ? { ...m, content: m.content + ev.delta } : m)),
        );
      } else if (ev.type === 'usage' && ev.usage) {
        setMessages((prev) =>
          prev.map((m) => (m.id === ev.requestId ? { ...m, usage: ev.usage } : m)),
        );
      } else if (ev.type === 'done' || ev.type === 'aborted' || ev.type === 'error') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === ev.requestId
              ? {
                  ...m,
                  ttftMs: ev.ttftMs ?? m.ttftMs,
                  durationMs: ev.durationMs ?? m.durationMs,
                  usage: ev.usage ?? m.usage,
                  error: ev.error,
                  aborted: ev.type === 'aborted',
                }
              : m,
          ),
        );
        if (ev.type === 'error' && ev.error) setErrorBanner(ev.error);
        setActiveRequestId((cur) => (cur === ev.requestId ? null : cur));
      }
    });
  }, [api]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleModelChange = async (modelId: string) => {
    setSelectedModel(modelId);
    onSnapshot(await api.setDefaultTestModel(modelId));
  };

  const handleSend = async () => {
    const text = input.trim();
    if (!text || !selectedModel || activeRequestId) return;
    setErrorBanner(null);
    const requestId = `chat_${Date.now()}`;
    const history: TestChatMessage[] = [
      ...messages
        .filter((m) => !m.error && m.content.trim().length > 0)
        .map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: text },
    ];

    setInput('');
    setActiveRequestId(requestId);
    setMessages((prev) => [
      ...prev,
      { id: `${requestId}_u`, role: 'user', content: text },
      { id: requestId, role: 'assistant', content: '', model: selectedModel },
    ]);

    const res = await api.sendTestChat({
      requestId,
      model: selectedModel,
      messages: history,
    });
    if (!res.ok) {
      setActiveRequestId(null);
      setErrorBanner(res.error ?? 'Failed to start Test Chat request.');
    }
  };

  const handleStop = async () => {
    if (!activeRequestId) return;
    await api.stopTestChat(activeRequestId);
  };

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" alignItems={{ md: 'center' }} spacing={1.5}>
        <Box>
          <Typography variant="h5">Test Chat</Typography>
          <Typography variant="body2" color="text.secondary">
            Diagnostic direct chat routed through ConnectorCore (appears live in Connections Monitor).
          </Typography>
        </Box>
        <Stack direction="row" spacing={1} alignItems="center">
          <TextField
            select
            size="small"
            label="Model / Alias"
            value={selectedModel}
            onChange={(e) => handleModelChange(e.target.value)}
            sx={{ minWidth: 300 }}
          >
            {modelOptions.map((opt) => (
              <MenuItem key={opt.id} value={opt.id} sx={{ fontFamily: monoFont, fontSize: 12.5 }}>
                {opt.label}
              </MenuItem>
            ))}
          </TextField>
          <Button
            variant="outlined"
            color="inherit"
            startIcon={<DeleteOutlineIcon fontSize="small" />}
            onClick={() => { setMessages([]); setErrorBanner(null); }}
            disabled={messages.length === 0 || Boolean(activeRequestId)}
          >
            Clear
          </Button>
        </Stack>
      </Stack>

      {errorBanner && (
        <Alert severity="error" onClose={() => setErrorBanner(null)}>
          {errorBanner}
        </Alert>
      )}

      <Paper sx={{ flex: 1, minHeight: 0, overflowY: 'auto', p: 2, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {messages.length === 0 ? (
          <Box sx={{ m: 'auto', textAlign: 'center', color: 'text.secondary', maxWidth: 420 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Ready to test any connected model</Typography>
            <Typography variant="body2" sx={{ mt: 0.5 }}>
              Select a model or a bava/* alias above and send a prompt to verify live streaming, TTFT, and token usage.
            </Typography>
          </Box>
        ) : (
          messages.map((msg) => (
            <Box
              key={msg.id}
              sx={{
                alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                maxWidth: '85%',
                p: 1.5,
                borderRadius: 2,
                bgcolor: msg.role === 'user'
                  ? (t) => t.palette.mode === 'dark' ? 'rgba(45, 212, 191, 0.14)' : 'rgba(15, 118, 110, 0.1)'
                  : 'background.default',
                border: 1,
                borderColor: msg.error ? 'error.main' : 'divider',
                userSelect: 'text',
              }}
            >
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, display: 'block', mb: 0.5 }}>
                {msg.role === 'user' ? 'You' : (msg.model ?? 'Model')}
              </Typography>
              <Typography
                variant="body2"
                sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: msg.role === 'assistant' ? undefined : undefined }}
              >
                {msg.content || (msg.id === activeRequestId ? 'Streaming…' : (msg.error ? '' : '—'))}
              </Typography>
              {msg.error && (
                <Typography variant="caption" color="error.main" sx={{ display: 'block', mt: 0.5 }}>
                  {msg.error}
                </Typography>
              )}
              {(msg.ttftMs || msg.durationMs || msg.usage || msg.aborted) && (
                <Stack direction="row" spacing={0.75} sx={{ mt: 1 }} flexWrap="wrap" useFlexGap>
                  {msg.aborted && <Chip size="small" label="Stopped" sx={{ height: 19, fontSize: 10.5 }} />}
                  {msg.ttftMs && <Chip size="small" variant="outlined" label={`TTFT ${formatMs(msg.ttftMs)}`} sx={{ height: 19, fontSize: 10.5, fontFamily: monoFont }} />}
                  {msg.durationMs && <Chip size="small" variant="outlined" label={`Total ${formatMs(msg.durationMs)}`} sx={{ height: 19, fontSize: 10.5, fontFamily: monoFont }} />}
                  {msg.usage?.totalTokens !== undefined && (
                    <Chip size="small" variant="outlined" label={`${formatTokens(msg.usage.inputTokens)}/${formatTokens(msg.usage.outputTokens)} tok`} sx={{ height: 19, fontSize: 10.5, fontFamily: monoFont }} />
                  )}
                </Stack>
              )}
            </Box>
          ))
        )}
        <div ref={bottomRef} />
      </Paper>

      <Paper sx={{ p: 1.25 }}>
        <Stack direction="row" spacing={1} alignItems="flex-end">
          <TextField
            fullWidth
            multiline
            maxRows={4}
            size="small"
            placeholder="Write a test prompt... (Enter to send, Shift+Enter for newline)"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            disabled={Boolean(activeRequestId)}
          />
          {activeRequestId ? (
            <Button variant="contained" color="error" startIcon={<StopRoundedIcon />} onClick={handleStop}>
              Stop
            </Button>
          ) : (
            <Button variant="contained" endIcon={<SendRoundedIcon />} onClick={handleSend} disabled={!input.trim() || !selectedModel}>
              Send
            </Button>
          )}
        </Stack>
      </Paper>
    </Box>
  );
}
