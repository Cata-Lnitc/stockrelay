import { defineConfig, loadEnv } from 'vite'
import uni from '@dcloudio/vite-plugin-uni'

export default defineConfig(({ mode }) => {
  const { SR_PORT = '4310' } = loadEnv(mode, process.cwd(), 'SR_PORT')
  return {
    plugins: [uni()],
    build: { sourcemap: false },
    server: {
      host: '127.0.0.1',
      proxy: { '/api': { target: 'http://127.0.0.1:' + SR_PORT, changeOrigin: true,
        configure(proxy) {
          proxy.on('proxyReq', (request, incoming) => {
            const origin = incoming.headers.origin
            if (origin === 'http://' + incoming.headers.host)
              request.setHeader('Origin', 'http://127.0.0.1:' + SR_PORT)
          })
        }
      } }
    }
  }
})
