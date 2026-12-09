import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  PROTOCOL_FEE_BPS,
  ROBINHOOD_CHAIN_ID,
  ROBINHOOD_CONTRACTS,
  WARPDEX_AGGREGATOR_ADDRESS,
  buildAggregatorTx,
  isAllowedExecutionTarget,
  resolveAssetAddress,
} from '../src/core.js'
import { buildSwapTx, getSmartWallets, getTokenIntel, quoteSwap } from '../src/client.js'
import { runCli } from '../src/cli.js'
import { createMcpHttpServer, handleMcpHttpRequest } from '../src/http.js'
import { MCP_TOOLS, handleMcpMessage } from '../src/mcp.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(__dirname, '..')
const sampleWallet = '0xa7b5b1c1743625c4ad33cbb3d1b666413c6aed80'

test('core resolves asset aliases and builds verified WarpdexAggregator payloads', () => {
  assert.equal(ROBINHOOD_CHAIN_ID, 4663)
  assert.equal(PROTOCOL_FEE_BPS, 20)
  assert.equal(resolveAssetAddress('ETH'), ROBINHOOD_CONTRACTS.native)
  assert.equal(resolveAssetAddress('weth'), ROBINHOOD_CONTRACTS.weth)
  assert.equal(resolveAssetAddress('USDG'), ROBINHOOD_CONTRACTS.usdg)
  assert.equal(isAllowedExecutionTarget(WARPDEX_AGGREGATOR_ADDRESS), true)
  assert.equal(isAllowedExecutionTarget('0x000000000000000000000000000000000000dEaD'), false)

  const v3Buy = buildAggregatorTx({
    venue: 'v3',
    side: 'buy',
    ethAmountWei: 1_000_000_000_000_000n,
    tokenOut: ROBINHOOD_CONTRACTS.usdg,
    recipient: sampleWallet,
    deadlineSec: 1800000000,
  })
  assert.equal(v3Buy.to, WARPDEX_AGGREGATOR_ADDRESS)
  assert.equal(v3Buy.value, '1000000000000000')
  assert.ok(v3Buy.data.startsWith('0xaa276787'))

  const universalSell = buildAggregatorTx({
    venue: 'universal_sell',
    router: '0x6131b5fae19ea4f9d964eac0408e4408b66337b5',
    tokenIn: ROBINHOOD_CONTRACTS.usdg,
    tokenAmountIn: 1000n,
    swapCalldata: '0xdeadbeef',
    minOut: 1n,
    recipient: sampleWallet,
    deadlineSec: 1800000000,
  })
  assert.equal(universalSell.to, WARPDEX_AGGREGATOR_ADDRESS)
  assert.equal(universalSell.value, '0')
  assert.ok(universalSell.data.startsWith('0xa0c3113e'))
})

test('client quoteSwap & buildSwapTx send exact #4663 payloads and guard target whitelist', async () => {
  const seen = []
  const mockFetch = async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : null
    seen.push({ url, method: init.method, body })
    if (url.endsWith('/api/v1/swaps/quote')) {
      return new Response(
        JSON.stringify({
          chainId: 4663,
          router: '0x6131b5fae19ea4f9d964eac0408e4408b66337b5',
          aggregator: WARPDEX_AGGREGATOR_ADDRESS,
          minimumOut: '25000000',
        }),
        { status: 200 },
      )
    }
    return new Response(
      JSON.stringify({
        tx: {
          to: WARPDEX_AGGREGATOR_ADDRESS,
          value: '10000000000000000',
          data: '0x3bca83aa',
        },
      }),
      { status: 200 },
    )
  }

  const q = await quoteSwap({
    tokenIn: 'ETH',
    tokenOut: 'USDG',
    amount: '0.01',
    slippageBps: 50,
    apiUrl: 'https://warpdex.site',
    fetchImpl: mockFetch,
  })
  assert.equal(q.minimumOut, '25000000')
  assert.equal(seen[0].body.tokenIn, ROBINHOOD_CONTRACTS.native)
  assert.equal(seen[0].body.tokenOut, ROBINHOOD_CONTRACTS.usdg)

  const built = await buildSwapTx({
    tokenIn: 'ETH',
    tokenOut: 'USDG',
    amount: '0.01',
    slippageBps: 50,
    account: sampleWallet,
    apiUrl: 'https://warpdex.site',
    fetchImpl: mockFetch,
  })
  assert.equal(built.tx.to, WARPDEX_AGGREGATOR_ADDRESS)

  const badFetch = async () =>
    new Response(
      JSON.stringify({ tx: { to: '0x000000000000000000000000000000000000dEaD', value: '0', data: '0x' } }),
      { status: 200 },
    )
  await assert.rejects(
    () =>
      buildSwapTx({
        tokenIn: 'ETH',
        tokenOut: 'USDG',
        amount: '0.01',
        account: sampleWallet,
        minimumOut: '100',
        router: '0x6131b5fae19ea4f9d964eac0408e4408b66337b5',
        fetchImpl: badFetch,
      }),
    /non-whitelisted/i,
  )
})

