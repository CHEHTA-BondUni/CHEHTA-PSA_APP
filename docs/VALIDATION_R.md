# Independent validation in R

Every CHEHTA-PSA_APP run can be exported as a self-contained **R validation bundle** that independently recomputes the decision metrics from the app's exact iteration matrices. Use it for audit trails, HTA submissions and teaching.

## What the bundle contains

| File | Contents |
|---|---|
| `chehta_psa_validation_data.csv` | One row per iteration: every sampled input (`in_*`), every output (cost/QALY per strategy) and the NMB per strategy at the selected WTP |
| `validate_chehta_psa.R` | Script with the run settings embedded (seed, WTP, WTP grid, currency, strategies, population, correlation targets, EVPPI groups) and the app's own results for comparison |

## Exporting

1. Run a simulation from the task pane.
2. Click **R validation bundle** in the task pane's results section, or **Download R validation bundle** on the results dashboard (the **Validation & Export** ribbon group opens both).
3. Both files download together. Save them in the same folder; the add-in writes nothing to disk on its own.

## Running

```bash
cd /path/to/downloaded/files
Rscript validate_chehta_psa.R
```

Or in RStudio: `setwd()` to that folder, then `source("validate_chehta_psa.R")`.

The script:

1. Loads the CSV and checks the row count.
2. **Distribution parity.** It re-samples each input distribution in R and compares it with the app's draws (Kolmogorov–Smirnov). R's RNG differs from the app's Mulberry32 generator, so this comparison is distributional, not value-by-value.
3. **Correlation parity.** It compares the achieved Spearman correlations with the Iman–Conover targets.
4. **Core metrics.** From the app's exact matrices it recomputes NMB, mean INMB, CEAC, per-patient EVPI, effective population and population EVPI. The tolerance is 1e-6 relative.
5. **EVPPI.** It runs `voi::evppi` when the voi package is installed, falling back to an `mgcv::gam` regression. Agreement means within 3 bootstrap SE or 10% of EVPI, because the app (ridge-penalised B-splines) and R use different smoothers.
6. Prints a `CHEHTA-PSA_APP vs R` table, writes it to `chehta_validation_parity.csv`, and saves Bond Navy/Gold verification plots (`chehta_validation_ce_plane.png`, `_ceac.png`, `_evpi.png`, `_evppi.png`).
7. Ends with a verdict: `ALL CORE CHECKS PASSED (NMB, INMB, CEAC, EVPI, pEVPI)` or `CORE CHECK FAILED`.

## Required R packages

R ≥ 4.1 (validated on R 4.5.2).

```r
install.packages(c("voi", "mgcv", "MASS", "ggplot2", "dplyr", "tidyr"))
```

`MASS`, `mgcv`, `dplyr`, `tidyr` and `ggplot2` are required. `voi` is optional but recommended; without it EVPPI uses the built-in `mgcv` fallback.

### Ubuntu: personal library (`~/R/library`)

On Ubuntu the system library (`/usr/lib/R/site-library`) is not writable without `sudo`. Use a personal library instead:

```bash
mkdir -p ~/R/library
echo 'R_LIBS_USER="~/R/library"' >> ~/.Renviron
sudo apt install -y r-base-dev libcurl4-openssl-dev libssl-dev libxml2-dev   # build deps for source packages
Rscript -e 'install.packages(c("voi","mgcv","MASS","ggplot2","dplyr","tidyr"), lib = "~/R/library", repos = "https://cloud.r-project.org")'
```

Check with `Rscript -e '.libPaths()'`; `~/R/library` should be listed first. Many of these packages are also available as `r-cran-*` apt packages.

## Automated check in the test suite

When `Rscript` is on the PATH, `npm test` runs the bundle end-to-end: `tests/unit/exports.test.ts` runs it at 1,500 iterations, and `tests/pressure/parityAndPerf.test.ts` runs all three Briggs examples at 5,000 iterations. These tests are skipped automatically when R is not installed.

## Phase 5 cross-validation results (R 4.5.2, 5,000 LHS iterations, seed 5000)

| Model | Metric | App | R | Abs. diff | Status |
|---|---|---|---|---|---|
| THR | Mean INMB (£2,500/QALY) | 789.745204 | 789.745204 | 9.1e-13 | PASS |
| THR | Per-patient EVPI | 0.300433 | 0.300433 | 5.8e-11 | PASS |
| THR | Population EVPI | 93,755.48 | 93,755.48 | 1.8e-5 | PASS |
| THR | Effective population | 312,067.69 | 312,067.69 | 0 | PASS |
| THR | Max abs. CEAC difference | 0 | – | 0 | PASS |
| THR | Max abs. NMB difference | 0 | – | 5.8e-11 | PASS |
| THR | EVPPI: rrNP1 | 0.1226 | 0.0555 | 0.0672 | OK (≤ 3 SE) |
| THR | EVPPI: Utilities | 0.0890 | 0.0815 | 0.0075 | OK |
| THR | EVPPI: Survival, Operative mortality, Revision cost, Re-revision risk | 0 | 0 | 0 | OK |
| HIV | Mean INMB (£20,000/LY) | 12,729.63 | 12,729.63 | 2.2e-11 | PASS |
| HIV | Per-patient EVPI | 0.384864 | 0.384864 | 1.5e-11 | PASS |
| HIV | Max abs. CEAC / NMB difference | 0 | – | ≤ 2.9e-11 | PASS |
| HIV | EVPPI: Relative risk | 0.3551 | 0.4721 | 0.1170 | OK (≤ 3 SE) |
| HIV | EVPPI: Transition probabilities, State costs | 0 | 0 | 0 | OK |
| VOI on THR | All core metrics | – | – | ≤ 1e-10 | PASS |

All core metrics agree to floating-point precision, because both sides compute them from the same exported draws. EVPPI differences reflect two different regression smoothers, and all are within the script's tolerance. Distribution and correlation parity both reported `OK`.
