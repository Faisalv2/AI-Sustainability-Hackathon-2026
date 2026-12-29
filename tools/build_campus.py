"""Turns raw map extracts into data/campus.js, the road graph the simulation runs on.

Input : Overture Maps extracts (roads, buildings) for Qatar University. Overture's
        road and building layers here come from OpenStreetMap (ODbL licence).
Output: data/campus.js. Distances are metres, origin at the campus centre, y points north.
Usage : python3 tools/build_campus.py <folder with segment.json building.json land_use.json>
"""
import json, math, sys
import networkx as nx
from shapely.geometry import shape, Point, LineString, Polygon
from shapely.ops import substring, transform, unary_union

SRC = sys.argv[1].rstrip('/') + '/'
LON0, LAT0 = 51.4885, 25.3755
KX, KY = 111320 * math.cos(math.radians(LAT0)), 110574
xy = lambda lon, lat: ((lon - LON0) * KX, (lat - LAT0) * KY)
proj = lambda g: transform(lambda x, y, z=None: ((x - LON0) * KX, (y - LAT0) * KY), g)
name = lambda r: (r.get('names') or {}).get('primary')

# Free-flow speed (km/h) and jam density (car units per metre and direction) by road class: modelling assumptions.
CLASS = {'motorway': (80, .26), 'primary': (60, .26), 'secondary': (50, .20), 'tertiary': (50, .15),
         'unclassified': (40, .13), 'residential': (30, .12), 'service': (20, .12)}

# Entrances visible in the map data as barrier-controlled roads crossing the campus edge.
# Only Gate 1 is numbered in the map data; the others carry compass names on purpose.
GATES = [('G1', 'Gate 1 (South-east)', 51.4946, 25.3682, 1.25), ('NE', 'North-east gate', 51.49400, 25.38025, 1.0),
         ('N', 'North gate', 51.48535, 25.3852, .85), ('WU', 'West gate (upper)', 51.4796, 25.3764, .8),
         ('WL', 'West gate (lower)', 51.4797, 25.3727, .7), ('SW', 'South-west gate', 51.4795, 25.3643, .55)]
# (id, label, lon, lat, relative demand weight). Weights are hypothetical.
BUILDINGS = [
 ('C01','Arts & Sciences, women (C01)',51.49013,25.37099,12), ('C04',"Main Women's Building (C04)",51.49038,25.37348,8),
 ('B05',"Main Men's Building (B05)",51.49172,25.37428,6), ('BCR','Corridors A-J (BCR)',51.49077,25.37434,6),
 ('B04','Offices Building (B04)',51.49141,25.37324,3), ('B01','Higher Administration (B01)',51.49251,25.37374,3),
 ('B03','IT Services (B03)',51.49291,25.37451,2), ('B13','Library (B13)',51.4898,25.37707,11),
 ('H07','Engineering (H07)',51.48768,25.37899,12), ('H10','Research Complex (H10)',51.48986,25.37972,4),
 ('A06',"Men's Foundation (A06)",51.4917,25.37859,4), ('A05','Administrative Affairs (A05)',51.4922,25.37764,3),
 ('MED','College of Medicine',51.49244,25.3804,4), ('HLT','Medicine & Health Sciences',51.4838,25.38197,5),
 ('I06','Pharmacy, Ibn Al Baitar (I06)',51.48205,25.3812,5), ('I11','Student Affairs (I11)',51.48441,25.37718,8),
 ('I10','College of Education (I10)',51.48303,25.37572,7), ('I09','College of Law (I09)',51.48113,25.3755,5),
 ('REG','Admission & Registration',51.48765,25.37621,3), ('HSG','Campus housing (south-west)',51.4846,25.3692,7)]
OUTLETS = ['I11', 'B13', 'C04', 'H07']   # assumed pick-up points of today's on-campus deliveries
ZONES = [('NW','North-west',51.4770,25.3815,.22), ('N','North',51.4945,25.3912,.18),
         ('E','East',51.5075,25.3773,.24), ('SE','South-east',51.4950,25.3610,.24), ('SW','South-west',51.4790,25.3605,.12)]

land = json.load(open(SRC + 'land_use.json'))
unis = [proj(shape(r['geometry'])) for r in land if r['class'] == 'university']
campus = max(unis, key=lambda g: g.area if g.contains(Point(*xy(51.4898, 25.377))) else 0)
# The mapped campus outline stops just short of the south-west access road, so that strip is added.
campus = unary_union([campus, Polygon([xy(51.47935, 25.3637), xy(51.4868, 25.3637), xy(51.4868, 25.3665), xy(51.47935, 25.3665)])])
bbox = Polygon([xy(51.440, 25.340), xy(51.540, 25.340), xy(51.540, 25.420), xy(51.440, 25.420)])
view = campus.buffer(60)

G = nx.MultiDiGraph()
pos = {}
def add(u, v, geom, cls, a, b):
    G.add_edge(u, v, geom=geom, cls=cls)

