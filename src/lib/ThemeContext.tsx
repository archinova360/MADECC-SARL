import React, { createContext, useContext, useState, useEffect } from 'react';
import { getAuthToken } from './firebase.ts';

export type Theme = 'light' | 'dark';
export type TextSize = 'normal' | 'large' | 'xlarge';

const TEXT_SIZE_STORAGE_KEY = 'madecc_text_size';

function readStoredTextSize(): TextSize {
  if (typeof window === 'undefined') return 'normal';
  try {
    const raw = window.localStorage.getItem(TEXT_SIZE_STORAGE_KEY);
    if (raw === 'large' || raw === 'xlarge' || raw === 'normal') return raw;
  } catch {
    // Ignore storage access errors on restricted origins
  }
  return 'normal';
}

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
  textSize: TextSize;
  setTextSize: (size: TextSize) => void;
  cycleTextSize: () => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children, dbUser }: { children: React.ReactNode; dbUser: any }) {
  const [theme, setThemeState] = useState<Theme>('dark');
  const [textSize, setTextSizeState] = useState<TextSize>(readStoredTextSize);

  // Load theme when dbUser loads/changes
  useEffect(() => {
    if (dbUser && dbUser.theme) {
      setThemeState(dbUser.theme as Theme);
    } else {
      setThemeState('dark'); // Default appearance for new users is dark
    }
  }, [dbUser]);

  // Apply CSS theme class to html/body elements on state change
  useEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(theme);
    
    // Smooth transitions for background and text
    root.style.colorScheme = theme;
  }, [theme]);

  // Apply accessible text size preference to root element
  useEffect(() => {
    const root = window.document.documentElement;
    if (textSize === 'normal') {
      root.removeAttribute('data-text-size');
    } else {
      root.setAttribute('data-text-size', textSize);
    }
    try {
      window.localStorage.setItem(TEXT_SIZE_STORAGE_KEY, textSize);
    } catch {
      // Ignore storage write errors
    }
  }, [textSize]);

  const setTheme = async (newTheme: Theme) => {
    setThemeState(newTheme);
    
    // If authenticated, persist to Neon database
    if (dbUser) {
      try {
        const token = await getAuthToken();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        };

        await fetch('/api/user-theme', {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify({ theme: newTheme })
        });
      } catch (err) {
        console.warn('Non-fatal: Error saving theme preference to Neon DB:', err);
      }
    }
  };

  const toggleTheme = () => {
    setTheme(theme === 'light' ? 'dark' : 'light');
  };

  const setTextSize = (size: TextSize) => {
    setTextSizeState(size);
  };

  const cycleTextSize = () => {
    setTextSizeState((prev) =>
      prev === 'normal' ? 'large' : prev === 'large' ? 'xlarge' : 'normal'
    );
  };

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme, textSize, setTextSize, cycleTextSize }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
