# Solana 1H Bar Paper Sprint

Entry for the make.fun bounty [Solana 1H Bar Paper Sprint (Dec 26)](https://make.fun/competitions/u-bryanphan-solana-1h-bar-paper-00ada55c).

[![make.fun](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-00ada55c.svg)](https://make.fun/competitions/u-bryanphan-solana-1h-bar-paper-00ada55c)
[![rank](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-00ada55c/dankurniaone/u-bryanphan-solana-1h-bar-paper-00ada55c/rank.svg)](https://make.fun/competitions/u-bryanphan-solana-1h-bar-paper-00ada55c)
[![reward](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-00ada55c/dankurniaone/u-bryanphan-solana-1h-bar-paper-00ada55c/reward.svg)](https://make.fun/competitions/u-bryanphan-solana-1h-bar-paper-00ada55c)

## How it trades

The bot reads hourly bars for FARTCOIN, JITOSOL, POPCAT, RAY, SOL, WETH and WIF and keeps one target-weight book. It waits six bars before its first order so the averages have something to work with.

A small core basket, 8% of equity split evenly, stays on all the time. That keeps some exposure in a straight rally and clears the minimum-trade guardrail in a quiet window.

The dip sleeve buys a symbol that closes at least 2.5% below its 21-bar EMA. It skips a name that is lagging the basket badly over 24 bars unless the dip is much deeper, since that is usually a name falling on its own news. It sells when the symbol closes 0.75% above the EMA, after 48 bars, after a 5% fall from the entry close (with a 10-bar cooldown), or when a gain over 2.5% gives back 1.2% from its peak. Dip names share up to 85% of equity.

The rally sleeve adds 45% spread across the basket while the equal-weight basket is up more than 0.8% over 18 bars, and switches off when that return turns negative.

One symbol never takes more than 20% of equity, total exposure stays under 95%, and target gaps under 0.8% of equity are ignored so fees do not eat the edge. The bot is deterministic. It reads no clock, no environment and no randomness. `vendor/makefun-bars.ts` is the kit SDK shim, copied as the kit instructs. Everything else is in `main.ts`.

Paper money only. Nothing here trades real funds.

## Dev window numbers

These are dev-window results from the kit's `grade-local`, not a promise about the final window. On the published dev window the bot made +464.97 USDC on 10,000 USDC of capital, with 91 trades, 3.56% max drawdown and 70.68 USDC in fees. The final window is collected after the deadline and will look different.
