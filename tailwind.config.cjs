/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    './index.html',
    './App.tsx',
    './index.tsx',
    './pages/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './features/**/*.{ts,tsx}',
    './context/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Cairo', 'sans-serif'],
        cairo: ['Cairo', 'sans-serif'],
      },
      colors: {
        primary: '#FF9F43',
        background: 'var(--color-bg)',
        surface: 'var(--color-surface)',
        cardAccent: 'var(--color-card-accent)',
        secondary: 'var(--color-secondary)',
        textPrimary: 'var(--color-text-primary)',
        accentBlue: 'var(--color-text-primary)',
        accentGreen: '#28C76F',
      },
      borderRadius: {
        '2xl': '20px',
        xl: '12px',
      },
    },
  },
  plugins: [],
};
