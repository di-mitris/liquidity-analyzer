# 📊 Polymarket Position Analyzer

Analyze your Polymarket positions to make better liquidity decisions. See which positions offer the best returns relative to time and risk.

## Features

- **Single wallet analysis** - Enter any Polymarket wallet address
- **Liquidity metrics** for prioritizing emergency exits:
  - **Efficiency** = (100 - price) / days - Potential gain per day of waiting
  - **Compound** = (100/price)^(1/days) - 1 - Daily compound growth rate
  - **Risk-Adjusted** = Expected gain / (Volatility × √Days) - Risk-normalized score
- **Capital at risk** tracking per position
- **Sortable columns** - Sort by any metric to find best opportunities
- **Manual date entry** - Set resolution dates for markets missing them

## Metrics Explained

| Metric | Formula | Use Case |
|--------|---------|----------|
| **Efficiency** | (100 - price) / days | Higher = more potential gain per day waiting. Good for "when should I exit?" |
| **Compound** | (100/price)^(1/days) - 1 | Daily return if market resolves to $1. Compare to other investment options. |
| **Risk-Adjusted** | Gain / (Vol × √Days) | Sharpe-like ratio. Higher = better risk/reward tradeoff. |

## Deploy to Vercel

1. **Push to GitHub:**
   ```bash
   cd position-analyzer
   git init
   git add .
   git commit -m "Initial commit"
   gh repo create polymarket-position-analyzer --public --push
   ```

2. **Deploy on Vercel:**
   - Go to [vercel.com/new](https://vercel.com/new)
   - Import your GitHub repo
   - Click Deploy

No environment variables needed!

## Local Development

```bash
npm install
npm run dev
# Open http://localhost:3000
```

## Tech Stack

- Next.js 14 (App Router)
- TypeScript
- Polymarket Data API

## License

MIT
