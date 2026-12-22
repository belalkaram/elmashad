/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  // hover: styles only on devices with a real pointer, so a tapped button does not stay "hovered" on phones.
  future: { hoverOnlyWhenSupported: true },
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
        sans: ['Cairo', '29LT Bukra', 'sans-serif'],
        cairo: ['Cairo', '29LT Bukra', 'sans-serif'],
        bukra: ['29LT Bukra', 'Cairo', 'sans-serif'],
        secondary: ['29LT Bukra', 'Cairo', 'sans-serif'],
      },
      colors: {
        primary: 'rgb(var(--color-primary-rgb) / <alpha-value>)',
        background: 'rgb(var(--color-bg-rgb) / <alpha-value>)',
        surface: 'rgb(var(--color-surface-rgb) / <alpha-value>)',
        cardAccent: 'rgb(var(--color-card-accent-rgb) / <alpha-value>)',
        secondary: 'rgb(var(--color-secondary-rgb) / <alpha-value>)',
        textPrimary: 'rgb(var(--color-text-primary-rgb) / <alpha-value>)',
        accentBlue: 'rgb(var(--color-olive-botanical-rgb) / <alpha-value>)',
        accentGreen: '#2E7D47',
        oliveDark: '#1D2A1F',
        oliveBotanical: '#2F5D3A',
        sandCream: '#F5EDDC',
        sandNeutral: '#E2D4B5',
        terracotta: '#B86327',
      },
      borderRadius: {
        '2xl': '20px',
        xl: '12px',
      },
    },
  },
  plugins: [],
};
