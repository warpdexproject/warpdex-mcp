import crypto from 'node:crypto'
import http from 'node:http'
import { MCP_PROTOCOL_VERSION, handleMcpMessage } from './mcp.js'

const MAX_BATCH_REQUESTS = 20

function isLoopbackOrigin(origin) {
  try {
    const parsed = new URL(origin)
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]')
    )
  } catch {
    return false
  }
}

export function isAllowedHttpOrigin(origin) {
  if (!origin) return true
  const extra = String(process.env.WARPDEX_MCP_ALLOW_ORIGINS || '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean)
  if (extra.includes(origin.trim().toLowerCase())) return true
  return isLoopbackOrigin(origin)
}

function isAuthorizedBearer(req) {
  const expected = String(process.env.WARPDEX_MCP_TOKEN || '').trim()
  if (!expected) return true
  const header = String(req.headers?.authorization || '').trim()
  const match = /^Bearer\s+(.+)$/i.exec(header)
  if (!match) return false
  const actualBuf = Buffer.from(match[1].trim(), 'utf8')
  const expectedBuf = Buffer.from(expected, 'utf8')
  if (actualBuf.length !== expectedBuf.length) return false
  return crypto.timingSafeEqual(actualBuf, expectedBuf)
}

function sendJson(res, status, payload, origin = null) {
  const body = JSON.stringify(payload)
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'x-content-type-options': 'nosniff',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type, accept, mcp-session-id, authorization',
  }
  if (origin && isAllowedHttpOrigin(origin)) {
    headers['access-control-allow-origin'] = origin
    headers.vary = 'Origin'
  }
  res.writeHead(status, headers)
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
  const origin = typeof req.headers?.origin === 'string' ? req.headers.origin.trim() : ''

  if (origin && !isAllowedHttpOrigin(origin)) {
    sendJson(res, 403, { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Forbidden origin' } })
    return
  }

  if (req.method === 'OPTIONS') {
    const corsHeaders = {
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'content-type, accept, mcp-session-id, authorization',
    }
    if (origin && isAllowedHttpOrigin(origin)) {
      corsHeaders['access-control-allow-origin'] = origin
      corsHeaders.vary = 'Origin'
    }
    res.writeHead(204, corsHeaders)
    res.end()
    return
  }

  if (req.method === 'GET' && (reqUrl.pathname === '/health' || reqUrl.pathname === '/')) {
    sendJson(res, 200, { ok: true, service: 'warpdex-mcp', protocolVersion: MCP_PROTOCOL_VERSION }, origin || null)
    return
  }

  if (req.method === 'POST' && (reqUrl.pathname === '/mcp' || reqUrl.pathname === '/')) {
    if (!isAuthorizedBearer(req)) {
      sendJson(res, 401, { jsonrpc: '2.0', id: null, error: { code: -32002, message: 'Unauthorized' } }, origin || null)
      return
    }

    let parsed = null
    try {
      const raw = await readBody(req)
      parsed = raw ? JSON.parse(raw) : null
    } catch {
      sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, origin || null)
      return
    }

    const mcpDeps = { ...deps, httpTransport: true }
    if (Array.isArray(parsed)) {
      if (parsed.length > MAX_BATCH_REQUESTS) {
        sendJson(
          res,
          400,
          { jsonrpc: '2.0', id: null, error: { code: -32600, message: `Batch size exceeds limit (${MAX_BATCH_REQUESTS}).` } },
          origin || null,
        )
        return
      }
      const results = (await Promise.all(parsed.map(item => handleMcpMessage(item, mcpDeps)))).filter(Boolean)
      if (results.length === 0) {
        res.writeHead(202)
        res.end()
        return
      }
      sendJson(res, 200, results, origin || null)
      return
    }

    const result = await handleMcpMessage(parsed, mcpDeps)
    if (result === null) {
      res.writeHead(202)
      res.end()
      return
    }
    sendJson(res, 200, result, origin || null)
    return
  }

  sendJson(res, 404, { error: 'Not found' }, origin || null)
}

export function createMcpHttpServer(deps = {}) {
  return http.createServer((req, res) => handleMcpHttpRequest(req, res, deps))
}
