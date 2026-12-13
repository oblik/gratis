import react from '@astrojs/react'
import { defineConfig } from 'astro/config'
import gratis from 'gratis'

export default defineConfig({
  // Gratis writes sitemap.xml from it.
  site: 'https://demo.gratis.build',
  i18n: { locales: ['en', 'es'], defaultLocale: 'en' },
  integrations: [react(), gratis()],
})
