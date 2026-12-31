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
- `data/CBG_Location_shortlist_19_11_2026.xlsx` supplies district surplus and energy crop suitability.
- `data/tehsil-locations.csv` lists tehsils for the 20 states without rows in the Agro-Residue sheet. Names and points come from LGD / Bharatmaps subdistrict boundaries (blocks for Odisha), via the Datameet community and indianopenmaps. Biomass for these tehsils is the district total shared by area, and those rows carry `allocated: true`.
- `data/block-tehsil-map.csv` and `data/plant-tehsil-overrides.csv` place CBG plants from block and village names (LGD blocks and Survey of India village points). `tehsilBasis` on a plant records how its tehsil was inferred.
- `npm run data` rebuilds `server/data/*.js` from those sources.

Project economics reports post-tax project IRR, equity IRR, DSCR, payback, EBITDA, and capex from the editable assumptions. Harvest windows are in `data/feedstock-harvest-windows.csv` and still need state and district verification.

## Units and styling

- Quantities are shown in KTPA. Daily figures convert at the plant model's operating days: 340 for CBG capacity and gas demand, 300 for pellet capacity.
- Colours, the Aptos typeface and component styling follow slides 1-20 of the concept deck. Devices without Aptos fall back to Segoe UI or Inter.

## Project economics

- Default assumptions follow slides 15-16 of the concept deck, including 55% utilisation for CBG and FOM-only digestate sales. Pellets keep 100% utilisation from year 2.
- Feed shares are shares of output. If one feed runs short, the others make up the difference.
- Utilisation scales revenue, feedstock, power, drying and transport. Labour, repairs, loaders, rent and overheads stay fixed.
- Capex is drawn evenly over construction. Working capital is funded at commissioning and released at the end of life. Depreciation applies to capex net of subsidy. DSCR is the minimum annual cover.
- Carbon credit revenue follows the carbon model, after its handling loss.
- The costing model has no separate pipeline cost, so the CBG sale mode does not change returns.
