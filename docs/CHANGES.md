# Development record, 29 December 2026

Times are Qatar time. Each entry matches a commit in the Git history. The code was written by Claude (Claude Code) at Faisal's request.

| Time | Change |
|---|---|
| 11:57 | Road graph from map data, first engine and dispatcher |
| 11:58 | Fixed double-counted walkers and the unfair choice of gate |
| 12:00 | Learned arrival model, fairer recipient behaviour, batch experiments |
| 12:03 | Side-by-side interface, results and method pages |
| 12:06 | Automated tests, fixed orders lost when scooters are withdrawn |
| 12:10 | Limit on courier detours, all experiments repeated, documentation |
| 12:30 | Simpler main page after Faisal's review: details moved behind toggles, motorbike and scooter icons, Nebulium logo and colours |
| 12:50 | Traffic at the gates after Faisal's review: standing vehicles slow the approach road, car queues and congestion shown on both maps, all experiments repeated |

## Mistakes the AI made, and how they were fixed

**1. More orders delivered than placed.** The first run reported 354 deliveries out of 185 orders. People who walked were marked as finished on several seconds in a row. The code now skips finished orders, and it stops with an error if any order is completed twice.

**2. A comparison that flattered our idea.** The first version sent today's couriers to the gate nearest the building, even when that meant driving around the campus. Courier distance was 1,595 km for 185 orders. Real couriers follow navigation to the building and are stopped at the gate on that route. After the change, courier distance fell to 818 km, and today's CO2 fell from 219 to 198 kg in the same run. The saving in that run dropped from 60% to 55%.

**3. People who waited too long to leave.** Recipients set off only when the courier was three minutes away, even with a long walk ahead. Couriers waited 8.6 minutes on average, which made today's system look worse than it is. Recipients now time their trip using the tracker, and people far away can use the shuttle. The wait fell to 5.3 minutes in the same run.

**4. Lost orders.** A test that changes settings in the middle of a run found 4 of 127 orders missing. When a re-planning attempt was rejected, the plan of a scooter being withdrawn was not put back. It is now restored. The default results did not change.

**5. Wrong gates.** The map data contains points named Gate 2, Gate 5 and Gate 6. They belong to a separate site east of the campus, so we did not use them. Only Gate 1 is numbered on the campus itself, and the other gates have compass names until the team confirms the official numbers.

**6. A silly detour.** In the stress test, the dispatcher had a courier drive 11.6 km in and out to use the upper west gate, when Gate 1 needed only 2.4 km. It had correctly minimised the cost we gave it, but no courier would agree. We added a limit of 2 km beyond the usual route. In the same stress run, courier distance went from 337 km more than today to 343 km less, and the saving rose from 47% to 53%. All results were then recalculated.

**7. Gate traffic that was missing.** Faisal noticed that the prototype did not show the traffic caused by cars collecting orders. Those cars did add to the delay at the gate, but once they stopped they took up no space on the road, and the map mostly hid them behind waiting couriers. Campus scooters also left the gate count at once, which slightly favoured our idea. Now every vehicle counts until it leaves, and those that do not fit at the gate slow the road behind them. The rule is the same in both systems. The saving at a typical peak stayed at 53%. In the stress test, today's queue delay is 52 seconds per visit against 9 with coordination.

## Tested and reported as it is

Sending idle scooters to busy gates by forecast made no clear difference (53% with it, 52% without). We kept it and say so on the Results page.
