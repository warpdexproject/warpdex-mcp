import * as client from './client.js'
import { buildAggregatorTx } from './core.js'

export const MCP_PROTOCOL_VERSION = '2024-11-05'

export const MCP_TOOLS = [
  {
    name: 'warpdex_contracts',
    description:
      'Get verified Robinhood Mainnet (#4663) contract addresses, WarpdexAggregator (0xfD17b82C7896329De26617eC1593c05721d14513), and default 0.20% fee configuration.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'warpdex_search_tokens',
    description: 'Search tokens and tokenized stocks trading on Robinhood Mainnet (#4663) via WarpDEX market index.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Ticker, token name, or 0x address prefix.' },
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'warpdex_token_intel',
    description:
      'Fetch on-chain security, honeypot/sellBlocked/execution-tax (>15% single / >20% combined trap) probe, liquidity, and scoring intelligence for a #4663 token.',
    inputSchema: {
      type: 'object',
      required: ['tokenAddress'],
      properties: {
        tokenAddress: { type: 'string', description: 'Token contract address (0x...)' },
        curveAddress: { type: 'string', description: 'Optional Pons curve contract address (0x...)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'warpdex_smart_wallets',
    description:
      'Analyze profitable Robinhood Mainnet (#4663) & Pons creator/copy-trader wallets (with EOA vs Contract check, win rate, realized PnL, and launch history).',
    inputSchema: {
      type: 'object',
      properties: {
        focus: { type: 'string', enum: ['all', 'copy', 'dev'], default: 'all' },
        address: { type: 'string', description: 'Optional specific wallet address (0x...) to inspect on demand.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'warpdex_quote_swap',
    description:
      'Fetch live multi-DEX aggregator quote on Robinhood Mainnet (#4663) with atomic 0.20% WarpdexAggregator fee accounting.',
    inputSchema: {
      type: 'object',
      required: ['amount'],
      properties: {
        tokenIn: { type: 'string', description: 'Input asset (ETH, WETH, USDG, or 0x address)' },
        tokenOut: { type: 'string', description: 'Output asset (ETH, WETH, USDG, or 0x address)' },
        token: { type: 'string', description: 'Alternative single-token target address when using side=buy|sell' },
        side: { type: 'string', enum: ['buy', 'sell'] },
        amount: { type: 'string', description: 'Human-readable input amount, e.g. "0.01"' },
        slippageBps: { type: 'integer', minimum: 1, maximum: 500, default: 50 },
        source: { type: 'string', description: 'Optional DEX source filter (defaults to all)', default: 'all' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'warpdex_build_swap_tx',
    description:
      'Build unsigned EVM transaction payload { to, data, value } routing via WarpdexAggregator from WarpDEX swap builder.',
    inputSchema: {
      type: 'object',
      required: ['amount', 'account'],
      properties: {
        tokenIn: { type: 'string', description: 'Input asset (ETH, WETH, USDG, or 0x address)' },
        tokenOut: { type: 'string', description: 'Output asset (ETH, WETH, USDG, or 0x address)' },
        token: { type: 'string', description: 'Alternative single-token target address when using side=buy|sell' },
        side: { type: 'string', enum: ['buy', 'sell'] },
        amount: { type: 'string', description: 'Human-readable input amount, e.g. "0.01"' },
        account: { type: 'string', description: 'Sender & recipient EVM wallet address (0x...)' },
        slippageBps: { type: 'integer', minimum: 1, maximum: 500, default: 50 },
        minimumOut: { type: 'string', description: 'Optional minimumOut from quote (auto-quoted if omitted)' },
        router: { type: 'string', description: 'Optional router from quote (auto-quoted if omitted)' },
        source: { type: 'string', default: 'all' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'warpdex_quote_agent_route',
    description: 'Build a Pons Curve, Uniswap V3, or MetaRouter snipe/trade route via /api/v1/agent/quote-route.',
    inputSchema: {
      type: 'object',
      required: ['tokenAddress', 'amount'],
      properties: {
        tokenAddress: { type: 'string' },
        side: { type: 'string', enum: ['buy', 'sell'], default: 'buy' },
        amount: { type: 'string' },
        routeMode: { type: 'string', enum: ['auto', 'meta_router', 'pons_curve', 'direct_v3'], default: 'auto' },
        slippageBps: { type: 'integer', minimum: 1, maximum: 2500, default: 100 },
        account: { type: 'string' },
        curveAddress: { type: 'string' },
        simulateOnly: { type: 'boolean', default: true },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'warpdex_encode_aggregator_tx',
    description:
      'Encode deterministic offline calldata targeting verified #4663 WarpdexAggregator (pons, v3, universal_eth, universal_sell, universal_token).',
    inputSchema: {
      type: 'object',
      required: ['venue', 'recipient'],
      properties: {
        venue: { type: 'string', enum: ['pons', 'v3', 'universal_eth', 'universal_sell', 'universal_token'] },
        side: { type: 'string', enum: ['buy', 'sell'], default: 'buy' },
        ethAmountWei: { type: 'string', default: '0' },
        tokenIn: { type: 'string' },
        tokenOut: { type: 'string' },
        tokenAmountIn: { type: 'string', default: '0' },
        curveAddress: { type: 'string' },
        router: { type: 'string' },
        poolFee: { type: 'integer', default: 3000 },
        minOut: { type: 'string', default: '0' },
        swapCalldata: { type: 'string', default: '0x' },
        feeOnOutput: { type: 'boolean', default: false },
        recipient: { type: 'string' },
        deadlineSec: { type: 'integer' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'warpdex_check_balance',
    description: 'Read live native ETH and optional ERC20 balance on Robinhood Mainnet (#4663).',
    inputSchema: {
      type: 'object',
      required: ['address'],
      properties: {
        address: { type: 'string', description: 'Wallet address (0x...)' },
        token: { type: 'string', description: 'Optional token symbol (WETH/USDG) or 0x address' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'warpdex_broadcast_tx',
    description:
      'Sign and broadcast an aggregator transaction locally using WARPDEX_PRIVATE_KEY from local process environment. Requires WARPDEX_ALLOW_BROADCAST=true.',
    inputSchema: {
      type: 'object',
      required: ['to', 'data'],
      properties: {
        to: { type: 'string' },
        value: { type: 'string', default: '0' },
        data: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
]

export async function executeTool(name, args = {}, deps = {}) {
  const apiUrl = deps.apiUrl
  const rpcUrl = deps.rpcUrl
  const fetchImpl = deps.fetchImpl || fetch

  switch (name) {
    case 'warpdex_contracts':
      return client.getContractsOverview()
    case 'warpdex_search_tokens':
      return await client.searchTokens({ ...args, apiUrl, fetchImpl })
    case 'warpdex_token_intel':
      return await client.getTokenIntel({ ...args, apiUrl, fetchImpl })
    case 'warpdex_smart_wallets':
      return await client.getSmartWallets({ ...args, apiUrl, fetchImpl })
    case 'warpdex_quote_swap':
      return await client.quoteSwap({ ...args, apiUrl, fetchImpl })
    case 'warpdex_build_swap_tx':
      return await client.buildSwapTx({ ...args, apiUrl, fetchImpl })
    case 'warpdex_quote_agent_route':
      return await client.quoteAgentRoute({ ...args, apiUrl, fetchImpl })
    case 'warpdex_encode_aggregator_tx':
      return buildAggregatorTx({
        ...args,
        ethAmountWei: args.ethAmountWei ?? '0',
        tokenAmountIn: args.tokenAmountIn ?? '0',
        minOut: args.minOut ?? '0',
      })
    case 'warpdex_check_balance':
      return await (deps.checkBalances || client.checkBalances)({ ...args, rpcUrl })
    case 'warpdex_broadcast_tx': {
      if (process.env.WARPDEX_ALLOW_BROADCAST !== 'true') {
        throw new Error('Live broadcast disabled. Set WARPDEX_ALLOW_BROADCAST=true and WARPDEX_PRIVATE_KEY in local env to enable.')
      }
      if (deps.httpTransport && process.env.WARPDEX_MCP_ALLOW_HTTP_BROADCAST !== 'true') {
        throw new Error('HTTP live broadcast disabled by default. Set WARPDEX_MCP_ALLOW_HTTP_BROADCAST=true and WARPDEX_MCP_TOKEN to allow over HTTP.')
      }
      return await (deps.broadcastAggregatorTx || client.broadcastAggregatorTx)({
        tx: { to: args.to, value: args.value ?? '0', data: args.data },
        rpcUrl,
      })
    }
    default:
      throw new Error(`Unknown tool: ${String(name)}`)
  }
}

export async function handleMcpMessage(msg, deps = {}) {
  if (!msg || typeof msg !== 'object') {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }
  }

  const { id, method, params } = msg
  const isNotification = id === undefined || id === null

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return null
  }

  try {
    if (method === 'initialize') {
      const requestedVersion = params?.protocolVersion
      const negotiated = ['2025-03-26', '2024-11-05'].includes(requestedVersion)
        ? requestedVersion
        : MCP_PROTOCOL_VERSION
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: negotiated,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'warpdex-mcp', version: '1.0.1' },
        },
      }
    }

    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} }
    }

    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } }
    }

    if (method === 'resources/list') {
      return { jsonrpc: '2.0', id, result: { resources: [] } }
    }

    if (method === 'prompts/list') {
      return { jsonrpc: '2.0', id, result: { prompts: [] } }
    }

    if (method === 'tools/call') {
      const toolName = params?.name
      const toolArgs = params?.arguments && typeof params.arguments === 'object' ? params.arguments : {}
      try {
        const result = await executeTool(toolName, toolArgs, deps)
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          },
        }
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: err?.message || String(err) }],
          },
        }
      }
    }

    if (isNotification) return null
    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${String(method)}` } }
  } catch (err) {
    if (isNotification) return null
    return { jsonrpc: '2.0', id, error: { code: -32603, message: err?.message || 'Internal error' } }
  }
}
