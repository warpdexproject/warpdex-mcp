# Security Policy — WarpDEX CLI & MCP Server (`#4663`)

## Non-Custodial Guardrails

1. **No Private Keys in Tool Inputs**: `warpdex_broadcast_tx` and CLI `--execute` never accept private keys via arguments or MCP tool parameters. Signing keys are read exclusively from local process memory (`process.env.WARPDEX_PRIVATE_KEY`) and never transmitted to APIs or logged.
2. **Broadcast Opt-In Lock**: MCP execution via `warpdex_broadcast_tx` is disabled by default and requires explicit `WARPDEX_ALLOW_BROADCAST=true` in the local host environment.
3. **Router Allowlist Enforcement**: Every unsigned transaction built or broadcast is checked against `ALLOWED_EXECUTION_TARGETS` (`WarpdexAggregator` `0xfD17b82C7896329De26617eC1593c05721d14513` and verified #4663 meta-routers) before signing.
4. **Never Commit `.env`**: Use `.env.example` as a template and keep keys outside version control.

## Responsible Disclosure

Please report security issues privately via https://warpdex.site or a GitHub Security Advisory before public disclosure.