for r in json.load(open(SRC + 'segment.json')):
    cls = r['class']
    if r['subtype'] != 'road' or cls not in CLASS: continue
    if r.get('subclass') == 'parking_aisle': continue
    g = proj(shape(r['geometry']))
    if g.geom_type != 'LineString' or not g.intersects(bbox): continue
    if cls in ('service', 'residential') and not g.intersects(campus): continue
    fwd = bwd = True
    for a in r.get('access_restrictions') or []:
        w = a.get('when') or {}
        if a['access_type'] == 'denied' and not a.get('between') and not w.get('mode') and not w.get('using'):
            if w.get('heading') == 'backward': bwd = False
            if w.get('heading') == 'forward': fwd = False
    cs = sorted(r['connectors'], key=lambda c: c['at'])
    for c0, c1 in zip(cs, cs[1:]):
        if c1['at'] - c0['at'] < 1e-7: continue
        s = substring(g, c0['at'], c1['at'], normalized=True)
        u, v = c0['connector_id'], c1['connector_id']
        pos[u], pos[v] = s.coords[0], s.coords[-1]
        if fwd: add(u, v, s, cls, 0, 0)
        if bwd: add(v, u, LineString(list(s.coords)[::-1]), cls, 0, 0)

inside = lambda geom: campus.contains(geom.interpolate(.5, normalized=True))
for u, v, k, d in G.edges(keys=True, data=True): d['inside'] = inside(d['geom']); d['len'] = d['geom'].length

def nearest(lon, lat, nodes):
    p = xy(lon, lat); return min(nodes, key=lambda n: math.dist(p, pos[n]))

# Campus vehicles must be able to drive from anywhere to anywhere inside the campus.
Gin = nx.MultiDiGraph(); Gin.add_edges_from((u, v, k, d) for u, v, k, d in G.edges(keys=True, data=True) if d['inside'])
core = max(nx.strongly_connected_components(Gin), key=len)
gate_node = {g[0]: nearest(g[2], g[3], core) for g in GATES}
for g in GATES: print(g[0], 'snapped', round(math.dist(xy(g[2], g[3]), pos[gate_node[g[0]]])), 'm')

# Gate roads are divided: without a turning bay a driver who reaches the barrier could only turn
# around at a roundabout inside the campus. A short two-way link across the median models that bay.
for gid, t in gate_node.items():
    for n in sorted(core | {x for x in G if not G.nodes[x].get('c')}, key=lambda n: math.dist(pos[n], pos[t]))[1:]:
        d = math.dist(pos[n], pos[t])
        if d > 60: break
        geom = LineString([pos[t], pos[n]])
        opposite = not (nx.has_path(G, t, n) and nx.shortest_path_length(G, t, n, weight='len') < 90) or not (nx.has_path(G, n, t) and nx.shortest_path_length(G, n, t, weight='len') < 90)
        if opposite and d > 5:
            add(t, n, geom, 'service', 0, 0); add(n, t, LineString([pos[n], pos[t]]), 'service', 0, 0)
            for a, b in ((t, n), (n, t)):
                for k in G[a][b]:
                    if 'len' not in G[a][b][k]: G[a][b][k].update(inside=True, len=d)
            core |= {n}

# External drivers may use outside roads plus the last 230 m up to a gate, never the campus interior.
zone_in, zone_out, approach = {}, {}, set()
out_nodes = {n for u, v, d in G.edges(data=True) if not d['inside'] for n in (u, v)}
for z in ZONES:
    p = xy(z[2], z[3]); near = sorted(out_nodes, key=lambda n: math.dist(p, pos[n]))[:60]
    big = [n for n in near if any(d['cls'] in ('motorway', 'primary', 'secondary', 'unclassified') for *_, d in list(G.in_edges(n, data=True)) + list(G.out_edges(n, data=True)))]
    zone_in[z[0]] = next(n for n in big if all(nx.has_path(G, n, t) for t in gate_node.values()))
    zone_out[z[0]] = next(n for n in big if all(nx.has_path(G, t, n) for t in gate_node.values()))
def near_gate(geom):
    m = geom.interpolate(.5, normalized=True)
    return min(math.dist((m.x, m.y), pos[t]) for t in gate_node.values()) < 230
for u, v, k, d in G.edges(keys=True, data=True): d['ext'] = (not d['inside']) or near_gate(d['geom'])
H = nx.MultiDiGraph(); H.add_nodes_from(G); H.add_edges_from((u, v, k, d) for u, v, k, d in G.edges(keys=True, data=True) if d['ext'])
for z in ZONES:
    p = xy(z[2], z[3]); near = sorted(out_nodes, key=lambda n: math.dist(p, pos[n]))[:80]
    big = [n for n in near if any(d['cls'] in ('motorway', 'primary', 'secondary', 'unclassified') for *_, d in list(G.in_edges(n, data=True)) + list(G.out_edges(n, data=True)))]
    zone_in[z[0]] = next(n for n in big if all(nx.has_path(H, n, t) for t in gate_node.values()))
    zone_out[z[0]] = next(n for n in big if all(nx.has_path(H, t, n) for t in gate_node.values()))
