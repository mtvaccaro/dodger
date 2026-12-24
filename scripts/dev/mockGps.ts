import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'

/**
 * Dev-server relay between the drop-a-pin tool (/gps.html) and the app, so a pin dropped on a laptop moves the app
 * on a phone too. The tool posts positions; the app posts what it's showing (route, home, car) for the tool to draw.
 * Both listen on one event stream. Only runs under `vite` (dev), never in a build.
 */
export function mockGps(): Plugin {
  let pos: unknown = null
  let scene: unknown = null
  const clients = new Set<ServerResponse>()
  const send = (res: ServerResponse, type: string, data: unknown) =>
    res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`)
  const broadcast = (type: string, data: unknown) => clients.forEach((c) => send(c, type, data))

  return {
    name: 'dodger-mock-gps',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__gps', async (req, res) => {
        if (req.method === 'GET' && req.url === '/events') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          })
          clients.add(res)
          send(res, 'pos', pos)
          send(res, 'scene', scene)
          const ping = setInterval(() => res.write(': ping\n\n'), 15_000)
          req.on('close', () => {
            clearInterval(ping)
            clients.delete(res)
          })
          return
        }
        if (req.method === 'POST' && (req.url === '/pos' || req.url === '/scene')) {
          let body: unknown
          try {
            body = JSON.parse((await readBody(req)) || 'null')
          } catch {
            res.statusCode = 400
            res.end()
            return
          }
          if (req.url === '/pos') broadcast('pos', (pos = body))
          else broadcast('scene', (scene = body))
          res.statusCode = 204
          res.end()
          return
        }
        res.statusCode = 404
        res.end()
      })
    },
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let s = ''
    req.on('data', (c) => (s += c))
    req.on('end', () => resolve(s))
    req.on('error', reject)
  })
}
