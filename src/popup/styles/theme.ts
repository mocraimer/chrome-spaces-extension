export interface Theme {
  colors: {
    primary: string;
    primaryDark: string;
    background: {
      primary: string;
      secondary: string;
    };
    text: {
      primary: string;
      secondary: string;
    };
    border: string;
    error: string;
    errorDark: string;
    success: string;
    overlay: string;
    // Text drawn on a primary or error fill.
    onPrimary: string;
    onError: string;
    // Feedback message surfaces.
    successBackground: string;
    successText: string;
    errorBackground: string;
    errorText: string;
  };
  spacing: {
    xs: string;
    sm: string;
    md: string;
    lg: string;
    xl: string;
    xxl: string;
  };
  borderRadius: {
    sm: string;
    md: string;
    lg: string;
  };
  typography: {
    fontFamily: string;
    fontSize: {
      xs: string;
      sm: string;
      md: string;
      lg: string;
      xl: string;
    };
    fontWeight: {
      normal: number;
      medium: number;
      bold: number;
    };
  };
  transitions: {
    fast: string;
    normal: string;
    slow: string;
  };
  shadows: {
    sm: string;
    md: string;
    lg: string;
  };
}

export const lightTheme: Theme = {
  colors: {
    primary: '#4f46e5', // Modern indigo
    primaryDark: '#4338ca',
    background: {
      primary: '#ffffff',
      secondary: '#f9fafb'
    },
    text: {
      primary: '#111827',
      secondary: '#4b5563'
    },
    border: '#e5e7eb',
    error: '#dc2626',
    errorDark: '#b91c1c',
    success: '#10b981',
    overlay: 'rgba(17, 24, 39, 0.5)',
    onPrimary: '#ffffff',
    onError: '#ffffff',
    successBackground: '#ecfdf5',
    successText: '#065f46',
    errorBackground: '#fef2f2',
    errorText: '#991b1b'
  },
  spacing: {
    xs: '4px',
    sm: '8px',
    md: '16px',
    lg: '24px',
    xl: '32px',
    xxl: '48px'
  },
  borderRadius: {
    sm: '4px',
    md: '8px',
    lg: '12px'
  },
  typography: {
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    fontSize: {
      xs: '0.75rem',
      sm: '0.875rem',
      md: '1rem',
      lg: '1.125rem',
      xl: '1.25rem'
    },
    fontWeight: {
      normal: 400,
      medium: 500,
      bold: 600
    }
  },
  transitions: {
    fast: '0.15s ease',
    normal: '0.3s ease',
    slow: '0.5s ease'
  },
  shadows: {
    sm: '0 1px 2px rgba(0, 0, 0, 0.05)',
    md: '0 2px 4px rgba(0, 0, 0, 0.1)',
    lg: '0 4px 8px rgba(0, 0, 0, 0.15)'
  }
};

export const darkTheme: Theme = {
  ...lightTheme,
  colors: {
    primary: '#8ab4f8',
    primaryDark: '#669df6',
    background: {
      primary: '#202124',
      secondary: '#292a2d'
    },
    text: {
      primary: '#e8eaed',
      secondary: '#9aa0a6'
    },
    border: '#3c4043',
    error: '#f28b82',
    errorDark: '#ee675c',
    success: '#81c995',
    overlay: 'rgba(232, 234, 237, 0.1)',
    onPrimary: '#202124',
    onError: '#202124',
    successBackground: '#1e3a2b',
    successText: '#81c995',
    errorBackground: '#3c1f1e',
    errorText: '#f28b82'
  },
  shadows: {
    sm: '0 1px 2px rgba(0, 0, 0, 0.3)',
    md: '0 2px 4px rgba(0, 0, 0, 0.3)',
    lg: '0 4px 8px rgba(0, 0, 0, 0.3)'
  }
};

// "#4f46e5" -> "79, 70, 229", for rgba(var(--primary-color-rgb), alpha).
// color-mix() would avoid this but needs Chrome 111; the manifest allows 109.
function hexToRgbChannels(hex: string): string {
  const value = parseInt(hex.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255].join(', ');
}

// Generate CSS variables from theme
export function generateThemeVariables(theme: Theme): string {
  return `
    :root {
      --primary-color: ${theme.colors.primary};
      --primary-color-rgb: ${hexToRgbChannels(theme.colors.primary)};
      --primary-color-dark: ${theme.colors.primaryDark};
      --on-primary: ${theme.colors.onPrimary};
      --on-error: ${theme.colors.onError};
      --error-color-dark: ${theme.colors.errorDark};
      --success-background: ${theme.colors.successBackground};
      --success-text: ${theme.colors.successText};
      --error-background: ${theme.colors.errorBackground};
      --error-text: ${theme.colors.errorText};
      --background-primary: ${theme.colors.background.primary};
      --background-secondary: ${theme.colors.background.secondary};
      --text-primary: ${theme.colors.text.primary};
      --text-secondary: ${theme.colors.text.secondary};
      --border-color: ${theme.colors.border};
      --error-color: ${theme.colors.error};
      --success-color: ${theme.colors.success};
      --overlay-color: ${theme.colors.overlay};
      
      --spacing-xs: ${theme.spacing.xs};
      --spacing-sm: ${theme.spacing.sm};
      --spacing-md: ${theme.spacing.md};
      --spacing-lg: ${theme.spacing.lg};
      --spacing-xl: ${theme.spacing.xl};
      --spacing-xxl: ${theme.spacing.xxl};
      
      --border-radius-sm: ${theme.borderRadius.sm};
      --border-radius-md: ${theme.borderRadius.md};
      --border-radius-lg: ${theme.borderRadius.lg};
      
      --font-family: ${theme.typography.fontFamily};
      --font-size-xs: ${theme.typography.fontSize.xs};
      --font-size-sm: ${theme.typography.fontSize.sm};
      --font-size-md: ${theme.typography.fontSize.md};
      --font-size-lg: ${theme.typography.fontSize.lg};
      --font-size-xl: ${theme.typography.fontSize.xl};
      
      --font-weight-normal: ${theme.typography.fontWeight.normal};
      --font-weight-medium: ${theme.typography.fontWeight.medium};
      --font-weight-bold: ${theme.typography.fontWeight.bold};
      
      --transition-fast: ${theme.transitions.fast};
      --transition-normal: ${theme.transitions.normal};
      --transition-slow: ${theme.transitions.slow};
      
      --shadow-sm: ${theme.shadows.sm};
      --shadow-md: ${theme.shadows.md};
      --shadow-lg: ${theme.shadows.lg};
    }
  `;
}
