import { access } from 'node:fs/promises'

import type { AstroIntegration } from 'astro'

import { createEmulator } from '../emulator/index.ts'
import { ADMIN_MISSING, adminDist, finishBuild } from './build.ts'
import { ADMIN_FROM_SOURCE, adminFromSource, devBackend } from './dev.ts'
import { i18nOf } from './locales.ts'
import { state } from './state.ts'
import { isTemplateMode } from './template-mode.ts'

export default function gratis(): AstroIntegration {
  let root: URL
  return {
    name: 'gratis',
    hooks: {
      'astro:config:setup': ({ config, updateConfig, addMiddleware }) => {
        root = config.root
        state().i18n = i18nOf(config.i18n)
        addMiddleware({
          entrypoint: new URL('./middleware.ts', import.meta.url),
          order: 'pre',
        })
        // The getters import astro:content, so Vite has to process the package.
        updateConfig({ vite: { ssr: { noExternal: ['gratis'] } } })
      },
      'astro:server:setup': async ({ server, logger }) => {
        const admin = ADMIN_FROM_SOURCE
          ? await adminFromSource(server.httpServer)
          : undefined
        if (admin) server.httpServer?.once('close', () => admin.close())
        else await access(adminDist).catch(() => logger.warn(ADMIN_MISSING))
        const handle = createEmulator(devBackend({ root, adminDist }), {
          website: true,
        })
        server.middlewares.use((req, res, next) => {
          const [path, query = ''] = req.url!.split('?')
          // ListObjectsV2 goes to the path-style endpoint's root, which is the
          // site's `/` here.
          const list =
            path === '/' && new URLSearchParams(query).get('list-type') === '2'
          if (admin && path.startsWith('/admin/'))
            return admin.middlewares(req, res, next)
          if (
            list ||
            path.startsWith('/_gratis/') ||
            path === '/admin' ||
            path.startsWith('/admin/')
          )
            return handle(req, res, next)
          next()
        })
      },
      'astro:build:done': async ({ dir, assets, logger }) => {
        // The template pass is a nested build: it only reports its routes back.
        if (isTemplateMode()) state().templateRoutes = assets
        else await finishBuild({ root, dir, assets, logger })
      },
    },
  }
}
