#!/usr/bin/env node
import { runCli } from '../src/cli.js'

runCli(process.argv.slice(2))
  .then(res => {
    if (res?.output) process.stdout.write(res.output + '\n')
    process.exit(res?.exitCode ?? 0)
  })
  .catch(err => {
    process.stderr.write(`Error: ${err?.message || String(err)}\n`)
    process.exit(1)
  })
