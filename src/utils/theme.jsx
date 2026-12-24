import { useEffect } from 'react';
import { ThemeContext } from './useTheme';
import { consoleSurfaceEnabled } from './consoleSurface';

// Every platform uses the dark green Future Studio theme. main.jsx adds the
// .future-theme class that supplies the colours; the two must agree.
export function ThemeProvider({ children }) {
  const theme = 'dark';
  // The console surface is the desktop LAYOUT (type scale, frame). Its colours
  // come from .future-theme like everywhere else. Gated by consoleSurfaceEnabled() (VITE_CONSOLE_THEME or the
  // dst_console_preview localStorage override).
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    if (consoleSurfaceEnabled()) {
      document.documentElement.setAttribute('data-surface', 'console');
    } else {
      document.documentElement.removeAttribute('data-surface');
    }
  }, [theme]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme: () => {}, toggleTheme: () => {} }}>
      {children}
    </ThemeContext.Provider>
  );
}
