import { createTheme, type Theme } from '@mui/material/styles';

export const monoFont = '"Cascadia Code", "JetBrains Mono", Consolas, monospace';

export function buildGatewayTheme(mode: 'dark' | 'light'): Theme {
  const isDark = mode === 'dark';
  return createTheme({
    palette: {
      mode,
      primary: {
        main: isDark ? '#2dd4bf' : '#0f766e',
        light: isDark ? '#5eead4' : '#14b8a6',
        dark: isDark ? '#0d9488' : '#115e59',
      },
      secondary: {
        main: isDark ? '#38bdf8' : '#0284c7',
      },
      success: {
        main: isDark ? '#10b981' : '#059669',
      },
      warning: {
        main: isDark ? '#f59e0b' : '#d97706',
      },
      error: {
        main: isDark ? '#f43f5e' : '#e11d48',
      },
      background: {
        default: isDark ? '#0b1117' : '#f1f5f9',
        paper: isDark ? '#111a24' : '#ffffff',
      },
      divider: isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.12)',
      text: {
        primary: isDark ? '#e6f0f8' : '#0f172a',
        secondary: isDark ? '#8da2b5' : '#475569',
      },
    },
    shape: {
      borderRadius: 10,
    },
    typography: {
      fontFamily: '"Segoe UI", Inter, system-ui, -apple-system, sans-serif',
      h5: { fontWeight: 700, letterSpacing: '-0.02em' },
      h6: { fontWeight: 600, letterSpacing: '-0.01em' },
      subtitle2: { fontWeight: 600 },
      button: { textTransform: 'none', fontWeight: 600 },
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          body: {
            margin: 0,
            overflow: 'hidden',
            userSelect: 'none',
          },
          'code, pre, .mono': {
            fontFamily: monoFont,
          },
          '*::-webkit-scrollbar': { width: 7, height: 7 },
          '*::-webkit-scrollbar-track': { background: 'transparent' },
          '*::-webkit-scrollbar-thumb': {
            backgroundColor: isDark ? 'rgba(148, 163, 184, 0.25)' : 'rgba(15, 23, 42, 0.2)',
            borderRadius: 4,
          },
        },
      },
      MuiPaper: {
        defaultProps: { elevation: 0 },
        styleOverrides: {
          root: {
            backgroundImage: 'none',
            border: `1px solid ${isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.1)'}`,
          },
        },
      },
      MuiChip: {
        styleOverrides: {
          root: { fontWeight: 600 },
        },
      },
      MuiButton: {
        defaultProps: { disableElevation: true, size: 'small' },
      },
    },
  });
}
