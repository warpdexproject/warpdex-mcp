#!/usr/bin/env node
import readline from 'node:readline'
import { handleMcpMessage } from '../src/mcp.js'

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
