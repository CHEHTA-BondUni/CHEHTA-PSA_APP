# CHEHTA-PSA_APP

**Open-source Office Web Add-in for Health Economic PSA & Value of Information (VOI) in Microsoft Excel.**

CHEHTA-PSA_APP turns an ordinary Excel cost-effectiveness model into a probabilistic sensitivity analysis (PSA) and value-of-information workbench. You mark uncertain inputs with `=CHEHTA.PSA_*` distribution functions and outputs with `=CHEHTA.PSA_OUTPUT`, then run thousands of seeded iterations from the task pane. No backend, no account, no telemetry: everything runs in the browser sandbox that hosts the add-in, and the build is a static site.

Built with Office.js (ExcelApi 1.14 baseline, 1.15+ feature-detected), React 18, TypeScript and Fluent UI v9.

## Key features

- **Clean dashboard design**: a single white / black / dark-grey theme (white surfaces, black text, `#4B5563` borders, shaded `#F3F4F6` headers), monochrome line-art ribbon icons, and a Plot Options panel with Monochrome (default), Navy Accent and Colorblind-Safe (Okabe–Ito) palettes.
- **Sampling** — Latin Hypercube (default) or Monte Carlo, with a lockable seed for exactly reproducible runs.
- **Correlation** — Iman–Conover rank correlation with a matrix editor, PSD validation and nearest-correlation repair; Cholesky-based multivariate normal.
- **Hybrid evaluation engine** — an in-memory DAG formula evaluator runs the workbook model fast; formulas it cannot evaluate (volatile functions, `VLOOKUP`, unresolved names, …) are flagged by the Pre-Flight Validator and, only after you confirm, run through a native Excel recalculation fallback with `try/finally` restoration of every original formula.
- **HEOR outputs** — cost-effectiveness plane with 95% confidence ellipse and quadrant shares, CEAC and CEAF, per-patient and population EVPI (constant or year-by-year population streams), EVPPI by regression with bootstrap standard errors, and a dual tornado (probabilistic rank/regression + deterministic one-way).
- **Exports** — native Excel report sheets and charts, CSV of raw iterations, and an **R validation bundle** (`validate_chehta_psa.R` + `chehta_psa_validation_data.csv`) that independently recomputes the results in R.
- **Settings in the workbook** — run settings persist in a hidden `_PSA_Config` sheet; raw iteration matrices stay in memory (with an optional IndexedDB session cache of the latest run).

## Quick start

Requires Node.js 18+ (tested on Node 26) and npm. Works the same on Ubuntu, macOS and Windows.

```bash
git clone <your-fork-url> CHEHTA-PSA_APP
cd CHEHTA-PSA_APP
npm install
npm run build      # tsc --noEmit + Vite build of the add-in + custom-functions bundle → dist/
npm test           # Vitest: unit + pressure tests (≈5 min; R tests auto-skip if Rscript is absent)
```

`npm run dev` starts the Vite dev server on port 3000 for UI work in a normal browser (Office APIs are stubbed outside Excel).

### Sideloading in Excel (HTTPS dev certificates)

Office only loads add-ins over HTTPS, and `manifest.xml` points at `https://localhost:3000`. Install the trusted Office dev certificates once, then serve the built `dist/` over HTTPS:

```bash
npx office-addin-dev-certs install          # creates and trusts ~/.office-addin-dev-certs/localhost.{crt,key}
npx http-server dist -p 3000 -S \
  -C ~/.office-addin-dev-certs/localhost.crt \
  -K ~/.office-addin-dev-certs/localhost.key
```

Then sideload `manifest.xml`:

- **Excel on the web** — Home → Add-ins → More add-ins → Upload My Add-in.
- **Excel desktop (Windows/macOS)** — `npx office-addin-debugging start manifest.xml desktop`, or add the folder containing `manifest.xml` as a trusted shared-folder catalog.

For production, host `dist/` on any static HTTPS host (GitHub Pages, Cloudflare Pages, …) and replace `https://localhost:3000` in `manifest.xml` with that origin.

## Custom functions reference

All functions live in the `CHEHTA` namespace. Outside a simulation each returns a deterministic value (the expected value unless stated), so the workbook still recalculates normally.

