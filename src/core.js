// Verified Robinhood Mainnet (Chain ID 4663) addresses & deterministic WarpdexAggregator calldata builders.

export const ROBINHOOD_CHAIN_ID = 4663
export const DEFAULT_RPC_URL = 'https://rpc.mainnet.chain.robinhood.com'
export const DEFAULT_EXPLORER_URL = 'https://robin.etherscan.io'
export const DEFAULT_API_URL = 'https://warpdex.site'
export const WARPDEX_AGGREGATOR_ADDRESS = '0xfd17b82c7896329de26617ec1593c05721d14513'
export const PROTOCOL_FEE_BPS = 20

export const ROBINHOOD_CONTRACTS = Object.freeze({
  native: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
  weth: '0x0bd7d308f8e1639fab988df18a8011f41eacad73',
  usdg: '0x5fc5360d0400a0fd4f2af552add042d716f1d168',
  v3Router02: '0xcaf681a66d020601342297493863e78c959e5cb2',
  universalRouter: '0x8876789976decbfcbbbe364623c63652db8c0904',
  v3Factory: '0x1f7d7550b1b028f7571e69a784071f0205fd2efa',
  v4PoolManager: '0x8366a39cc670b4001a1121b8f6a443a643e40951',
  ponsFactory: '0x7ed598bcef8bd9edd8c97a195c6d13f40801ec7e',
  ponsRouter: '0xe33e9e479df8802cb0866d5d05258bec4cf62948',
  ponsV2Hook: '0xe5e702641ea86f4ae6cc3cdaed2b886f976be044',
  warpdexAggregator: WARPDEX_AGGREGATOR_ADDRESS,
})

export const ALLOWED_EXECUTION_TARGETS = new Set([
  WARPDEX_AGGREGATOR_ADDRESS,
  '0x6131b5fae19ea4f9d964eac0408e4408b66337b5',
  '0x6868d319c8c9a78f7d39dc3602c5c917315132d7',
])

export function isAllowedExecutionTarget(address) {
  if (typeof address !== 'string') return false
  return ALLOWED_EXECUTION_TARGETS.has(address.trim().toLowerCase())
}

export function resolveAssetAddress(input) {
  if (typeof input !== 'string') throw new Error('Token address or symbol is required.')
  const trimmed = input.trim()
  const upper = trimmed.toUpperCase()
  if (upper === 'ETH' || upper === 'NATIVE') return ROBINHOOD_CONTRACTS.native
  if (upper === 'WETH') return ROBINHOOD_CONTRACTS.weth
  if (upper === 'USDG') return ROBINHOOD_CONTRACTS.usdg
  if (/^0x[0-9a-fA-F]{40}$/.test(trimmed)) return trimmed.toLowerCase()
  throw new Error(`Invalid asset '${input}'. Use ETH, WETH, USDG, or a 0x token address.`)
}

export function assertEvmAddress(address, label = 'address') {
  if (typeof address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(address.trim())) {
    throw new Error(`Invalid ${label}: expected 20-byte 0x EVM address.`)
  }
  return address.trim().toLowerCase()
}

const pad32 = hex => assertEvmAddress(hex).slice(2).padStart(64, '0')
const wordUint = value => BigInt(value).toString(16).padStart(64, '0')

function encodeBytesTail(bytesHex) {
  const clean = String(bytesHex || '0x').replace(/^0x/i, '').toLowerCase()
  if (clean.length % 2 !== 0 || (clean.length > 0 && !/^[0-9a-f]+$/.test(clean))) {
    throw new Error('Invalid hex bytes payload.')
  }
  const byteLen = clean.length / 2
  const paddedWordsLen = Math.ceil(byteLen / 32) * 64
  return wordUint(byteLen) + clean.padEnd(paddedWordsLen, '0')
}

export function encodeAggregatorBuyPons({ curveAddress, minTokensOut = 0n, recipient, deadlineSec }) {
  return '0xb2733e80' + pad32(curveAddress) + wordUint(minTokensOut) + pad32(recipient) + wordUint(deadlineSec)
}

export function encodeAggregatorSellPons({ curveAddress, tokenIn, tokenAmountIn, minEthOut = 0n, recipient, deadlineSec }) {
  return (
    '0x39f226d3' +
    pad32(curveAddress) +
    pad32(tokenIn) +
    wordUint(tokenAmountIn) +
    wordUint(minEthOut) +
    pad32(recipient) +
    wordUint(deadlineSec)
  )
}

export function encodeAggregatorBuyV3({ router = ROBINHOOD_CONTRACTS.v3Router02, tokenOut, poolFee = 3000, amountOutMinimum = 0n, recipient, deadlineSec }) {
  return (
    '0xaa276787' +
    pad32(router) +
    pad32(tokenOut) +
    wordUint(poolFee) +
    wordUint(amountOutMinimum) +
    pad32(recipient) +
    wordUint(deadlineSec)
  )
}

