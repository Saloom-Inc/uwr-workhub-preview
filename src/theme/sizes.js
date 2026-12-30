// Details 12, text 14, headings 20, page names 32. The same four as --text-* in src/index.css.
const SMALL = '0.75rem', TEXT = '0.875rem', HEADING = '1.25rem', TITLE = '2rem'
const sizes = { '4xs': SMALL, '3xs': SMALL, '2xs': SMALL, xs: SMALL, sm: SMALL, base: TEXT, lg: TEXT, xl: HEADING, '2xl': HEADING, '3xl': TITLE, '4xl': TITLE, '5xl': TITLE }
export const FOUR_SIZES = Object.fromEntries(Object.entries(sizes).map(([k, v]) => [`--font-size-${k}`, v]))