| Function | Arguments | Description |
|---|---|---|
| `=CHEHTA.PSA_NORMAL` | mean, sd | Normal(mean, sd) |
| `=CHEHTA.PSA_LOGNORMAL` | mu, sigma | LogNormal on the log scale; returns exp(mu + sigma²/2) |
| `=CHEHTA.PSA_LOGNORMALMEANSE` | mean, se | LogNormal from arithmetic mean and SE (method of moments) |
| `=CHEHTA.PSA_TRIANGULAR` | min, mode, max | Triangular |
| `=CHEHTA.PSA_UNIFORM` | min, max | Uniform |
| `=CHEHTA.PSA_BETA` | alpha, beta, [min], [max] | Beta, optionally rescaled to [min, max] |
| `=CHEHTA.PSA_BETAMEANSE` | mean, se, [min], [max] | Beta from mean and SE (method of moments) |
| `=CHEHTA.PSA_GAMMA` | shape, scale | Gamma |
| `=CHEHTA.PSA_GAMMAMEANSE` | mean, se | Gamma from mean and SE (method of moments) |
| `=CHEHTA.PSA_DIRICHLET` | alphas, [index] | Dirichlet; spills proportions, or returns element *index* |
| `=CHEHTA.PSA_MULTIVARIATENORMAL` | means, covMatrix, [index] | Multivariate normal; spills means, or returns element *index* |
| `=CHEHTA.PSA_SIMTABLE` | values | Scenario table; value for the active scenario (scenario 1 outside simulation) |
| `=CHEHTA.PSA_OUTPUT` | value, [name] | Marks a model output to collect; returns value unchanged |

Function names are case-insensitive in Excel (`=CHEHTA.PSA_Normal` works too). Name outputs as `Cost - <strategy>` and `QALY - <strategy>` (or `LY - <strategy>`) so strategies are paired automatically.

## Built-in textbook examples

The task pane ships three worked examples re-implemented in TypeScript (`src/examples/briggs-2007/`) from the companion exercises of:

> Briggs A, Claxton K, Sculpher M. *Decision Modelling for Health Economic Evaluation.* Oxford University Press; 2006 (reprinted 2007). ISBN 978-0-19-852662-9.

The original exercise workbooks are published by the London School of Hygiene & Tropical Medicine at the [LSHTM Data Compass repository](https://datacompass.lshtm.ac.uk/id/eprint/2980/) under **CC BY-NC 4.0**. They are not redistributed here; to rerun the parity tests, download and unzip them into `tests/fixtures/lshtm-briggs/` (git-ignored).

| Example | Source exercises | Model |
|---|---|---|
| HIV/AIDS: AZT vs AZT+3TC | 2.5, 4.7 | 4-state Markov, 20 annual cycles; Dirichlet, Beta, Gamma and LogNormal inputs (after Chancellor et al. 1997) |
| Total hip replacement: Standard vs NP1 | 4.8 | 5-state Markov, 60 cycles; multivariate-normal Weibull revision hazard, life-table mortality |
| Value of information on THR | 6.6a, 6.6b | EVPI, population EVPI (40,000/yr × 10 yrs at 6%) and partial EVPI for the book's six parameter groups |

### Deterministic parity with the LSHTM solution workbooks

| Model | Metric | Book workbook | CHEHTA-PSA_APP | Diff |
|---|---|---|---|---|
| THR (Ex 4.8) | Cost — Standard | 512.434658 | 512.434658 | 0 |
| | QALYs — Standard | 14.653190 | 14.653190 | −8.9e-15 |
| | Cost — NP1 | 610.311818 | 610.311818 | 1.1e-13 |
| | QALYs — NP1 | 14.697710 | 14.697710 | −7.1e-15 |
| | ICER (£/QALY) | 2198.4867 | 2198.4867 | −8.5e-11 |
| HIV (Ex 2.5) | Cost — AZT | 44663.4536 | 44663.4536 | 0 |
| | LYs — AZT | 7.991207 | 7.991207 | 0 |
| | Cost — AZT+3TC | 50601.6513 | 50601.6513 | 7.3e-12 |
| | LYs — AZT+3TC | 8.937389 | 8.937389 | 0 |
| | ICER (£/LY) | 6275.9556 | 6275.9556 | 7.3e-12 |

The THR probabilistic means also agree with the book's stored 1,000-draw simulation (all within 0.5 Monte Carlo SE), and the population-EVPI curve peaks at the same £2,000–2,500/QALY. Translation notes for legacy workbook constructs (defined names, `VLOOKUP`, `BETAINV(RAND(),…)`) are kept in each example file.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — components, data flow, safety guarantees, performance benchmarks.
- [docs/VALIDATION_R.md](docs/VALIDATION_R.md) — running the R cross-validation bundle and the Phase 5 parity results.

## License

- **Code:** [MIT](LICENSE).
- **Adapted Briggs exercises:** the models in `src/examples/briggs-2007/` are independent re-implementations of the textbook exercises. Parameter values and model structures are attributed to Briggs, Claxton & Sculpher (2006) and the LSHTM companion materials ([LSHTM Data Compass](https://datacompass.lshtm.ac.uk/id/eprint/2980/), CC BY-NC 4.0). Please cite the book when you use these examples, and respect the non-commercial terms of the original workbooks.

CHEHTA-PSA_APP is an independent project. It is not affiliated with or endorsed by Microsoft, Oxford University Press, LSHTM or any commercial risk-analysis software vendor.
