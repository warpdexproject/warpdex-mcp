import {
  broadcastAggregatorTx,
  buildSwapTx,
  checkBalances,
  getContractsOverview,
  getSmartWallets,
  getTokenIntel,
  quoteSwap,
  searchTokens,
} from './client.js'
import { buildAggregatorTx } from './core.js'

export function parseCliArgs(argv) {
  const positionals = []
  const flags = {}
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (!token.startsWith('--')) {
      positionals.push(token)
      continue
    }
    const eq = token.indexOf('=')
    if (eq !== -1) {
      flags[token.slice(2, eq)] = token.slice(eq + 1)
      continue
    }
    const key = token.slice(2)
    const next = argv[i + 1]
    if (next !== undefined && !next.startsWith('--')) {
      flags[key] = next
      i++
    } else {
      flags[key] = true
    }
  }
  return { command: positionals[0] || 'help', positionals: positionals.slice(1), flags }
}

export const CLI_HELP = `WarpDEX CLI — Non-Custodial Robinhood Mainnet (#4663) Aggregator Toolkit

Usage:
  warpdex contracts
  warpdex balance <address> [token]
  warpdex search <query> [--limit 20]
  warpdex intel <tokenAddress> [--curve 0x...]
  warpdex smart-wallets [0x...] [--focus all|copy|dev]
  warpdex quote --in ETH --out USDG --amount 0.01 [--slippage 50]
  warpdex build --in ETH --out USDG --amount 0.01 --account 0x... [--slippage 50]
  warpdex encode --venue v3 --side buy --eth 1000000000000000 --token-out 0x... --recipient 0x...
  warpdex swap --in ETH --out USDG --amount 0.01 --account 0x... --execute

Environment Variables:
  WARPDEX_API_URL      Custom backend base URL (default: https://warpdex.site)
  ROBINHOOD_RPC_URL    Custom #4663 JSON-RPC URL (default: https://rpc.mainnet.chain.robinhood.com)
  WARPDEX_PRIVATE_KEY  Local signer private key used ONLY in RAM when --execute is specified

Global Flags:
  --api-url <url>      Override WARPDEX_API_URL
  --rpc-url <url>      Override ROBINHOOD_RPC_URL
  --json               Print compact JSON
  --help               Show this help text
`

export async function runCli(argv, deps = {}) {
  const { command, positionals, flags } = parseCliArgs(argv)
  if (flags.help || command === 'help') {
    return { exitCode: 0, output: CLI_HELP }
  }

  const apiUrl = typeof flags['api-url'] === 'string' ? flags['api-url'] : undefined
  const rpcUrl = typeof flags['rpc-url'] === 'string' ? flags['rpc-url'] : undefined
  const fetchImpl = deps.fetchImpl || fetch
  const format = obj => JSON.stringify(obj, null, flags.json ? 0 : 2)

  switch (command) {
    case 'contracts':
      return { exitCode: 0, output: format(getContractsOverview()) }

    case 'balance': {
      const address = positionals[0] || flags.address
      const token = positionals[1] || flags.token
      const res = await (deps.checkBalances || checkBalances)({ address, token, rpcUrl })
      return { exitCode: 0, output: format(res) }
    }

    case 'search': {
      const query = positionals.join(' ') || (typeof flags.query === 'string' ? flags.query : '')
      const res = await searchTokens({ query, limit: flags.limit, apiUrl, fetchImpl })
      return { exitCode: 0, output: format(res) }
    }

    case 'intel': {
      const tokenAddress = positionals[0] || flags.token
      const res = await getTokenIntel({ tokenAddress, curveAddress: flags.curve, apiUrl, fetchImpl })
      return { exitCode: 0, output: format(res) }
    }

    case 'smart-wallets': {
      const address = positionals[0] || flags.address
      const focus = typeof flags.focus === 'string' ? flags.focus : 'all'
      const res = await getSmartWallets({ focus, address, apiUrl, fetchImpl })
      return { exitCode: 0, output: format(res) }
    }

    case 'quote': {
      const res = await quoteSwap({
        tokenIn: flags.in,
        tokenOut: flags.out,
        token: flags.token,
        side: flags.side,
        amount: flags.amount,
        slippageBps: flags.slippage ?? 50,
        source: flags.source ?? 'all',
        apiUrl,
        fetchImpl,
      })
      return { exitCode: 0, output: format(res) }
    }

    case 'build':
    case 'swap': {
      const built = await buildSwapTx({
        tokenIn: flags.in,
        tokenOut: flags.out,
        token: flags.token,
        side: flags.side,
        amount: flags.amount,
        slippageBps: flags.slippage ?? 50,
        source: flags.source ?? 'all',
        account: flags.account,
        minimumOut: flags['min-out'],
        router: flags.router,
        apiUrl,
        fetchImpl,
      })
      if (command === 'swap' && flags.execute) {
        const txPayload = built.tx || built
        const receipt = await (deps.broadcastAggregatorTx || broadcastAggregatorTx)({ tx: txPayload, rpcUrl })
        return { exitCode: 0, output: format({ built, broadcast: receipt }) }
      }
      return { exitCode: 0, output: format(built) }
    }

    case 'encode': {
      const encoded = buildAggregatorTx({
        venue: flags.venue,
        side: flags.side || 'buy',
        ethAmountWei: flags.eth || '0',
        tokenIn: flags['token-in'],
        tokenOut: flags['token-out'],
        tokenAmountIn: flags['token-amount'] || '0',
        curveAddress: flags.curve,
        router: flags.router,
        poolFee: flags['pool-fee'] ? Number(flags['pool-fee']) : 3000,
        minOut: flags['min-out'] || '0',
        swapCalldata: flags.calldata || '0x',
        feeOnOutput: Boolean(flags['fee-on-output']),
        recipient: flags.recipient,
        deadlineSec: flags.deadline ? Number(flags.deadline) : undefined,
      })
      return { exitCode: 0, output: format(encoded) }
    }

    default:
      throw new Error(`Unknown command '${command}'. Run 'warpdex --help' for usage.`)
  }
}
