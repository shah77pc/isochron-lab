# Timing Fidelity Atlas

**Research question:** when two neuron models have an locally matched tonic firing rate and local rate gain within stated tolerances, do weak perturbations produce the same next-event timing? This project tests that question with an explicit synthetic phase-response grid, held-out two-pulse order experiments, and numerical uncertainty checks. It is a standalone research prototype, not a generic neuron demo and not a claim of new neuroscience.

## Reproduce

Node.js 18+; no external package installation, remote service, experimental dataset, or browser build.

```sh
node --test atlas.test.mjs
node atlas.mjs new-results
```

Choose an entirely new output directory; the CLI uses exclusive writes to avoid replacing an earlier experiment. The checked-in `results/` directory contains actual synthetic computed data from the reference run. Open `results/report.html` directly in a browser or inspect `results/phase-response.svg`; the report is standalone HTML with an inline measured SVG and accessible tables. `results/phase-response.png` is a direct raster rendering of the measured SVG. Its links open the adjacent measured data files. Real browser or screen-reader review is not asserted.

## Methods and controls

1. Classical single-compartment HH is simulated at a fixed +10 μA/cm² tonic current and nearby ±0.5 levels. Each run starts from the reference HH state, records 400 ms, and uses the final eight intervals only if period coefficient of variation is ≤1.5%. HH rates use sampled upward 0 mV crossings, so event resolution is finite.
2. The LIF parameters are analytically calibrated to the HH measured mean period and centered local rate-gain estimate at each timestep. The fit fixes the LIF time constant 10 ms, refractory period 2 ms, rest/reset −65 mV and threshold −50 mV, then solves for baseline current, leak conductance and capacitance. Rates must match within 2%; LIF analytical tangent and separately verified same-width secant gain must agree with the HH gain estimate within 5%. The imposed baselines differ by model. This is a locally fitted abstraction, not a biophysical equivalence.
3. Start each trial immediately after its model's sham spike anchor. Verify first sham intervals agree within 2%; otherwise exclude the calibration and show the failure. The model's no-pulse next-spike time is its sham period.
4. Single probes: 12 predeclared phases, three charges (−0.1, +0.1, +0.2 μA·ms/cm²) and two widths (0.2/0.4 ms), with amplitude = charge/width. Onset rounds to the actual solver grid; requested/realized phase and pulse parameters are retained. Stimuli are rectangular, fixed signed charge, and otherwise at the calibrated baseline. Measure the next event in a 45-ms observation window. Advance = sham next time − perturbed next time; positive is advance. If a trial spikes before its last scheduled pulse ends, mark unresolved instead of claiming receipt of the full assigned charge.
5. Held-out paired pulses: three phase pairs (0.23/0.59, 0.31/0.77, 0.15/0.69) not used by single-pulse grid; +0.2/−0.1 charges in both orders with width 0.2 ms. First-order predictions add interpolated single-pulse shifts; composition adjusts the second interpolation phase by the first predicted advance/sham period. Never extrapolate or substitute missing trials. Residual = observed pair shift − predicted shift.
6. Repeat at 0.05 and 0.025 ms, each with its own calibration. Define numerical refinement stability as difference ≤0.15 ms. A sign is distinguishable only if shift magnitude exceeds 0.1 ms and sign agrees under refinement; sign discordance is assessed only when both models have stable, nonzero distinguishable signs. These are predeclared numerical decision limits, not physiological thresholds. Missing outcomes are null, not zero response.
7. Report all requested trials, invalid cases, calibrated parameters, exact spike times, pulse schedules, shams, refinement differences and pair residuals. The data files are measured numerical event records; raw full voltage waveforms are not supplied because the primary quantity is spike timing.

See [PROVENANCE.md](PROVENANCE.md) for code origin and authorship details.

## Actual reference run

