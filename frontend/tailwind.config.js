/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        linen: '#FBF9F5',
        oat: '#F4EFE6',
        sand: '#E8DFD1',
        terracotta: {
          DEFAULT: '#C85A3B',
          dark: '#A9462B',
          soft: '#FCEEE9',
        },
        sage: {
          DEFAULT: '#3D7A63',
          dark: '#2F614E',
          soft: '#E7F3EE',
        },
        honey: {
          DEFAULT: '#C27D1A',
          soft: '#FEF4E4',
        },
        ink: {
          DEFAULT: '#1F2421',
          muted: '#5A635D',
        },
      },
      fontFamily: {
        display: ['"Fraunces"', 'Georgia', 'serif'],
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        card: '0 2px 12px -2px rgba(31, 36, 33, 0.06), 0 1px 3px rgba(31, 36, 33, 0.04)',
        lifted: '0 12px 32px -8px rgba(31, 36, 33, 0.12), 0 4px 10px -4px rgba(31, 36, 33, 0.05)',
      },
    },
  },
  plugins: [],
};
