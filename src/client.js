import { createPublicClient, createWalletClient, defineChain, formatEther, formatUnits, http, parseAbi } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import {
  DEFAULT_API_URL,
  DEFAULT_EXPLORER_URL,
  DEFAULT_RPC_URL,
  PROTOCOL_FEE_BPS,
  ROBINHOOD_CHAIN_ID,
  ROBINHOOD_CONTRACTS,
  WARPDEX_AGGREGATOR_ADDRESS,
  assertEvmAddress,
  isAllowedExecutionTarget,
  resolveAssetAddress,
} from './core.js'

const ERC20_READ_ABI = parseAbi([
  'function balanceOf(address owner) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
])

function normalizeHttpUrl(rawUrl, label) {
  const parsed = new URL(String(rawUrl || '').trim())
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Invalid ${label}: only http/https endpoints are allowed.`)
  }
  return parsed.toString().replace(/\/+$/, '')
}

export function getApiUrl(override) {
  return normalizeHttpUrl(override || process.env.WARPDEX_API_URL || DEFAULT_API_URL, 'WARPDEX_API_URL')
}

export function getRpcUrl(override) {
  return normalizeHttpUrl(override || process.env.ROBINHOOD_RPC_URL || DEFAULT_RPC_URL, 'ROBINHOOD_RPC_URL')
}

export function createRobinhoodChain(rpcUrl = getRpcUrl()) {
  return defineChain({
    id: ROBINHOOD_CHAIN_ID,
    name: 'Robinhood Mainnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
    blockExplorers: { default: { name: 'Robinhood Etherscan', url: DEFAULT_EXPLORER_URL } },
  })
}

async function requestJson(url, options = {}, fetchImpl = fetch) {
  const res = await fetchImpl(url, {
    ...options,
    signal: options.signal || AbortSignal.timeout(12000),
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      ...options.headers,
    },
  })
  const text = await res.text()
  let parsed = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = { raw: text }
  }
  if (!res.ok) {
    const msg =
      (typeof parsed?.error === 'object' ? parsed.error?.message || parsed.error?.code : parsed?.error) ||
      parsed?.message ||
      `HTTP ${res.status}`
    throw new Error(`WarpDEX API error (${res.status}): ${msg}`)
  }
  return parsed
}

export function getContractsOverview() {
  return {
    chainId: ROBINHOOD_CHAIN_ID,
    network: 'Robinhood Mainnet',
    rpcUrl: DEFAULT_RPC_URL,
    explorerUrl: DEFAULT_EXPLORER_URL,
    protocolFeeBps: PROTOCOL_FEE_BPS,
    warpdexAggregator: WARPDEX_AGGREGATOR_ADDRESS,
    contracts: ROBINHOOD_CONTRACTS,
  }
}

export async function searchTokens({ query = '', limit = 20, apiUrl, fetchImpl = fetch } = {}) {
  const url = new URL('/api/v1/markets/tokens', getApiUrl(apiUrl))
  if (query) url.searchParams.set('search', String(query).trim())
  if (limit) url.searchParams.set('limit', String(Math.max(1, Math.min(100, Number(limit) || 20))))
  return await requestJson(url.toString(), { method: 'GET' }, fetchImpl)
}

export async function getTokenIntel({ tokenAddress, curveAddress, apiUrl, fetchImpl = fetch }) {
  const token = assertEvmAddress(tokenAddress, 'tokenAddress')
  const url = new URL(`/api/v1/agent/tokens/${token}/intel`, getApiUrl(apiUrl))
  if (curveAddress) url.searchParams.set('curve', assertEvmAddress(curveAddress, 'curveAddress'))
  const intel = await requestJson(url.toString(), { method: 'GET' }, fetchImpl)
  if (intel && typeof intel === 'object') {
    const tax = intel.tax || {}
    const buyTaxPct = Number(tax.buyTaxPct) || 0
    const sellTaxPct = Number(tax.sellTaxPct) || 0
    const maxTaxPct = Math.max(buyTaxPct, sellTaxPct)
    const sellBlocked = Boolean(tax.sellBlocked)
    const paused = Boolean(tax.paused || tax.tradingClosed)
    const highTax = maxTaxPct > 15 || buyTaxPct + sellTaxPct > 20 || tax.riskLevel === 'HIGH_RISK'
    return {
      ...intel,
      safetyCheck: {
        safeToTrade: Boolean(intel.hasBytecode) && !paused && !sellBlocked && !highTax,
        sellBlocked,
        paused,
        highTax,
        maxTaxPct,
      },
    }
  }
  return intel
}

export async function getSmartWallets({ focus = 'all', address, apiUrl, fetchImpl = fetch } = {}) {
  const cleanFocus = focus === 'copy' || focus === 'dev' ? focus : 'all'
  const url = new URL('/api/v1/agent/smart-wallets', getApiUrl(apiUrl))
  url.searchParams.set('focus', cleanFocus)
  if (address) {
    url.searchParams.set('search', assertEvmAddress(address, 'address'))
  }
  return await requestJson(url.toString(), { method: 'GET' }, fetchImpl)
}

export async function quoteSwap({
  tokenIn,
  tokenOut,
  token,
  side,
  amount,
  slippageBps = 50,
  source = 'all',
  apiUrl,
  fetchImpl = fetch,
}) {
  const slip = Number(slippageBps)
  if (!Number.isInteger(slip) || slip < 1 || slip > 500) {
    throw new Error('slippageBps must be an integer between 1 and 500 (0.01% to 5.00%).')
  }
  if (amount === undefined || amount === null || !/^\d{1,78}(\.\d{1,18})?$/.test(String(amount).trim())) {
    throw new Error('amount must be a positive decimal string, e.g. "0.01".')
  }

  const body =
    tokenIn && tokenOut
      ? {
          tokenIn: resolveAssetAddress(tokenIn),
          tokenOut: resolveAssetAddress(tokenOut),
          amount: String(amount).trim(),
          slippageBps: slip,
          source,
        }
      : {
          token: resolveAssetAddress(token),
          side: side === 'sell' ? 'sell' : 'buy',
          amount: String(amount).trim(),
          slippageBps: slip,
          source,
        }

  return await requestJson(
    `${getApiUrl(apiUrl)}/api/v1/swaps/quote`,
    { method: 'POST', body: JSON.stringify(body) },
    fetchImpl,
  )
}

export async function buildSwapTx({
  tokenIn,
  tokenOut,
  token,
  side,
  amount,
  slippageBps = 50,
  source = 'all',
  account,
  minimumOut,
  router,
  apiUrl,
  fetchImpl = fetch,
}) {
  const resolvedAccount = assertEvmAddress(account, 'account')
  let resolvedMinOut = minimumOut
  let resolvedRouter = router

  if (!resolvedMinOut || !resolvedRouter) {
    const quoted = await quoteSwap({ tokenIn, tokenOut, token, side, amount, slippageBps, source, apiUrl, fetchImpl })
    resolvedMinOut = resolvedMinOut || quoted.minimumOut
    resolvedRouter = resolvedRouter || quoted.router
  }

  const body =
    tokenIn && tokenOut
      ? {
          tokenIn: resolveAssetAddress(tokenIn),
          tokenOut: resolveAssetAddress(tokenOut),
          amount: String(amount).trim(),
          slippageBps: Number(slippageBps),
          source,
          account: resolvedAccount,
          minimumOut: String(resolvedMinOut),
          router: assertEvmAddress(resolvedRouter, 'router'),
        }
      : {
          token: resolveAssetAddress(token),
          side: side === 'sell' ? 'sell' : 'buy',
          amount: String(amount).trim(),
          slippageBps: Number(slippageBps),
          source,
          account: resolvedAccount,
          minimumOut: String(resolvedMinOut),
          router: assertEvmAddress(resolvedRouter, 'router'),
        }

  const built = await requestJson(
    `${getApiUrl(apiUrl)}/api/v1/swaps/build`,
    { method: 'POST', body: JSON.stringify(body) },
    fetchImpl,
  )
  const targetTo = built?.tx?.to || built?.to
  if (targetTo && !isAllowedExecutionTarget(targetTo)) {
    throw new Error(`Refusing non-whitelisted transaction target: ${targetTo}`)
  }
  return built
}

export async function quoteAgentRoute({
  tokenAddress,
  side = 'buy',
  amount,
  routeMode = 'auto',
  slippageBps = 100,
  account,
  curveAddress,
  simulateOnly = false,
  apiUrl,
  fetchImpl = fetch,
}) {
  const payload = {
    tokenAddress: assertEvmAddress(tokenAddress, 'tokenAddress'),
    side: side === 'sell' ? 'sell' : 'buy',
    amount: String(amount).trim(),
    routeMode,
    slippageBps: Number(slippageBps),
    simulateOnly: Boolean(simulateOnly),
    ...(account ? { account: assertEvmAddress(account, 'account') } : {}),
    ...(curveAddress ? { curveAddress: assertEvmAddress(curveAddress, 'curveAddress') } : {}),
  }
  return await requestJson(
    `${getApiUrl(apiUrl)}/api/v1/agent/quote-route`,
    { method: 'POST', body: JSON.stringify(payload) },
    fetchImpl,
  )
}

export async function checkBalances({ address, token, rpcUrl }) {
  const account = assertEvmAddress(address, 'address')
  const url = getRpcUrl(rpcUrl)
  const client = createPublicClient({
    chain: createRobinhoodChain(url),
    transport: http(url, { timeout: 10000, retryCount: 0 }),
  })
  const ethWei = await client.getBalance({ address: account })
  const out = {
    chainId: ROBINHOOD_CHAIN_ID,
    address: account,
    ethWei: ethWei.toString(),
    ethFormatted: formatEther(ethWei),
  }

  if (token) {
    const tokenAddr = resolveAssetAddress(token)
    if (tokenAddr !== ROBINHOOD_CONTRACTS.native) {
      const [bal, dec, sym] = await Promise.all([
        client.readContract({ address: tokenAddr, abi: ERC20_READ_ABI, functionName: 'balanceOf', args: [account] }),
        client.readContract({ address: tokenAddr, abi: ERC20_READ_ABI, functionName: 'decimals' }).catch(() => 18),
        client.readContract({ address: tokenAddr, abi: ERC20_READ_ABI, functionName: 'symbol' }).catch(() => 'ERC20'),
      ])
      out.token = {
        address: tokenAddr,
        symbol: sym,
        decimals: Number(dec),
        balanceRaw: bal.toString(),
        balanceFormatted: formatUnits(bal, Number(dec)),
      }
    }
  }

  return out
}

export async function broadcastAggregatorTx({ tx, privateKey, rpcUrl, waitReceipt = true }) {
  if (!tx || !tx.to || !tx.data) throw new Error('Transaction payload { to, value, data } is required.')
  const to = assertEvmAddress(tx.to, 'tx.to')
  if (!isAllowedExecutionTarget(to)) {
    throw new Error(`Refusing broadcast: ${to} is not WarpdexAggregator or an approved router.`)
  }
  if (!/^0x[0-9a-fA-F]+$/.test(String(tx.data))) {
    throw new Error('Invalid tx.data calldata.')
  }

  const rawKey = String(privateKey || process.env.WARPDEX_PRIVATE_KEY || '').trim()
  if (!rawKey) {
    throw new Error('Missing signer key. Set WARPDEX_PRIVATE_KEY in your local environment.')
  }
  const normalizedKey = rawKey.startsWith('0x') ? rawKey : `0x${rawKey}`
  if (!/^0x[0-9a-fA-F]{64}$/.test(normalizedKey)) {
    throw new Error('Invalid private key format.')
  }

  const account = privateKeyToAccount(normalizedKey)
  const url = getRpcUrl(rpcUrl)
  const chain = createRobinhoodChain(url)
  const publicClient = createPublicClient({ chain, transport: http(url, { timeout: 10000, retryCount: 0 }) })
  const walletClient = createWalletClient({ account, chain, transport: http(url, { timeout: 15000, retryCount: 0 }) })

  const val = BigInt(tx.value ?? '0')
  const bal = await publicClient.getBalance({ address: account.address })
  if (bal <= val) {
    throw new Error(`Insufficient ETH on ${account.address} to cover value + gas.`)
  }

  const txHash = await walletClient.sendTransaction({
    account,
    chain,
    to,
    value: val,
    data: tx.data,
  })
  if (waitReceipt && typeof publicClient.waitForTransactionReceipt === 'function') {
    const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash, timeout: 45_000 })
    if (receipt.status !== 'success') {
      throw new Error(`Broadcast transaction reverted on-chain (${txHash.slice(0, 10)}...).`)
    }
  }
  return {
    chainId: ROBINHOOD_CHAIN_ID,
    from: account.address,
    to,
    txHash,
    explorerUrl: `${DEFAULT_EXPLORER_URL}/tx/${txHash}`,
  }
}
