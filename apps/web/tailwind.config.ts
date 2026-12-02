import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        accent: {
          DEFAULT: 'var(--accent)',
          soft: 'var(--accent-soft)',
          foreground: 'var(--accent-foreground)',
        },
        surface: {
          1: 'var(--surface-1)',
          2: 'var(--surface-2)',
          3: 'var(--surface-3)',
        },
        'border-subtle': 'var(--border-subtle)',
        'text-main': 'var(--text-main)',
        'text-muted': 'var(--text-muted)',
      },
      fontSize: {
        // Font-size accessibility setting (sm/md/lg via --app-font-size)
        app: ['var(--app-font-size)', { lineHeight: '1.6' }],
      },
    },
  },
  plugins: [],
};

export default config;