test('MCP JSON-RPC protocol handles initialize, tools/list, tools/call, and broadcast guard', async () => {
  const initRes = await handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize' })
  assert.equal(initRes.result.serverInfo.name, 'warpdex-mcp')

  const notifRes = await handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' })
  assert.equal(notifRes, null)

  const listRes = await handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  assert.equal(listRes.result.tools.length, MCP_TOOLS.length)

  const contractsRes = await handleMcpMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'warpdex_contracts', arguments: {} },
  })
  const parsedContracts = JSON.parse(contractsRes.result.content[0].text)
  assert.equal(parsedContracts.warpdexAggregator, WARPDEX_AGGREGATOR_ADDRESS)

  const encodeRes = await handleMcpMessage({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: {
      name: 'warpdex_encode_aggregator_tx',
      arguments: {
        venue: 'pons',
        side: 'buy',
        ethAmountWei: '1000000000000000',
        curveAddress: '0x2222222222222222222222222222222222222222',
        recipient: sampleWallet,
        deadlineSec: 1800000000,
      },
    },
  })
  const encodedPayload = JSON.parse(encodeRes.result.content[0].text)
  assert.equal(encodedPayload.to, WARPDEX_AGGREGATOR_ADDRESS)
  assert.ok(encodedPayload.data.startsWith('0xb2733e80'))

  const deniedBroadcast = await handleMcpMessage({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: {
      name: 'warpdex_broadcast_tx',
      arguments: { to: WARPDEX_AGGREGATOR_ADDRESS, value: '0', data: '0xaa276787' },
    },
  })
  assert.equal(deniedBroadcast.result.isError, true)
  assert.match(deniedBroadcast.result.content[0].text, /disabled/i)
})

test('CLI commands format contracts, encode calldata, and execute bin scripts cleanly', async () => {
  const contractsCli = await runCli(['contracts', '--json'])
  assert.equal(contractsCli.exitCode, 0)
  assert.equal(JSON.parse(contractsCli.output).warpdexAggregator, WARPDEX_AGGREGATOR_ADDRESS)

  const encodedCli = await runCli([
    'encode',
    '--venue',
    'v3',
    '--side',
    'buy',
    '--eth',
    '1000000000000000',
    '--token-out',
    ROBINHOOD_CONTRACTS.usdg,
    '--recipient',
    sampleWallet,
    '--deadline',
    '1800000000',
    '--json',
  ])
  assert.equal(encodedCli.exitCode, 0)
  assert.ok(JSON.parse(encodedCli.output).data.startsWith('0xaa276787'))

  const cliStdout = execFileSync(process.execPath, [join(repoRoot, 'bin/warpdex.js'), 'contracts', '--json'], {
    encoding: 'utf8',
  })
  assert.equal(JSON.parse(cliStdout).chainId, 4663)

  const mcpStdout = execFileSync(process.execPath, [join(repoRoot, 'bin/warpdex-mcp.js')], {
    input: JSON.stringify({ jsonrpc: '2.0', id: 99, method: 'ping' }) + '\n',
    encoding: 'utf8',
  })
  assert.deepEqual(JSON.parse(mcpStdout.trim()), { jsonrpc: '2.0', id: 99, result: {} })
})

