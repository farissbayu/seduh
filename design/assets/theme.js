tailwind.config = {
  theme: {
    extend: {
      colors: {
        cream: '#FAF6EF',
        paper: '#FFFDF9',
        sand: '#EFE5D8',
        line: '#E3D7C8',
        espresso: { DEFAULT: '#2B1B12', 700: '#3D2A1E' },
        caramel: { DEFAULT: '#B46A3C', 600: '#9C5A32', 700: '#874A26' },
        muted: '#7B6B5D',
        sage: { DEFAULT: '#55785D', soft: '#E7EFE7' },
        honey: { DEFAULT: '#9A6E22', soft: '#F7EEDD' },
        ice: { DEFAULT: '#3F6F8A', soft: '#E5EEF3' },
        brick: { DEFAULT: '#A84435', soft: '#F7E7E3' },
      },
      fontFamily: {
        display: ['Fraunces', 'Georgia', 'serif'],
        sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(43,27,18,0.04), 0 8px 24px -16px rgba(43,27,18,0.18)',
      },
    },
  },
};
