/** @type {import('tailwindcss').Config} */
// The "light-table" design (New UI/DESIGN.md): every colour the panels use resolves to a CSS
// variable set per theme (Darkroom / Daylight) in src/styles/globals.css, so the whole app
// follows the theme switch. Corners are square; fonts are IBM Plex and Instrument Serif.
const ramp = (name) => Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((n) => [n, `rgb(var(--${name}-${n}) / <alpha-value>)`]));
const none = { none: '0', sm: '0', DEFAULT: '0', md: '0', lg: '0', xl: '0', '2xl': '0', '3xl': '0', full: '0' };
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        slate: ramp('slate'), gray: ramp('slate'), zinc: ramp('slate'),
        cyan: ramp('signal'), sky: ramp('steel'), blue: ramp('steel'), indigo: ramp('steel'),
        amber: ramp('signal'), yellow: ramp('signal'), orange: ramp('signal'),
        red: ramp('oxide'), rose: ramp('oxide'), pink: ramp('oxide'),
        emerald: ramp('verd'), green: ramp('verd'), teal: ramp('verd'),
        purple: ramp('steel'), violet: ramp('steel'),
      },
      fontFamily: {
        sans: ['"IBM Plex Sans Condensed"', '"Arial Narrow"', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
        serif: ['"Instrument Serif"', 'Georgia', 'serif'],
      },
    },
    borderRadius: none,
  },
  plugins: [],
};