- **2/2** calibration settings succeeded. HH measured and LIF fitted rates matched locally within the 2% tolerance (both 68.317677 Hz to six decimals); HH local gain was 2.53547 and 2.53439 Hz per μA/cm² (coarse/fine). LIF same-width secant gain relative errors were 0.0000943116 and 0.0000942311 as fractions (0.009431% and 0.009423%). At fine dt, fitted LIF baseline current was 46.75179 vs HH 10 μA/cm², so the fitted LIF capacitance 22.36006 μF/cm² and leak are illustrative calibration values.
- **288/288** single-pulse trials valid; **24/24** paired trials valid. All 144 single and 12 paired numerical refinement comparisons met the 0.15 ms criterion.
- All **72** fine-grid cross-model comparisons were refinement-stable. Mean absolute cross-model shift difference **0.0194698 ms**, maximum **0.0885950 ms**. **Zero** comparisons had both model signs distinguishable beyond the 0.1 ms uncertainty threshold, so no robust sign comparison can be made; this does not mean zero true differences. The measured chart marks the ±0.1 ms decision limits.
- Fine-grid held-out composition residual MAE **0.00493225 ms** across 12 valid estimates. A small numerical residual is not biological validation.
- The fixed fictional quote-update example maps two synthetic quote changes to the predeclared first held-out pair, not a selected favorable outcome. Both models produced one next detector event, LIF 14.63673 ms and HH 14.60000 ms. Difference −0.03673 ms is below the declared uncertainty; both miss the illustrative deadline 13.905625 ms. It does not establish meaningful divergence and says nothing about actual market events, price prediction, financial performance or trading.

This is a scientifically useful **null/inconclusive timing-disagreement result within the chosen weak-pulse regime and resolution**. It does not prove abstraction equivalence beyond these conditions. Stronger pulses, a finer detector, broader calibration or different models would be a separate preregistered follow-up, not a reason to search for a favorable result here.

## Files

| File | Purpose |
|---|---|
| `atlas.mjs` | Calibration, LIF reference, experimental protocol, aggregation, CLI and report renderer |
| `hh.mjs` | HH RK4 engine and sampled spike detector; origin documented in `PROVENANCE.md` |
| `atlas.test.mjs` | Analytic, pulse timing, interpolation and measured artifact replay checks |
| `PROVENANCE.md`, `LICENSE` | Code origin, authorship and license |
| `results/atlas.json` | Complete actual settings, calibration, sham, raw/derived event rows, paired checks, limits and fictional quote illustration |
| `results/single-pulses.csv` | All requested single-pulse outcomes, including raw event times |
| `results/paired-pulses.csv` | Actual held-out probe timings and observed/predicted residuals |
| `results/refinement.csv`, `paired-refinement.csv`, `comparison.csv` | Full step-refinement and cross-model comparisons |
| `results/phase-response.svg`, `results/phase-response.png`, `results/report.html` | Standalone measured chart, PNG rendering and report |

## Scientific context and limits

- B. Ermentrout (1996), *Type I membranes, phase resetting curves, and synchrony*: [DOI](https://doi.org/10.1162/neco.1996.8.5.979).
- Reyes/Fetz and related phase-response work discussed by the authors of *Phase-Response Curves Give the Responses of Neurons to Transient Inputs*, [DOI](https://doi.org/10.1152/jn.00359.2004).
- Established two-stimulus phase-resetting work: [A generalized phase resetting method for phase-locked modes prediction](https://pmc.ncbi.nlm.nih.gov/articles/PMC5360347/).
- Hodgkin–Huxley classical model: [1952 paper](https://doi.org/10.1113/jphysiol.1952.sp004764). [EPFL Neuronal Dynamics phase-response explanation](https://neuronaldynamics.epfl.ch/online/Ch20.S2.html).
- Public prior art includes [neuron-dynamics](https://github.com/nimaazamii/neuron-dynamics), with LIF/HH, exact updates, firing rates and timestep checks, and [neuromethods repositories](https://github.com/orgs/neuromethods/repositories) including adaptive IF phase-response methods.

The contribution is this specific reproducible calibration/holdout/uncertainty experiment, not global novelty. Deterministic single-compartment simulations are not experimentally grounded target-cell fits, cognitive models, biological diagnoses, market models, price forecasts, or investment advice. No real data, model training, device integration, credentials or external services are involved. This package is released under the MIT License; see `LICENSE`.

