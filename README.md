# Bioenergy Intelligence Platform

Canopy desk for CBG and pellet site screening, rebuilt in the concept-deck shell: overview, feedstock and location intelligence, location scoring, plant configuration, project economics, and carbon and MRV.

## Run

```bash
npm install
npm run dev
```

The Vite dev server serves the desk dataset and the agro and Bhuvan helpers under `/api`.

## Data

- `data/CBG Analysis with Summary 3Y. incl.xlsx`
- `data/Location Analysis - PAN India (Investor v5).xlsx`
- `npm run data` rebuilds `server/data/*.js` from those workbooks.

Screening IRR on the economics page uses ten equal EBITDA receipts. Tax, debt, and DSCR stay outside this model.