export function encodeAggregatorSellV3({ router = ROBINHOOD_CONTRACTS.v3Router02, tokenIn, poolFee = 3000, tokenAmountIn, minEthOut = 0n, recipient, deadlineSec }) {
  return (
    '0xa569f52c' +
    pad32(router) +
    pad32(tokenIn) +
    wordUint(poolFee) +
    wordUint(tokenAmountIn) +
    wordUint(minEthOut) +
    pad32(recipient) +
    wordUint(deadlineSec)
  )
}

export function encodeAggregatorExecuteEthSwap({ router, targetToken, swapCalldata, deadlineSec }) {
  return (
    '0x3bca83aa' +
    pad32(router) +
    pad32(targetToken) +
    wordUint(0x80) +
    wordUint(deadlineSec) +
    encodeBytesTail(swapCalldata)
  )
}

export function encodeAggregatorExecuteTokenSell({
  router,
  tokenIn,
  tokenAmountIn,
  swapCalldata,
  minEthOut = 0n,
  recipient,
  deadlineSec,
}) {
  return (
    '0xa0c3113e' +
    pad32(router) +
    pad32(tokenIn) +
    wordUint(tokenAmountIn) +
    wordUint(0xe0) +
    wordUint(minEthOut) +
    pad32(recipient) +
    wordUint(deadlineSec) +
    encodeBytesTail(swapCalldata)
  )
}

export function encodeAggregatorExecuteTokenSwap({
  router,
  tokenIn,
  tokenOut,
  tokenAmountIn,
  swapCalldata,
  minAmountOut = 0n,
  recipient,
  feeOnOutput = false,
  deadlineSec,
}) {
  return (
    '0x269ad282' +
    pad32(router) +
    pad32(tokenIn) +
    pad32(tokenOut) +
    wordUint(tokenAmountIn) +
    wordUint(0x120) +
    wordUint(minAmountOut) +
    pad32(recipient) +
    wordUint(feeOnOutput ? 1 : 0) +
    wordUint(deadlineSec) +
    encodeBytesTail(swapCalldata)
  )
}

export function buildAggregatorTx({
  venue,
  side = 'buy',
  ethAmountWei = 0n,
  tokenIn,
  tokenOut,
  tokenAmountIn = 0n,
  curveAddress,
  router = ROBINHOOD_CONTRACTS.v3Router02,
  poolFee = 3000,
  minOut = 0n,
  swapCalldata = '0x',
  feeOnOutput = false,
  recipient,
  deadlineSec = Math.floor(Date.now() / 1000) + 180,
}) {
  const to = WARPDEX_AGGREGATOR_ADDRESS
  if (venue === 'pons') {
    const data =
      side === 'sell'
        ? encodeAggregatorSellPons({ curveAddress, tokenIn, tokenAmountIn, minEthOut: minOut, recipient, deadlineSec })
        : encodeAggregatorBuyPons({ curveAddress, minTokensOut: minOut, recipient, deadlineSec })
    return { to, value: (side === 'sell' ? 0n : BigInt(ethAmountWei)).toString(), data }
  }
  if (venue === 'v3') {
    const data =
      side === 'sell'
        ? encodeAggregatorSellV3({ router, tokenIn, poolFee, tokenAmountIn, minEthOut: minOut, recipient, deadlineSec })
        : encodeAggregatorBuyV3({ router, tokenOut, poolFee, amountOutMinimum: minOut, recipient, deadlineSec })
    return { to, value: (side === 'sell' ? 0n : BigInt(ethAmountWei)).toString(), data }
  }
  if (venue === 'universal_eth') {
    if (side === 'sell') {
      return {
        to,
        value: '0',
        data: encodeAggregatorExecuteTokenSell({
          router,
          tokenIn,
          tokenAmountIn,
          swapCalldata,
          minEthOut: minOut,
          recipient,
          deadlineSec,
        }),
      }
    }
    return {
      to,
      value: BigInt(ethAmountWei).toString(),
      data: encodeAggregatorExecuteEthSwap({ router, targetToken: tokenOut, swapCalldata, deadlineSec }),
    }
  }
  if (venue === 'universal_sell') {
    return {
      to,
      value: '0',
      data: encodeAggregatorExecuteTokenSell({
        router,
        tokenIn,
        tokenAmountIn,
        swapCalldata,
        minEthOut: minOut,
        recipient,
        deadlineSec,
      }),
    }
  }
  if (venue === 'universal_token') {
    return {
      to,
      value: '0',
      data: encodeAggregatorExecuteTokenSwap({
        router,
        tokenIn,
        tokenOut,
        tokenAmountIn,
        swapCalldata,
        minAmountOut: minOut,
        recipient,
        feeOnOutput,
        deadlineSec,
      }),
    }
  }
  throw new Error(`Unsupported venue '${String(venue)}'. Expected pons, v3, universal_eth, universal_sell, or universal_token.`)
}
