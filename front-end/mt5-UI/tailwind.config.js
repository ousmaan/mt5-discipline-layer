import plugin from 'tailwindcss/plugin'

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  // `canhover:` = hover styles only on devices with a real pointer (desktop
  // preview). Touch devices keep the pure `active:` feedback — no sticky hover.
  plugins: [
    plugin(function ({ addVariant }) {
      addVariant('canhover', '@media (hover: hover) and (pointer: fine) { &:hover }')
    }),
  ],
  theme: {
    extend: {
      colors: {
        // -- surfaces (elevation order) --------------------------------------
        pagebg: '#050506', // desktop page behind the phone frame
        ink: '#000000', // app background / bottom nav
        rowpress: '#111113', // pressed state for list rows on black
        drawerbg: '#121214', // navigation drawer
        sunken: '#141416', // inset panels (telemetry bars, segmented controls)
        panel: '#1C1C1E', // elevated sheets / headers
        pill: '#262629', // input boxes & pills
        pillpress: '#2E2E32', // pressed state for pill/panel buttons
        chartbg: '#0B0E11', // chart canvas
        gridline: '#161B22', // chart grid
        // -- lines ------------------------------------------------------------
        hair: '#1F1F23', // hairline borders
        sheetline: '#2A2A2E', // sheet top edge
        inputline: '#333338', // input borders
        leader: '#3A3A3E', // dotted leaders, chart handles
        // -- type & semantic ---------------------------------------------------
        txt2: '#8E8E93',
      inksoft: '#C7C7CC', // secondary text
        mtblue: '#2979FF', // accent / active tab / buy
        mtbluedeep: '#1F64DB', // pressed blue
        mtred: '#FF3B30', // loss / sell / warning
        mtreddeep: '#D32F26', // pressed red
        bidc: '#26A69A', // bid price / bullish candle
        askc: '#EF5350', // ask price / bearish candle
        slc: '#FF9500', // stop loss (orange)
        tpc: '#34C759', // take profit (green)
      },
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'Roboto',
          'Helvetica Neue',
          'Arial',
          'sans-serif',
        ],
      },
    },
  },
}