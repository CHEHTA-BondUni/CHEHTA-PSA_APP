/**
 * R validation bundle: exact iteration CSV + self-contained `validate_chehta_psa.R` that re-samples
 * inputs, checks distribution/correlation parity, and independently recomputes NMB, INMB, CEAC,
 * EVPI/pEVPI and EVPPI (voi / mgcv), printing CHEHTA-PSA_APP vs R comparisons and Bond-styled plots.
 */
import type { SimulationResults } from '../engine/runner';
import { ceac, effectivePopulation, evpi, evppi, fromScenario, meanInmb, nmbMatrix, wtpGrid } from '../heor';
import type { CorrelationSpec } from '../config/psaConfigService';
import { normalizeRef } from '../evaluator/refs';
import { brand as bond, PALETTES } from '../theme/theme';
import { downloadText, safeNames, toCsv } from './csv';
import type { ReportContext } from './reportTables';

export const CSV_FILENAME = 'chehta_psa_validation_data.csv';
export const R_FILENAME = 'validate_chehta_psa.R';

export interface ValidationContext extends ReportContext {
  modelName: string;
  correlations?: CorrelationSpec[];
  evppiGroups?: { name: string; params: number[] }[];
  appVersion?: string;
}

export interface ValidationCsv {
  csv: string;
  headers: string[];
  rowCount: number;
  inputCols: string[];
  costCols: string[];
  qalyCols: string[];
  nmbCols: string[];
}

/** Exact in-memory matrices: inputs X, costs C, QALYs Q and NMB at the active WTP (complete-case rows). */
export function buildValidationCsv(ctx: ValidationContext): ValidationCsv {
  const d = fromScenario(ctx.results, ctx.scenario);
  const inputCols = safeNames(ctx.results.inputs.map((i) => i.label), 'in_');
  const s = safeNames(d.strategies);
  const costCols = s.map((x) => `cost_${x}`), qalyCols = s.map((x) => `qaly_${x}`), nmbCols = s.map((x) => `nmb_${x}`);
  const nmb = nmbMatrix(d, ctx.wtp);
  const headers = ['iteration', ...inputCols, ...costCols, ...qalyCols, ...nmbCols];
  const rows = d.costs.map((c, i) => [i + 1, ...d.inputs[i], ...c, ...d.effects[i], ...nmb[i]]);
  return { csv: toCsv(headers, rows), headers, rowCount: rows.length, inputCols, costCols, qalyCols, nmbCols };
}

const rnum = (v: number) => (Number.isFinite(v) ? String(v) : 'NA');
const rvec = (xs: number[]) => `c(${xs.map(rnum).join(', ')})`;
const rstr = (s: string) => JSON.stringify(s);
const rstrs = (xs: string[]) => `c(${xs.map(rstr).join(', ')})`;
const rmat = (m: number[][]) => `matrix(${rvec(m.flat())}, nrow = ${m.length}, byrow = TRUE)`;

export interface AppValues {
  meanInmb: number;
  evpi: number;
  pevpi: number;
  effectivePopulation: number;
  ceacWtp: number[];
  ceacProbs: number[][]; // [wtp][strategy]
  evppi: { name: string; value: number; se: number }[];
}

export function computeAppValues(ctx: ValidationContext): AppValues {
  const d = fromScenario(ctx.results, ctx.scenario);
  const grid = wtpGrid(ctx.wtpMin, ctx.wtpMax, ctx.wtpSteps);
  const pts = ceac(d, grid);
  const pop = effectivePopulation(ctx.population);
  const e = evpi(d, ctx.wtp);
  return {
    meanInmb: d.strategies.length > 1 ? meanInmb(d, ctx.wtp, ctx.comparator ?? 0, ctx.intervention ?? 1) : 0,
    evpi: e,
    pevpi: e * pop,
    effectivePopulation: pop,
    ceacWtp: grid,
    ceacProbs: pts.map((p) => p.probs),
    evppi: (ctx.evppiGroups ?? []).map((g) => {
      const r = evppi(d, ctx.wtp, g.params, { seed: ctx.results.seed });
      return { name: g.name, value: r.evppi, se: r.se };
    }),
  };
}

function correlationColumns(results: SimulationResults, spec: CorrelationSpec, inputCols: string[]): string[] | null {
  const cols: string[] = [];
  for (const ref of spec.inputs) {
    const defSheet = results.inputs[0]?.cell.split('!')[0] ?? 'Sheet1';
    const key = normalizeRef(ref, defSheet)?.toLowerCase();
    const j = results.inputs.findIndex((x) => x.cell.toLowerCase() === key && x.component === undefined);
    if (j < 0) return null;
    cols.push(inputCols[j]);
  }
  return cols;
}

