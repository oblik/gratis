import react from '@astrojs/react'
import { defineConfig } from 'astro/config'
import gratis from 'gratis'

export default defineConfig({
  i18n: { locales: ['en', 'es'], defaultLocale: 'en' },
  integrations: [react(), gratis()],
})
