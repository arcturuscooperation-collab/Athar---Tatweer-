/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        sand: {
          50: '#FCF9F2',
          100: '#F6EFE2',
          200: '#ECE0CA',
          300: '#DEC9A6',
          400: '#CCA977',
          500: '#B8894B',
          600: '#9A6D35',
          700: '#785227',
          800: '#553B1E',
          900: '#352714',
        },
        olive: {
          50: '#F3F5EC',
          100: '#E5E9D6',
          500: '#6F7C42',
          600: '#5C6934',
          700: '#495428',
          800: '#363E1E',
          900: '#2A3018',
        },
        gold: {
          300: '#F5DA95',
          400: '#EBC269',
          500: '#D9A443',
          600: '#BC8429',
        },
        // Dune-inspired spice palette for the Explore hero: melange glow, amber, night-sand umber, dusk sky
        spice: {
          dune: '#EBD5B1',
          amber: '#E8A54B',
          melange: '#C4612A',
          umber: '#2A1A10',
          dusk: '#7E6177',
          glow: '#FFF1DA',
        },
        sos: {
          400: '#DF7A58',
          500: '#C85C3A',
          600: '#A94426',
        },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '"IBM Plex Sans Arabic"', 'system-ui', 'sans-serif'],
        display: ['"Cormorant Garamond"', '"IBM Plex Sans Arabic"', 'serif'],
        arabic: ['"IBM Plex Sans Arabic"', '"Plus Jakarta Sans"', 'sans-serif'],
      },
      boxShadow: {
        glass: '0 10px 30px -10px rgba(74, 54, 24, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.72)',
        'glass-sm': '0 4px 16px -4px rgba(74, 54, 24, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.65)',
        'gold-pill': '0 6px 18px -4px rgba(196, 138, 38, 0.42), inset 0 1px 0 rgba(255, 248, 225, 0.8)',
        'sos-orb': '0 14px 36px -6px rgba(196, 86, 52, 0.5), inset 0 2px 4px rgba(255, 224, 210, 0.55)',
      },
    },
  },
  plugins: [],
};