export function buildRScript(ctx: ValidationContext, csvInfo: ValidationCsv, app: AppValues): string {
  const d = fromScenario(ctx.results, ctx.scenario);
  const res = ctx.results;
  const a = (ctx.comparator ?? 0) + 1, b = (ctx.intervention ?? Math.min(1, d.strategies.length - 1)) + 1;
  const pop = ctx.population;
  const palette = [bond.navy, bond.gold, ...PALETTES.okabeIto.series.slice(0, 5)];
  const inputs = res.inputs.map((inp, j) =>
    `  list(col = ${rstr(csvInfo.inputCols[j])}, label = ${rstr(inp.label)}, cell = ${rstr(inp.cell)}, fn = ${rstr(inp.fn)}, params = ${rvec(inp.params)}, component = ${inp.component ?? 'NA'}, cov = ${inp.cov ? rmat(inp.cov) : 'NULL'})`);
  const cors = (ctx.correlations ?? [])
    .map((c) => ({ c, cols: correlationColumns(res, c, csvInfo.inputCols) }))
    .filter((x) => x.cols)
    .map(({ c, cols }) => `  list(name = ${rstr(c.name)}, cols = ${rstrs(cols!)}, target = ${rmat(c.matrix)})`);
  const groups = (ctx.evppiGroups ?? []).map((g) => `  ${rstr(g.name)} = ${rstrs(g.params.map((p) => csvInfo.inputCols[p]))}`);
  const ceacDf = d.strategies.map((_, k) => `  ${rstr(`p_${k + 1}`)} = ${rvec(app.ceacProbs.map((p) => p[k]))}`);

  return `#!/usr/bin/env Rscript
# =============================================================================
# validate_chehta_psa.R
# Independent R validation of a CHEHTA-PSA_APP probabilistic sensitivity analysis.
# Generated ${new Date().toISOString()} by CHEHTA-PSA_APP ${ctx.appVersion ?? '0.1.0'}.
#
# Model:     ${ctx.modelName.replace(/\n/g, ' ')}
# Scenario:  ${res.scenarios[ctx.scenario].label}
# Sampling:  ${res.samplingMethod}, ${res.iterations} iterations, seed ${res.seed}
#
# Usage:     Rscript ${R_FILENAME}
#            (place ${CSV_FILENAME} in the working directory)
#
# What it does:
#   1. Re-samples every PSA input in R from the exported distribution specs and
#      compares marginals with the app's draws (means, SDs, two-sample KS tests).
#   2. Checks induced Spearman rank correlations against the target matrices.
#   3. Recomputes NMB, INMB, CEAC, EVPI and population EVPI from the exported
#      cost/QALY matrices (these must agree to numerical precision).
#   4. Recomputes EVPPI for the same single/grouped parameters (voi package if
#      available, otherwise mgcv GAM regression) and prints a side-by-side table:
#      CHEHTA-PSA_APP vs R vs absolute difference.
#   5. Writes Bond Navy (#003663) / Bond Gold (#F1B821) verification plots.
#
# Note: R's RNG differs from the app's Mulberry32 generator, so re-sampled draws
# are compared distributionally (not value-by-value); all decision metrics are
# recomputed from the app's exact exported matrices.
# =============================================================================

suppressPackageStartupMessages({
  library(MASS)
  library(mgcv)
  library(dplyr)
  library(tidyr)
  library(ggplot2)
})
has_voi <- requireNamespace("voi", quietly = TRUE)

# ---- 1. Settings exported from CHEHTA-PSA_APP --------------------------------
csv_file <- ${rstr(CSV_FILENAME)}
seed <- ${res.seed}
set.seed(seed)
wtp <- ${rnum(ctx.wtp)}
wtp_grid <- seq(${rnum(ctx.wtpMin)}, ${rnum(ctx.wtpMax)}, length.out = ${ctx.wtpSteps + 1})
currency <- ${rstr(ctx.currency)}
strategies <- ${rstrs(d.strategies)}
comparator <- ${a}
intervention <- ${b}
cost_cols <- ${rstrs(csvInfo.costCols)}
qaly_cols <- ${rstrs(csvInfo.qalyCols)}
nmb_cols <- ${rstrs(csvInfo.nmbCols)}
expected_rows <- ${csvInfo.rowCount}

population <- list(
  mode = ${rstr(pop.mode)},
  value = ${rnum(pop.value ?? 0)},
  horizon = ${Math.max(1, Math.round(pop.horizon ?? 1))},
  stream = ${rvec(pop.stream ?? [])},
  discount = ${rnum(pop.discountRate ?? 0)}
)

inputs <- list(
${inputs.join(',\n')}
)

correlations <- list(
${cors.join(',\n')}
)

evppi_groups <- list(
${groups.join(',\n')}
)

# Values computed by CHEHTA-PSA_APP (for side-by-side comparison)
app <- list(
  mean_inmb = ${rnum(app.meanInmb)},
  evpi = ${rnum(app.evpi)},
  pevpi = ${rnum(app.pevpi)},
  effective_population = ${rnum(app.effectivePopulation)},
  ceac = data.frame(
  wtp = ${rvec(app.ceacWtp)},
${ceacDf.join(',\n')}
  ),
  evppi = data.frame(
    group = ${rstrs(app.evppi.map((e) => e.name))},
    evppi = ${rvec(app.evppi.map((e) => e.value))},
    se = ${rvec(app.evppi.map((e) => e.se))},
    stringsAsFactors = FALSE
  )
)

# ---- 2. Load the exact in-memory iteration matrices ---------------------------
d <- read.csv(csv_file, check.names = FALSE)
stopifnot(nrow(d) == expected_rows)
n <- nrow(d)
cat(sprintf("Loaded %d iterations x %d columns from %s\\n", n, ncol(d), csv_file))

# ---- 3. Distribution parity (re-sample in R) ---------------------------------
sample_input <- function(fn, p, component, cov, n) {
  lo_hi <- function(k) if (length(p) >= k) p[k] else c(NA, NA, 0, 1)[k]
  switch(fn,
    PSA_NORMAL = rnorm(n, p[1], p[2]),
    PSA_LOGNORMAL = rlnorm(n, p[1], p[2]),
    PSA_LOGNORMALMEANSE = {
      s2 <- log(1 + p[2]^2 / p[1]^2)
      rlnorm(n, log(p[1]) - s2 / 2, sqrt(s2))
    },
    PSA_TRIANGULAR = {
      u <- runif(n); a <- p[1]; m <- p[2]; b <- p[3]; fc <- (m - a) / (b - a)
      ifelse(u < fc, a + sqrt(u * (b - a) * (m - a)), b - sqrt((1 - u) * (b - a) * (b - m)))
    },
    PSA_UNIFORM = runif(n, p[1], p[2]),
    PSA_BETA = {
      lo <- lo_hi(3); hi <- lo_hi(4)
      lo + (hi - lo) * rbeta(n, p[1], p[2])
    },
    PSA_BETAMEANSE = {
      lo <- lo_hi(3); hi <- lo_hi(4)
      m <- (p[1] - lo) / (hi - lo); s <- p[2] / (hi - lo); k <- m * (1 - m) / s^2 - 1
      lo + (hi - lo) * rbeta(n, m * k, (1 - m) * k)
    },
    PSA_GAMMA = rgamma(n, shape = p[1], scale = p[2]),
    PSA_GAMMAMEANSE = rgamma(n, shape = p[1]^2 / p[2]^2, scale = p[2]^2 / p[1]),
    PSA_DIRICHLET = {
      g <- matrix(sapply(p, function(a) rgamma(n, a, 1)), nrow = n)
      (g / rowSums(g))[, component]
    },
    PSA_MULTIVARIATENORMAL = matrix(MASS::mvrnorm(n, p, cov), nrow = n)[, component],
    stop("Unknown distribution: ", fn)
  )
}

dist_check <- bind_rows(lapply(inputs, function(s) {
  app_x <- d[[s$col]]
  r_x <- sample_input(s$fn, s$params, s$component, s$cov, n)
  data.frame(
    input = s$label, fn = s$fn,
    app_mean = mean(app_x), r_mean = mean(r_x),
    app_sd = sd(app_x), r_sd = sd(r_x),
    ks_p = suppressWarnings(ks.test(app_x, r_x)$p.value),
    stringsAsFactors = FALSE
  )
}))
dist_check$ok <- dist_check$ks_p > 0.001
cat("\\n== Distribution parity (app draws vs fresh R draws) ==\\n")
print(dist_check, row.names = FALSE, digits = 5)

cor_ok <- TRUE
if (length(correlations) > 0) {
  cat("\\n== Rank-correlation parity (Iman-Conover) ==\\n")
  for (cs in correlations) {
    achieved <- cor(d[, cs$cols], method = "spearman")
    diff <- max(abs(achieved - cs$target))
    cat(sprintf("%s: max |Spearman achieved - target| = %.4f\\n", cs$name, diff))
    if (diff > 0.05) cor_ok <- FALSE
  }
}

# ---- 4. NMB, INMB, CEAC, EVPI, population EVPI ------------------------------
C <- as.matrix(d[, cost_cols, drop = FALSE])
Q <- as.matrix(d[, qaly_cols, drop = FALSE])
nmb_at <- function(k) Q * k - C
NB <- nmb_at(wtp)
nmb_diff <- max(abs(NB - as.matrix(d[, nmb_cols, drop = FALSE])))
inmb <- NB[, intervention] - NB[, comparator]
evpi_at <- function(k) {
  nb <- nmb_at(k)
  max(0, mean(apply(nb, 1, max)) - max(colMeans(nb)))
}
ceac_at <- function(k) tabulate(max.col(nmb_at(k), ties.method = "first"), ncol(C)) / n
r_ceac <- t(sapply(wtp_grid, ceac_at))
if (ncol(C) == 1) r_ceac <- matrix(r_ceac, ncol = 1)
r_evpi <- evpi_at(wtp)
eff_pop <- if (population$mode == "range") {
  sum(population$stream / (1 + population$discount)^(seq_along(population$stream) - 1))
} else {
  sum(rep(population$value, population$horizon) / (1 + population$discount)^(seq_len(population$horizon) - 1))
}
r_pevpi <- r_evpi * eff_pop
app_ceac <- as.matrix(app$ceac[, -1, drop = FALSE])
ceac_diff <- max(abs(r_ceac - app_ceac))

# ---- 5. EVPPI (same single / grouped parameters) ----------------------------
gam_evppi <- function(nb, X) {
  inb <- nb[, -1, drop = FALSE] - nb[, 1]
  fitted <- sapply(seq_len(ncol(inb)), function(k) {
    y <- inb[, k]
    vars <- names(X)
    rhs <- if (length(vars) == 1) sprintf("s(%s)", vars) else
      if (length(vars) <= 4) sprintf("te(%s, k = 4)", paste(vars, collapse = ", ")) else
      paste(sprintf("s(%s)", vars), collapse = " + ")
    fit <- mgcv::gam(as.formula(paste("y ~", rhs)), data = cbind(y = y, X))
    fitted(fit)
  })
  fitted <- matrix(fitted, nrow = nrow(nb))
  max(0, mean(pmax(0, apply(fitted, 1, max))) - max(0, colMeans(fitted)))
}
r_evppi <- sapply(names(evppi_groups), function(g) {
  pars <- evppi_groups[[g]]
  if (has_voi) {
    out <- tryCatch(voi::evppi(NB, d[, unique(unlist(evppi_groups)), drop = FALSE], pars = list(pars))$evppi,
                    error = function(e) NA_real_)
    if (is.na(out)) gam_evppi(NB, d[, pars, drop = FALSE]) else out
  } else {
    gam_evppi(NB, d[, pars, drop = FALSE])
  }
})

# ---- 6. Side-by-side comparison --------------------------------------------
cmp <- data.frame(
  metric = c("Mean INMB", "Per-patient EVPI", "Population EVPI", "Effective population",
             "Max |CEAC difference|", "Max |NMB difference|"),
  chehta = c(app$mean_inmb, app$evpi, app$pevpi, app$effective_population, 0, 0),
  r = c(mean(inmb), r_evpi, r_pevpi, eff_pop, ceac_diff, nmb_diff),
  stringsAsFactors = FALSE
)
if (length(r_evppi) > 0) {
  cmp <- rbind(cmp, data.frame(metric = paste("EVPPI:", app$evppi$group), chehta = app$evppi$evppi,
                               r = as.numeric(r_evppi), stringsAsFactors = FALSE))
}
cmp$abs_diff <- abs(cmp$chehta - cmp$r)
cat("\\n== CHEHTA-PSA_APP vs R ==\\n")
print(cmp, row.names = FALSE, digits = 6)
write.csv(cmp, "chehta_validation_parity.csv", row.names = FALSE)

tol <- 1e-6 * max(1, abs(app$evpi), abs(app$mean_inmb))
core_ok <- abs(mean(inmb) - app$mean_inmb) < tol && abs(r_evpi - app$evpi) < tol &&
  abs(r_pevpi - app$pevpi) < 1e-6 * max(1, abs(app$pevpi)) && ceac_diff < 1e-9 && nmb_diff < 1e-6 * max(1, max(abs(NB)))
evppi_tol <- pmax(3 * app$evppi$se, 0.1 * max(app$evpi, 1e-9))
evppi_ok <- length(r_evppi) == 0 || all(abs(as.numeric(r_evppi) - app$evppi$evppi) <= evppi_tol)

# ---- 7. Verification plots (Bond Navy / Bond Gold) --------------------------
navy <- "${bond.navy}"; gold <- "${bond.gold}"
pal <- ${rstrs(palette)}
try({
  ce <- data.frame(dQ = Q[, intervention] - Q[, comparator], dC = C[, intervention] - C[, comparator])
  p1 <- ggplot(ce, aes(dQ, dC)) + geom_point(colour = navy, alpha = 0.3, size = 0.8) +
    stat_ellipse(level = 0.95, colour = gold, linewidth = 1) +
    geom_abline(slope = wtp, intercept = 0, colour = gold, linetype = "dashed") +
    geom_hline(yintercept = 0, colour = "grey50") + geom_vline(xintercept = 0, colour = "grey50") +
    labs(title = "CE plane (R)", x = "Incremental QALYs", y = paste0("Incremental cost (", currency, ")")) + theme_minimal()
  ggsave("chehta_validation_ce_plane.png", p1, width = 7, height = 5, dpi = 120)

  ceac_long <- data.frame(wtp = wtp_grid, r_ceac)
  names(ceac_long) <- c("wtp", strategies)
  ceac_long <- pivot_longer(ceac_long, -wtp, names_to = "strategy", values_to = "p")
  p2 <- ggplot(ceac_long, aes(wtp, p, colour = strategy)) + geom_line(linewidth = 1) +
    scale_colour_manual(values = pal) + geom_vline(xintercept = wtp, colour = gold) +
    labs(title = "CEAC (R)", x = paste0("WTP (", currency, "/QALY)"), y = "P(cost-effective)") + theme_minimal()
  ggsave("chehta_validation_ceac.png", p2, width = 7, height = 5, dpi = 120)

  ev <- data.frame(wtp = wtp_grid, evpi = sapply(wtp_grid, evpi_at))
  p3 <- ggplot(ev, aes(wtp, evpi)) + geom_line(colour = navy, linewidth = 1) + geom_vline(xintercept = wtp, colour = gold) +
    labs(title = "Per-patient EVPI (R)", x = paste0("WTP (", currency, "/QALY)"), y = paste0("EVPI (", currency, ")")) + theme_minimal()
  ggsave("chehta_validation_evpi.png", p3, width = 7, height = 5, dpi = 120)

  if (length(r_evppi) > 0) {
    evb <- data.frame(group = rep(app$evppi$group, 2), source = rep(c("CHEHTA-PSA_APP", "R"), each = length(r_evppi)),
                      evppi = c(app$evppi$evppi, as.numeric(r_evppi)))
    p4 <- ggplot(evb, aes(group, evppi, fill = source)) + geom_col(position = "dodge") + coord_flip() +
      scale_fill_manual(values = c(navy, gold)) + labs(title = "EVPPI comparison", x = NULL, y = paste0("EVPPI (", currency, ")")) + theme_minimal()
    ggsave("chehta_validation_evppi.png", p4, width = 7, height = 5, dpi = 120)
  }
}, silent = TRUE)

# ---- 8. Verdict --------------------------------------------------------------
cat("\\n== Verdict ==\\n")
cat(sprintf("Distribution parity: %s\\n", if (all(dist_check$ok)) "OK" else "CHECK (some KS p <= 0.001)"))
cat(sprintf("Correlation parity:  %s\\n", if (cor_ok) "OK" else "CHECK"))
cat(sprintf("EVPPI agreement:     %s\\n", if (evppi_ok) "OK (within 3 SE / 10% of EVPI)" else "CHECK"))
if (core_ok) {
  cat("ALL CORE CHECKS PASSED (NMB, INMB, CEAC, EVPI, pEVPI)\\n")
} else {
  cat("CORE CHECK FAILED\\n")
  quit(status = 1)
}
`;
}

export interface ValidationBundle { csvName: string; csv: string; rName: string; r: string; csvInfo: ValidationCsv; app: AppValues }

export function generateValidationBundle(ctx: ValidationContext): ValidationBundle {
  const csvInfo = buildValidationCsv(ctx);
  const app = computeAppValues(ctx);
  return { csvName: CSV_FILENAME, csv: csvInfo.csv, rName: R_FILENAME, r: buildRScript(ctx, csvInfo, app), csvInfo, app };
}

/** Pure client-side downloads of both files. */
export function downloadValidationBundle(ctx: ValidationContext): ValidationBundle {
  const b = generateValidationBundle(ctx);
  downloadText(b.csvName, b.csv, 'text/csv');
  setTimeout(() => downloadText(b.rName, b.r, 'text/x-r-source'), 300);
  return b;
}
