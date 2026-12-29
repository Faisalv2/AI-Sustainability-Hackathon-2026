# Methodology

This explains how the simulation works, what we assumed, and where the results are weak.

## Why the comparison is fair

One order list feeds both systems. Each order has a fixed time, building, starting direction, courier vehicle and personal habits such as reaction time. Background traffic is also shared. The simulation keeps running after the last order until both systems have delivered everything, so the totals cover the same work.

Where we had to choose, we favoured today's system:

- Recipients watch the live tracker and set off so that they arrive with the courier.
- People who don't drive cause no emissions, even when they ride the shuttle.
- Couriers use the gate on their navigation route, which avoids needless driving.

## Traffic

Every road section has a free speed and a capacity. Speed falls in a straight line as the section fills (the Greenshields model), and never drops below 12% of the free speed. A section is filled by background traffic and by the simulated vehicles, counted as 1 for a car and 0.4 for a motorcycle.

Vehicles follow the fastest route to their destination, updated every 30 seconds. At a gate, delay is `12 x r / (1 - r)` seconds, where `r` is how busy the gate is. This has the shape of a simple queue: small when quiet, steep when nearly full. Every vehicle at the gate counts: couriers, recipients' cars and scooters.

Each side of a gate has room for five cars (or the same space in motorcycles). Vehicles that do not fit stand in the road they came by. They take up space there, so traffic behind them slows down and other drivers may choose another way. The space for five cars is our assumption, and it is the same in both systems.

## The dispatcher

**First choice.** When a courier enters the map, the dispatcher looks at every open gate. For each gate it takes the five best-placed scooters and tries every position for the pick-up and drop-off in their stop lists. Impossible options, such as overloading a scooter, are skipped. So are gates that would send the courier more than 2 km beyond the usual route, because couriers would not accept that. The limit is a slider. For very long lists only the last part is searched.

Each option gets a cost in seconds:

| Part of the cost | Weight |
|---|---|
| One second of scooter time | 0.6 |
| One second of courier time | 0.6 |
| One second an order spends between gate and recipient | 0.25 |
| One second past 20 minutes from the courier entering the map | 2 |
| One gram of CO2 | 0.5, times the carbon slider |

These weights are our judgement, not measured values. The cheapest option wins.

**Re-planning.** Every 20 seconds the dispatcher takes two to four related orders out of the plan and inserts them again. It keeps the change only if the total cost falls by more than 10 seconds. This method is called large-neighbourhood search.

**Learned arrival times.** The simulation gives each gate a hidden security delay. The dispatcher never sees it. A small regression, updated after every handover (recursive least squares), learns to predict arrival from drive time, visible gate load and which gate it is. At a typical peak it cuts the average error from 58 to 16 seconds. This is the only part that is machine learning. It is trained only on simulated handovers.

**Forecast.** Exponential smoothing estimates the next few minutes of arrivals and sends idle scooters towards busy gates. In our tests it made no clear difference: the saving is 53% with it and 52% without.

## Emissions

Fuel use has a part for distance and a part for time with the engine running, so congestion and waiting both cost fuel.

| Vehicle | Per km | Per hour with engine on | At 40 km/h |
|---|---|---|---|
| Car | 0.0775 L | 1.14 L | 10.6 L/100 km |
| Motorcycle or petrol scooter | 0.0195 L | 0.20 L | 2.45 L/100 km |

Petrol gives 2.348 kg CO2 per litre ([US EPA](https://epa.gov/greenvehicles/greenhouse-gas-emissions-typical-passenger-vehicle-0): 8,887 g per US gallon). The car figure matches the EPA average of about 400 g per mile. The idling rate is from [Argonne National Laboratory](https://afdc.energy.gov/files/pdfs/argonne_idling_handout.pdf). Motorcycle use follows [published 125cc averages](https://www.nimblefins.co.uk/node/557). The electric option assumes 0.045 kWh/km and 0.49 kg CO2 per kWh. We have not found a source for those two numbers.

**Check by hand.** At a typical peak, a recipient's car trip averages 3.0 km there and back and 0.89 kg CO2. With 102 trips that is about 91 kg, half of today's 181 kg. The coordinated system removes those trips, adds about 1 km of scooter travel per order (12 kg in total), and shortens courier trips (16 kg less).

## Demand

We have no delivery records from Qatar University. As a rough check on the "typical" level:

- Qatar Development Bank estimates about [200,000 food and grocery marketplace orders a day](https://www.qdb.qa/-/media/qdbapp/publications-pdf/sectoral-reports/qdb---ecommerce---english.pdf#page=23).
- Spread over [3.21 million residents](https://www.qatar-tribune.com/article/212590/latest-news/qatars-population-surpasses-321-million-by-end-of-2025), that is about 0.062 per person per day, or about 1,630 a day for 26,174 students.
- If 15% of a day's orders fell in the lunch hour, that would be about 4 per minute. The 15% is our guess, and it assumes students order like the average resident.

The orders-per-minute setting is the peak. Demand rises towards 12:02 and falls again, so an hour at "4" contains about 175 orders.

## Results

Five random runs per row, 60 minutes of orders each. Raw output is in `docs/results`.

| Peak orders per minute | Scooters | Saving, simple rule | Saving, optimiser | Delivery today | Simple rule | Optimiser |
|---|---|---|---|---|---|---|
| 1.5 | 7 | 40% | 48% | 24 min | 43 min | 26 min |
| 4 | 14 | 41% | 53% | 24 min | 40 min | 24 min |
| 6 | 20 | 40% | 52% | 24 min | 39 min | 24 min |
| 10 | 32 | 39% | 52% | 24 min | 39 min | 24 min |
| 15 | 47 | 40% | 54% | 24 min | 39 min | 24 min |

The simple rule uses the navigation gate, batches orders waiting at the same gate, and gives the rest to the scooter with the shortest list.

Traffic at the gates, from the same runs with the optimiser:

| Peak orders per minute | Most cars at one gate, today | Queue delay per visit, today | Coordinated |
|---|---|---|---|
| 1.5 | 2 | 7 s | 6 s |
| 4 | 3 | 9 s | 6 s |
| 6 | 4 | 13 s | 6 s |
| 10 | 10 | 30 s | 7 s |
| 15 | 15 | 52 s | 9 s |

At typical demand about 100 car trips are spread over an hour and six gates, so only a few cars stand at a gate at once. Long queues appear only at higher demand.

## Where the results are weak

1. **Who drives.** We assume 60% of people more than 400 m from the gate drive. At 20% the saving is about 30%. At 0% it is about 9%. Counting cars at two gates for one lunch hour would replace this guess.
2. **Fleet size.** With 6 scooters instead of 14, deliveries take about 49 minutes on average, twice as long as today. The saving is still about 48%.
3. **Extra demand.** If easier delivery made people order about twice as much, the saving would disappear.
4. **Only the mapped area counts.** Driving before and after it is not included.
5. **Costs are not modelled.** Shelves, riders and scooters all cost money.
6. **Cooperation is assumed.** Delivery companies would need to share live courier positions and accept gate instructions.

## Questions judges may ask

**Is this AI?** The gate, scooter and route choices are search and optimisation. The arrival-time model is machine learning. We label each one that way in the app.

**Why not a neural network?** We have no real data to train one. Optimisation can also show the exact cost of each option it rejected.

**Is the result built in?** No. No saving is typed in anywhere. The totals add up fuel for each vehicle, second by second. When we set driving to zero, most of the saving disappears.

**What would you do first at the university?** Count cars at two gates for one lunch hour, then trial one shelf with a few scooters.
