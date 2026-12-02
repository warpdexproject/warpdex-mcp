import http from 'node:http'
import { MCP_PROTOCOL_VERSION, handleMcpMessage } from './mcp.js'

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type, accept, mcp-session-id, authorization',
  })
  res.end(body)
}

function readBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', chunk => {
      size += chunk.length
      if (size > maxBytes) {
        reject(new Error('Request body too large'))
        if (typeof req.destroy === 'function') req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

export async function handleMcpHttpRequest(req, res, deps = {}) {
  const reqUrl = new URL(req.url || '/', 'http://localhost')

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'content-type, accept, mcp-session-id, authorization',
    })
    res.end()
    return
  }

  if (req.method === 'GET' && (reqUrl.pathname === '/health' || reqUrl.pathname === '/')) {
    sendJson(res, 200, { ok: true, service: 'warpdex-mcp', protocolVersion: MCP_PROTOCOL_VERSION })
    return
  }

  if (req.method === 'POST' && (reqUrl.pathname === '/mcp' || reqUrl.pathname === '/')) {
    let parsed = null
    try {
      const raw = await readBody(req)
      parsed = raw ? JSON.parse(raw) : null
    } catch {
      sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
      return
    }

    if (Array.isArray(parsed)) {
      const results = (await Promise.all(parsed.map(item => handleMcpMessage(item, deps)))).filter(Boolean)
      if (results.length === 0) {
        res.writeHead(202)
        res.end()
        return
      }
      sendJson(res, 200, results)
      return
    }

    const result = await handleMcpMessage(parsed, deps)
    if (result === null) {
      res.writeHead(202)
      res.end()
      return
    }
    sendJson(res, 200, result)
    return
  }

  sendJson(res, 404, { error: 'Not found' })
}

export function createMcpHttpServer(deps = {}) {
  return http.createServer((req, res) => handleMcpHttpRequest(req, res, deps))
}
