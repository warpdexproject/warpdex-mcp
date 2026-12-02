#!/usr/bin/env node
import readline from 'node:readline'
import { createMcpHttpServer } from '../src/http.js'
import { handleMcpMessage } from '../src/mcp.js'

const args = process.argv.slice(2)
const useHttp = args.includes('--http')

if (useHttp) {
  const portFlagIdx = args.indexOf('--port')
  const port = portFlagIdx !== -1 && args[portFlagIdx + 1] ? Number(args[portFlagIdx + 1]) : Number(process.env.PORT || 3333)
  const hostIdx = args.indexOf('--host')
  const host = hostIdx !== -1 && args[hostIdx + 1] ? args[hostIdx + 1] : process.env.HOST || '127.0.0.1'

  const server = createMcpHttpServer()
  server.listen(port, host, () => {
    process.stderr.write(`warpdex-mcp Streamable HTTP listening on http://${host}:${port}/mcp\n`)
  })
} else {
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  })

  rl.on('line', async line => {
    const trimmed = line.trim()
    if (!trimmed) return

    let parsed = null
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      process.stdout.write(
        JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n',
      )
      return
    }

    const response = await handleMcpMessage(parsed)
    if (response !== null && response !== undefined) {
      process.stdout.write(JSON.stringify(response) + '\n')
    }
  })
}
