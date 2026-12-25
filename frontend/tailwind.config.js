import colors from 'tailwindcss/colors';

/**
 * One look, shared with Tool Zutter: white text on see-through glass over the wallpaper.
 * Class names stay Tailwind's; the values below decide what they mean on glass.
 */
const ACCENTS = [
  'red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald', 'teal', 'cyan',
  'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose',
];

// Neutral text: every step stays readable on glass
const SLATE_TEXT = {
  50: '#ffffff', 100: '#ffffff', 200: '#f3f4fa', 300: '#e6e8f2', 400: '#d3d6e6',
  500: '#bfc3d8', 600: '#a9aec8', 700: '#8d93b0', 800: '#6c7291', 900: '#14161f', 950: '#14161f',
};

const tint = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${r} ${g} ${b} / calc(<alpha-value> * 0.3))`;
};
const white = (strength) => `rgb(255 255 255 / calc(<alpha-value> * ${strength}))`;
const forSlate = (value) => Object.fromEntries([700, 800, 850, 900, 950].map((s) => [s, value(s)]));

// Panels inside a card: one step lighter, never a solid box
const SLATE_FILL = forSlate((s) => white({ 700: 0.2, 800: 0.14, 850: 0.14, 900: 0.08, 950: 0.08 }[s]));
const SLATE_LINE = forSlate((s) => white(s === 700 ? 0.18 : 0.12));

// Colored text: lighter shades, the originals are too dim on glass
const ACCENT_TEXT = Object.fromEntries(
  ACCENTS.map((name) => [name, { 300: colors[name][200], 400: colors[name][300], 500: colors[name][300], 600: colors[name][300] }]),
);
// Tinted boxes: the darkest shades turn muddy on glass
const ACCENT_FILL = Object.fromEntries(
  ACCENTS.map((name) => [name, { 900: tint(colors[name][500]), 950: tint(colors[name][500]) }]),
);

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      textColor: { slate: SLATE_TEXT, ...ACCENT_TEXT },
      backgroundColor: { slate: SLATE_FILL, card: white(0.1), surface: white(0.1), ...ACCENT_FILL },
      borderColor: { slate: SLATE_LINE },
      divideColor: { slate: SLATE_LINE },
      gradientColorStops: { slate: SLATE_FILL, ...ACCENT_FILL },
      colors: {
        'on-accent': '#ffffff',
        radiant: {
          50: '#f0f7ff',
          100: '#e0effe',
          200: '#bae0fd',
          300: '#7cc7fb',
          400: '#36abf7',
          500: '#0c8fe9',
          600: '#0272c7',
          700: '#035ba1',
          800: '#074e85',
          900: '#0c416e',
          950: '#082a4a',
        },
      },
    },
  },
  plugins: [],
};
