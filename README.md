# Isochron Lab
### Phase-response notebook for locally matched HH and LIF neurons

**Question.** If Hodgkin–Huxley (HH) and leaky integrate-and-fire (LIF) models are calibrated to the same tonic firing rate and nearby rate gain, do weak pulses move their next spike by the same amount?

The reference run matched both calibration settings. All 72 fine-grid cross-model single-pulse comparisons passed the numerical refinement check. **None had a response sign distinguishable in both models beyond the declared ±0.10 ms decision limit.** In this regime the experiment cannot establish robust sign disagreement; it does not establish model equivalence.

## Phase-response record

![Measured synthetic phase responses for LIF and HH. Horizontal axis: realized pulse phase as a fraction of each model's sham interval. Vertical axis: next-spike advance in milliseconds. Dotted lines mark the plus and minus 0.10 ms decision limits.](results/phase-response.svg)

*Figure 1. Actual fine-grid responses to a +0.2 μA·ms/cm² pulse, 0.2 ms wide, with solver step 0.025 ms. Positive advance means an earlier next spike. Lines join measured phases for readability. HH crossings are sampled on the solver grid, so its 0.025 ms quantization appears as a jagged trace; it should not be read as a smooth biological curve.*

The complete [single-pulse table](results/single-pulses.csv) also records charges −0.1 and +0.1 μA·ms/cm² and widths 0.2 and 0.4 ms at 12 predeclared phases. Each requested onset is rounded to the solver grid, and both requested and realized settings are retained. A trial begins immediately after its model's sham spike anchor. The outcome is **advance = sham next-spike time − perturbed next-spike time**, in milliseconds. An event is sought within 45 ms; a trial that spikes before its last pulse ends is unresolved rather than treated as having received the full charge. Missing outcomes remain null.

## Calibration ledger

| Check | Reference run |
| --- | --- |
| Tonic rates | HH measured and LIF fitted: **68.317677 Hz** at both step sizes, to six decimals |
| HH local gain | **2.535473** at 0.05 ms; **2.534391 Hz/(μA/cm²)** at 0.025 ms |
| LIF same-width secant gain error | **0.009431%** at 0.05 ms; **0.009423%** at 0.025 ms |
| Successful settings | **2/2** |

HH uses a classical single-compartment model at +10 μA/cm² tonic current and nearby ±0.5 μA/cm² levels. Each calibration run begins at the reference HH state, lasts 400 ms, and uses the final eight intervals only when period coefficient of variation is at most 1.5%. HH events are sampled upward 0 mV crossings.

At each step size, LIF is fitted analytically to the measured HH mean period and centered local rate gain. Its time constant is fixed at 10 ms, refractory period at 2 ms, rest/reset at −65 mV, and threshold at −50 mV; baseline current, leak conductance, and capacitance are solved. The acceptance limits are 2% for rate and 5% for local gain, including a separate same-width secant check of the LIF analytical tangent. First sham intervals must agree within 2% or the calibration is excluded and the failure reported. The fitted baselines are model-specific: at 0.025 ms the LIF current is 46.75179 μA/cm² versus HH's 10 μA/cm², with LIF capacitance 22.36006 μF/cm². These are calibration values, not a claim of physical equivalence. [All parameters and shams](results/atlas.json) are recorded.

## Held-out pulse order

![Measured next-spike advances for three held-out phase pairs in both pulse orders, for LIF and HH at the 0.025 ms solver step. Circles show positive then negative charge; squares show negative then positive charge.](docs/presentation/paired-order.svg)

*Figure 2. Measured fine-grid advances for the held-out pairs 0.23/0.59, 0.31/0.77, and 0.15/0.69 of the sham interval. Each uses +0.2 and −0.1 μA·ms/cm² in both orders, with 0.2 ms width. The horizontal line is zero advance. Exact values and the coarse-step comparison are in [paired-refinement.csv](results/paired-refinement.csv); the [chart generator](docs/presentation/paired-order-chart.mjs) reads that CSV.*

These phases are outside the single-pulse grid. Each pair runs in both charge orders, with pulse onset rounded to the solver step:

```mermaid
flowchart LR
    A["Sham spike anchor"] --> B["Round two held-out phase onsets"]
    B --> C{"Charge order"}
    C --> D["+0.2 then -0.1"]
    C --> E["-0.1 then +0.2"]
    D --> F["Next spike"]
    E --> F
    F --> G["Observed advance and composition residual"]
```

For each pulse, amplitude equals charge divided by the 0.2 ms width. Charge has units μA·ms/cm²; amplitude has units μA/cm². Let `A_q(φ)` denote linear interpolation of the measured single-pulse advance for charge `q` at realized phase `φ`. The paired prediction shifts the second phase using the first predicted advance:

```math
\Delta t_{\mathrm{obs}}=t_{\mathrm{sham}}-t_{\mathrm{pair}},\qquad
\phi_{2,\mathrm{eff}}=\phi_{2}+\frac{A_{q_1}(\phi_1)}{T_{\mathrm{sham}}}
```

```math
\Delta t_{\mathrm{pred}}=A_{q_1}(\phi_1)+A_{q_2}(\phi_{2,\mathrm{eff}}),\qquad
r=\Delta t_{\mathrm{obs}}-\Delta t_{\mathrm{pred}}
```

All times, advances, and residuals are in ms; phases are fractions of the sham interval. Predictions remain null if interpolation would require a missing point or extrapolation.[^pair-limit] The 12 valid fine-grid composition estimates have mean absolute residual **0.00493225 ms**. [Paired-pulses.csv](results/paired-pulses.csv) contains the schedules, spike times, predictions, and residuals.

[^pair-limit]: The ±0.10 ms rule below tests whether an advance has a distinguishable sign across numerical refinement. It is not a decision threshold for residual `r`.

## Numerical-resolution note

The protocol repeats at **0.05 and 0.025 ms**, recalibrating at each step. A refinement difference at most **0.15 ms** is stable. A sign is distinguishable only when its shift magnitude exceeds **0.10 ms** and its sign agrees under refinement; cross-model sign discordance is assessed only when both signs qualify. These are numerical decision rules, not physiological thresholds.

The reference run has **288/288 valid single-pulse trials** and **24/24 valid paired trials** across both steps. All 144 single and 12 paired refinement comparisons met the 0.15 ms rule. On the fine grid, mean absolute cross-model single-pulse difference is **0.0194698 ms**, with maximum **0.0885950 ms**. No comparison passes the both-model sign criterion. [Refinement records](results/refinement.csv), [paired refinement](results/paired-refinement.csv), and [cross-model comparisons](results/comparison.csv) show each outcome. The files supply event times, not full voltage waveforms.

A fixed synthetic quote-update illustration maps two changes to the first predeclared held-out pair. Its next detector event is 14.63673 ms for LIF and 14.60000 ms for HH: a −0.03673 ms difference, below the declared decision limit. Both miss its illustrative 13.905625 ms deadline. This example is a timing analogy; it provides no evidence about actual market events or prediction. Its inputs and outputs are in [atlas.json](results/atlas.json).

## Quick start

Requires Node.js 18+. From the repository root:

```sh
node --test atlas.test.mjs
node atlas.mjs new-results
```

Choose a new output directory for each run; the CLI uses exclusive writes. The checked-in `results/` contains the computed reference run. Open [the standalone report](results/report.html) in a browser or inspect the [SVG](results/phase-response.svg), [PNG](results/phase-response.png), CSVs, and JSON directly. The report contains an inline measured SVG and tables. Browser and screen-reader rendering have not been independently reviewed.

`atlas.mjs` contains the calibration, LIF model, protocol, aggregation, CLI, and report renderer; `hh.mjs` contains the HH RK4 engine and sampled spike detector; `atlas.test.mjs` checks analytic, pulse-timing, interpolation, and measured-artifact replay behavior. [PROVENANCE.md](PROVENANCE.md) records code origin and authorship. [SHA256SUMS.txt](SHA256SUMS.txt) records the reference files.

## Research context

Phase resetting and transient-input response have established prior literature: [Ermentrout (1996)](https://doi.org/10.1162/neco.1996.8.5.979), [phase-response curves for transient inputs](https://doi.org/10.1152/jn.00359.2004), [two-stimulus phase resetting](https://pmc.ncbi.nlm.nih.gov/articles/PMC5360347/), the [original Hodgkin–Huxley paper](https://doi.org/10.1113/jphysiol.1952.sp004764), and the [EPFL Neuronal Dynamics explanation](https://neuronaldynamics.epfl.ch/online/Ch20.S2.html). Public implementation context includes [neuron-dynamics](https://github.com/nimaazamii/neuron-dynamics) and [neuromethods repositories](https://github.com/orgs/neuromethods/repositories). The specific calibration, holdout, and uncertainty protocol here makes a bounded computational comparison; it makes no global novelty or biological validation claim. A stronger-pulse or finer-detector study would require its own predeclared protocol.

Code is released under the [MIT License](LICENSE). The computational records use synthetic inputs, with no experimental recordings, external datasets, device integration, model training, or external services.
