/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  future: {
    hoverOnlyWhenSupported: true,
  },
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '"Plus Jakarta Sans"',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        reddit: {
          orange: '#FF4500',
          orangeHover: '#D93A00',
          blue: '#0079D3',
          blueHover: '#0060A8',
          canvas: '#DAE0E6',
          surface: '#FFFFFF',
          border: '#EDEFF1',
          muted: '#787C7E',
          ink: '#1C1C1C',
        },
        hive: {
          honey: 'var(--hive-honey)',
          honeyHover: 'var(--hive-honey-hover)',
          downvote: 'var(--hive-downvote)',
          downvoteSoft: 'var(--hive-downvote-soft)',
          gold: 'var(--hive-gold)',
          amber: 'var(--hive-amber)',
          nectar: 'var(--hive-nectar)',
          nectarSoft: 'var(--hive-nectar-soft)',
          canvas: 'var(--hive-canvas)',
          surface: 'var(--hive-surface)',
          elevated: 'var(--hive-elevated)',
          recessed: 'var(--hive-recessed)',
          border: 'var(--hive-border)',
          borderStrong: 'var(--hive-border-strong)',
          ink: 'var(--hive-ink)',
          secondary: 'var(--hive-secondary)',
          muted: 'var(--hive-muted)',
        },
      },
      boxShadow: {
        hive: '0 1px 2px rgb(31 23 14 / 0.05), 0 6px 20px rgb(31 23 14 / 0.04)',
        hiveHover: '0 4px 14px rgb(224 122 0 / 0.12), 0 1px 3px rgb(31 23 14 / 0.06)',
        hivePop: '0 16px 40px rgb(31 23 14 / 0.14), 0 3px 10px rgb(31 23 14 / 0.06)',
      },
    },
  },
  plugins: [],
};