test('MCP supports 2025-03-26 negotiation, resources/prompts lists, and Streamable HTTP /mcp', async t => {
  const initV2 = await handleMcpMessage({
    jsonrpc: '2.0',
    id: 10,
    method: 'initialize',
    params: { protocolVersion: '2025-03-26' },
  })
  assert.equal(initV2.result.protocolVersion, '2025-03-26')

  const resList = await handleMcpMessage({ jsonrpc: '2.0', id: 11, method: 'resources/list' })
  assert.deepEqual(resList.result, { resources: [] })

  const promptList = await handleMcpMessage({ jsonrpc: '2.0', id: 12, method: 'prompts/list' })
  assert.deepEqual(promptList.result, { prompts: [] })

  const invokeHttp = (method, url, body = null, headers = {}) =>
    new Promise(resolve => {
      const req = new PassThrough()
      req.method = method
      req.url = url
      req.headers = headers
      let statusCode = 200
      let rawBody = ''
      const res = {
        writeHead(code) {
          statusCode = code
        },
        end(chunk = '') {
          rawBody += chunk
          resolve({ statusCode, json: rawBody ? JSON.parse(rawBody) : null })
        },
      }
      handleMcpHttpRequest(req, res)
      if (body !== null) req.write(JSON.stringify(body))
      req.end()
    })

  assert.equal(typeof createMcpHttpServer, 'function')
  const health = await invokeHttp('GET', '/health')
  assert.equal(health.statusCode, 200)
  assert.equal(health.json.ok, true)

  const rpcRes = await invokeHttp('POST', '/mcp', { jsonrpc: '2.0', id: 20, method: 'tools/list' })
  assert.equal(rpcRes.statusCode, 200)
  assert.equal(rpcRes.json.result.tools.length, MCP_TOOLS.length)

  // Security: third-party browser Origin must be rejected (CSRF protection)
  const evilOrigin = await invokeHttp('POST', '/mcp', { jsonrpc: '2.0', id: 21, method: 'tools/list' }, { origin: 'https://evil.example' })
  assert.equal(evilOrigin.statusCode, 403)

  // Security: loopback Origin is permitted cleanly
  const localOrigin = await invokeHttp('POST', '/mcp', { jsonrpc: '2.0', id: 22, method: 'ping' }, { origin: 'http://localhost:5173' })
  assert.equal(localOrigin.statusCode, 200)

  // Security: oversized JSON-RPC batch is rejected
  const hugeBatch = Array.from({ length: 25 }, (_, i) => ({ jsonrpc: '2.0', id: i + 1, method: 'ping' }))
  const batchRes = await invokeHttp('POST', '/mcp', hugeBatch)
  assert.equal(batchRes.statusCode, 400)

  // Security: HTTP broadcast requires explicit HTTP opt-in even if WARPDEX_ALLOW_BROADCAST=true
  const prevBroadcast = process.env.WARPDEX_ALLOW_BROADCAST
  process.env.WARPDEX_ALLOW_BROADCAST = 'true'
  try {
    const httpBroadcast = await invokeHttp('POST', '/mcp', {
      jsonrpc: '2.0',
      id: 23,
      method: 'tools/call',
      params: { name: 'warpdex_broadcast_tx', arguments: { to: WARPDEX_AGGREGATOR_ADDRESS, value: '0', data: '0xaa276787' } },
    })
    assert.equal(httpBroadcast.json.result.isError, true)
    assert.match(httpBroadcast.json.result.content[0].text, /HTTP live broadcast disabled/i)
  } finally {
    if (prevBroadcast === undefined) delete process.env.WARPDEX_ALLOW_BROADCAST
    else process.env.WARPDEX_ALLOW_BROADCAST = prevBroadcast
  }

  // getTokenIntel attaches safetyCheck blocking sellBlocked / 89% traps
  const mockTrapFetch = async () =>
    new Response(
      JSON.stringify({
        hasBytecode: true,
        tax: { buyTaxPct: 0, sellTaxPct: 89, paused: false, tradingClosed: false, sellBlocked: true, riskLevel: 'HIGH_RISK' },
        score: { score: 25, grade: 'F' },
      }),
      { status: 200 },
    )
  const trapIntel = await getTokenIntel({
    tokenAddress: '0x98fad7eda7832e1f43416545e7e6dd0100284498',
    apiUrl: 'https://warpdex.site',
    fetchImpl: mockTrapFetch,
  })
  assert.equal(trapIntel.safetyCheck.safeToTrade, false)
  assert.equal(trapIntel.safetyCheck.sellBlocked, true)
  assert.equal(trapIntel.safetyCheck.highTax, true)

  const midTrapFetch = async () =>
    new Response(
      JSON.stringify({
        hasBytecode: true,
        tax: { buyTaxPct: 11, sellTaxPct: 11, paused: false, tradingClosed: false, sellBlocked: false, riskLevel: 'WARN' },
        score: { score: 24, grade: 'F' },
      }),
      { status: 200 },
    )
  const combinedTaxIntel = await getTokenIntel({
    tokenAddress: '0x98fad7eda7832e1f43416545e7e6dd0100284498',
    apiUrl: 'https://warpdex.site',
    fetchImpl: midTrapFetch,
  })
  assert.equal(combinedTaxIntel.safetyCheck.safeToTrade, false)
  assert.equal(combinedTaxIntel.safetyCheck.highTax, true)

  // getSmartWallets + MCP warpdex_smart_wallets validates address & focus query params
  const seenUrls = []
  const smartFetch = async url => {
    seenUrls.push(url)
    return new Response(
      JSON.stringify({ blockNumber: 123, traders: [{ address: sampleWallet, walletKind: 'EOA' }], devs: [] }),
      { status: 200 },
    )
  }
  const smartRes = await getSmartWallets({
    focus: 'copy',
    address: sampleWallet,
    apiUrl: 'https://warpdex.site',
    fetchImpl: smartFetch,
  })
  assert.equal(smartRes.traders[0].walletKind, 'EOA')
  assert.match(seenUrls[0], /\/api\/v1\/agent\/smart-wallets\?focus=copy&search=0xa7b5/i)
  await assert.rejects(() => getSmartWallets({ address: 'invalid-addr', fetchImpl: smartFetch }), /Invalid address/i)

  const mcpSmart = await handleMcpMessage(
    {
      jsonrpc: '2.0',
      id: 24,
      method: 'tools/call',
      params: { name: 'warpdex_smart_wallets', arguments: { focus: 'dev' } },
    },
    { apiUrl: 'https://warpdex.site', fetchImpl: smartFetch },
  )
  assert.equal(mcpSmart.result.isError, undefined)
  assert.match(seenUrls[1], /focus=dev/)
})
