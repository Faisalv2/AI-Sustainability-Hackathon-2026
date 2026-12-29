"""Adds this session's entries to the organisers' AI usage log. Usage: python3 tools/make_ai_log.py <template.xlsx> <output.xlsx>"""
import sys, openpyxl
from openpyxl.styles import Alignment
T = 'Team to add: what you checked or decided. '
rows = [
 ('11:48', 'Asked for a working simulation comparing today\'s gate collection with coordinated scooter delivery, with full technical freedom', 'A plan and a road graph of the campus built from OpenStreetMap data', 'Claude left out Gates 2, 5 and 6 in the map data because they belong to another site. ' + T, 'Yes'),
 ('11:57', 'Same request: simulation engine and dispatcher', 'First running version', 'It reported 354 deliveries for 185 orders. Claude found the double counting in its own output and fixed it. ' + T, 'Partly'),
 ('11:58', 'Same request: fair comparison', 'A baseline where couriers drove to the gate nearest the building', 'Rejected as unfair to today\'s system. Couriers now use the gate on their navigation route. The saving in the test run fell from 60% to 55%. ' + T, 'Partly'),
 ('12:00', 'Same request: intelligence and measurements', 'Optimiser, learned arrival-time model, forecast, and experiments with 5 random runs per setting', 'Tests showed the forecast adds no clear benefit, and this is stated in the app. ' + T, 'Yes'),
 ('12:03', 'Same request: interface for a live demo', 'Two live maps, controls, decision explanations, Results and How it works pages', T, 'Yes'),
 ('12:06', 'Same request: reliability', 'Automated tests, 14 by the end', 'One test found 4 of 127 orders lost when settings change mid-run. Claude fixed the cause. ' + T, 'Yes'),
 ('12:09', 'Same request: check the decisions make sense', 'A dispatcher that had one courier drive 11.6 km in and out, when another open gate needed only 2.4 km', 'Claude spotted this in a screenshot of the stress test and limited detours to 2 km beyond the usual route. In that run the saving rose from 47% to 53%. ' + T, 'Yes'),
 ('12:10', 'Same request: documentation', 'README, methodology, change record and this log', T, 'Yes'),
 ('12:11', 'Pitch slides (drafted by Claude without a direct request from the team)', 'Draft of the five slides in the organisers\' template', T, 'Partly'),
 ('12:26', 'Asked for a less crowded main page, motorbike and scooter icons, and the team logo and colours', 'Redesigned interface', 'The team judged the first interface too congested and set the new direction. ' + T, 'Yes'),
 ('12:38', 'Pointed out that traffic at the gates from cars collecting orders was not shown, and asked for a fix', 'Standing vehicles now slow the approach road. Car queues, car counts and congestion appear on both maps', 'Faisal found this gap. Claude had left it out of the road model and mostly hidden it on the map. All experiments were repeated and the saving stayed at 53%. ' + T, 'Yes')]
wb = openpyxl.load_workbook(sys.argv[1]); ws = wb['AI Usage Log']
r = 2
while any(ws.cell(r, c).value for c in range(1, 8)): r += 1
for time, ask, gave, changed, used in rows:
    for c, v in enumerate((time, 'Faisal Elbadri', 'Claude (Claude Code, Opus 5.6)', ask, gave, changed, used), 1):
        ws.cell(r, c).value = v; ws.cell(r, c).alignment = Alignment(wrap_text=True, vertical='top')
    r += 1
wb.save(sys.argv[2])
