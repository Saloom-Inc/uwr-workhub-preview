import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'
import { GUIDES, HANDBOOK } from './src/data/guideList.js'

// Only the Supabase project URL and the publishable (public) key are put into the website.
// Set them in Netlify as VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY
// (SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY / SUPABASE_ANON_KEY also work, like UWR Leave).
/** help.json goes out with every build, so the AI helper (supabase/functions/wh-help) always knows the version that is live. */
const helpFile = { name: 'help-json', generateBundle() { this.emitFile({ type: 'asset', fileName: 'help.json', source: JSON.stringify({ handbook: HANDBOOK, guides: GUIDES.map(({ title, to, area, need, steps }) => ({ title, page: to, area, need, steps })) }) }) } }

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // Default: the shared uwr-leave Supabase project (same logins as UWR Leave). Both values are public.
  // Set VITE_DEMO=1 to run with sample data in the browser instead.
  const demo = env.VITE_DEMO === '1'
  const url = demo ? '' : env.VITE_SUPABASE_URL || env.SUPABASE_URL || 'https://aeymjfdezcaqthyruxuw.supabase.co'
  const key = demo ? '' : env.VITE_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY || 'sb_publishable_irlqY0IdMFJJ5JwcGkpOpw_lacQM-8v'
  return {
    plugins: [react(), tailwindcss(), helpFile],
    define: {
      __SUPABASE_URL__: JSON.stringify(url.replace(/\/$/, '')),
      __SUPABASE_KEY__: JSON.stringify(key),
    },
  }
})