# Keep outside roads that lie on, or close to, a sensible route between a map edge and a gate.
wlen = lambda u, v, ds: min(d['len'] / CLASS[d['cls']][0] for d in ds.values())
F = {n: nx.single_source_dijkstra_path_length(H, n, weight=wlen) for n in set(zone_in.values()) | set(gate_node.values())}
Hr = H.reverse(); R = {n: nx.single_source_dijkstra_path_length(Hr, n, weight=wlen) for n in set(zone_out.values()) | set(gate_node.values())}
pairs = [(a, t) for a in zone_in.values() for t in gate_node.values()] + [(t, b) for b in zone_out.values() for t in gate_node.values()]
def sensible(u, v, d):
    c = d['len'] / CLASS[d['cls']][0]
    return any(F[a].get(u, 1e9) + c + R[b].get(v, 1e9) <= 1.12 * F[a][b] for a, b in pairs)
for u, v, k, d in G.edges(keys=True, data=True):
    d['int'] = d['inside'] and u in core and v in core
    d['ext'] = d['ext'] and sensible(u, v, d)

bnode = {b[0]: nearest(b[2], b[3], core) for b in BUILDINGS}
key = set(gate_node.values()) | set(bnode.values()) | set(zone_in.values()) | set(zone_out.values())

# Keep only what vehicles can use, then merge chains of points between junctions.
drop = [(u, v, k) for u, v, k, d in G.edges(keys=True, data=True) if not (d['ext'] or d['int'])]
G.remove_edges_from(drop)
G.remove_nodes_from([n for n in list(G) if G.degree(n) == 0])
changed = True
while changed:
    changed = False
    for n in list(G):
        if n in key: continue
        ins, outs = list(G.in_edges(n, keys=True, data=True)), list(G.out_edges(n, keys=True, data=True))
        nb = {e[0] for e in ins} | {e[1] for e in outs}
        if len(nb) != 2 or n in nb or len(ins) != len(outs) or len(ins) > 2: continue
        pairs = [(i, o) for i in ins for o in outs if i[0] != o[1]]
        if len(pairs) != len(ins): continue
        sig = lambda d: (d['cls'], d['ext'], d['int'])
        if any(sig(i[3]) != sig(o[3]) for i, o in pairs): continue
        for i, o in pairs:
            d = dict(i[3]); d['geom'] = LineString(list(i[3]['geom'].coords) + list(o[3]['geom'].coords)[1:]); d['len'] = i[3]['len'] + o[3]['len']
            G.add_edge(i[0], o[1], **d)
        G.remove_node(n); changed = True

ids = {n: i for i, n in enumerate(G.nodes)}
r1 = lambda p: [round(p[0], 1), round(p[1], 1)]
edges = [[ids[u], ids[v], round(d['len'], 1), d['cls'], int(d['ext']), int(d['int']), [r1(p) for p in d['geom'].simplify(1).coords]] for u, v, d in G.edges(data=True)]
shapes = []
for r in json.load(open(SRC + 'building.json')):
    g = proj(shape(r['geometry']))
    for q in getattr(g, 'geoms', [g]):
        if q.geom_type == 'Polygon' and q.area > 250 and view.contains(q.centroid): shapes.append([r1(p) for p in q.simplify(1.5).exterior.coords])
out = dict(source='Overture Maps 2026-12-16 (roads and buildings from OpenStreetMap contributors, ODbL)', origin=[LON0, LAT0],
  classes={k: dict(kmh=v[0], jam=v[1]) for k, v in CLASS.items()}, nodes=[r1(pos[n]) for n in G.nodes], edges=edges,
  gates=[dict(id=g[0], name=g[1], node=ids[gate_node[g[0]]], load=g[4]) for g in GATES],
  buildings=[dict(id=b[0], name=b[1], node=ids[bnode[b[0]]], at=r1(xy(b[2], b[3])), weight=b[4]) for b in BUILDINGS],
  outlets=OUTLETS, zones=[dict(id=z[0], name=z[1], inNode=ids[zone_in[z[0]]], outNode=ids[zone_out[z[0]]], weight=z[4]) for z in ZONES],
  boundary=[r1(p) for p in campus.simplify(5).exterior.coords], shapes=shapes)
s = 'var CAMPUS = ' + json.dumps(out, separators=(',', ':'), ensure_ascii=False) + ';\nif (typeof module !== "undefined") module.exports = CAMPUS;\n'
open('data/campus.js', 'w').write(s)
print('nodes', len(G), 'edges', len(edges), 'buildings drawn', len(shapes), 'KB', len(s) // 1024)
for b in BUILDINGS: print(b[0], round(math.dist(xy(b[2], b[3]), pos[bnode[b[0]]])), end=' | ')
