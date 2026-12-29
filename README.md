# Campus Handover

<img src="assets/nebulium-logo.png" alt="Nebulium logo" width="96">

An interactive simulation of coordinated food delivery for campuses with restricted access, using Qatar University as the pilot case. Built by team Nebulium for the AI Sustainability Hackathon 2026, Sustainable Mobility track.

It runs two versions of the same lunch hour side by side:

- **Today:** external couriers are stopped at a campus gate, and recipients walk or drive there to collect.
- **Coordinated:** a dispatcher tells each courier which gate to use, and campus scooters carry several orders at once to the buildings, together with the on-campus deliveries they already make.

Both versions get identical orders, traffic and couriers. In simulation, coordination cuts CO2 by about 53% at a typical lunch peak (range 49 to 55% over five random runs) with about the same delivery time. **All demand figures are hypothetical**, and the saving depends strongly on how many people drive to the gate. See [docs/METHODOLOGY.md](docs/METHODOLOGY.md).

## Run it

Open `index.html` in Chrome, Edge, Firefox or Safari. There is nothing to install and no internet connection is needed.

For the tests and experiments you need Node 18 or newer:

```
node --test                          # 14 checks, about 20 seconds
node tools/experiment.js demand 5    # demand levels, 5 random runs each
node tools/build_results.js          # refresh the Results page from docs/results
```

`tools/experiment.js` also accepts `carshare`, `ablation`, `fleet` and `traffic`.

## A three-minute demo

1. **Start on Typical.** Point at the orange cars on the left map, and the orange number at a gate when they queue there. There are none on the right. Choose Stress to see the gates overflow.
2. **Open "Compare the gates"** under Latest decision. It compares the gates for the latest order: courier distance, added scooter distance, arrival time and total cost. Click any line in the Decision log to follow that order on the map.
3. **Click Gate 1 to close it.** Couriers already on the way are redirected, and the Decision log shows the new plans.
4. **Press Skip to the end.** The final figure appears once both systems have delivered every order.
5. **Open Adjust settings, choose Simple rule** and skip to the end again. This shows what the optimiser adds beyond just using scooters.
6. **Open Results** and show the chart of how many people drive. It is the assumption judges should question.

## What is in the folder

| Path | Purpose |
|---|---|
| `src/engine.js` | Roads, traffic, demand, vehicles, gates, fuel and both worlds. All assumptions are at the top |
| `src/dispatcher.js` | Gate and scooter choice, re-planning, the learned arrival model, the forecast |
| `src/map.js`, `src/icons.js`, `src/ui.js`, `src/pages.js` | Drawing, vehicle icons, controls, Results and How it works pages |
| `data/campus.js` | Road graph, gates and buildings, made by `tools/build_campus.py` from map data |
| `docs/results/` | Raw output of every experiment run |
| `tests/` | Checks on fairness, order counts, capacity, access rules and CO2 arithmetic |
| `docs/CHANGES.md` | What changed during the day, including the mistakes found and fixed |

## Map data

Roads, gates and buildings come from OpenStreetMap contributors through the Overture Maps release of 16 December 2026, under the [Open Database License](https://www.openstreetmap.org/copyright).
