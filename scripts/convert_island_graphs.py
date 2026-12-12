# Converts SkyHanni-REPO constants/island_graphs (MIT) into one compact file keyed by NEU island ids.
#   python -I scripts/convert_island_graphs.py <SkyHanni-REPO>/constants/island_graphs data/island_graphs.json <commit>
# Ending the output in .gz writes it gzipped (that's the copy bundled in the mod, assets/aceclan/island_graphs.json.gz).
import json,math,gzip,sys,collections
src,out=sys.argv[1],sys.argv[2]
M={'HUB':'hub','GOLD_MINES':'mining_1','DEEP_CAVERNS':'mining_2','DWARVEN_MINES':'mining_3','GLACITE_TUNNELS':'mining_3','SPIDER_DEN':'combat_1','CRIMSON_ISLE':'crimson_isle','THE_END':'combat_3','THE_FARMING_ISLANDS':'farming_1','THE_PARK':'foraging_1','WINTER':'winter','DUNGEON_HUB':'dungeon_hub','CRYSTAL_HOLLOWS':'crystal_hollows','THE_RIFT':'rift','BACKWATER_BAYOU':'fishing_1','GALATEA':'foraging_2','LOTUS_ATOLL':'lotus_atoll','TORRHUS_CANYON':'foraging_3','SAFARI':'safari'}
PLACE={'npc','area','small_area','poi','slayer','mines_emissary','crimson_miniboss','end_golem','grind_mobs','grind_ores','grind_crops','fishing_hotspot','sanger_area','pangolin_area','honeyhive','race'}
HOP={'teleport_pad'}
res={}
for f,isl in M.items():
  d=json.load(open(f'{src}/{f}.json'))
  I=res.setdefault(isl,{'p':[],'e':[],'hop':[],'names':[],'_edges':set(),'_glue':[]})
  base=len(I['p'])//3
  idx={k:base+i for i,k in enumerate(d)}
  start=base
  for k,v in d.items():
    x,y,z=(round(float(a)) for a in v['Position'].split(':'))
    I['p']+= [x,y,z]
    tags=set(v.get('Tags',[]))
    if tags&HOP: I['hop'].append(idx[k])
    nm=v.get('Name')
    if nm and 'dev' not in tags and tags&PLACE and not nm.startswith('no_') and not nm.startswith('/'):
      tag=sorted(tags&PLACE)[0]
      I['names'].append([idx[k],nm,tag])
    for m,w in v['Neighbours'].items():
      a,b=sorted((idx[k],idx[m]))
      I['_edges'].add((a,b,max(1,round(w*10))))
  I['_glue'].append((start,len(I['p'])//3))
# glue merged graphs (Glacite Tunnels into Dwarven Mines): link nodes from different source files within 4 blocks
for isl,I in res.items():
  if len(I['_glue'])>1:
    P=I['p']; groups=I['_glue']; added=0; best=(1e9,0,0)
    for gi,(s1,e1) in enumerate(groups):
      for s2,e2 in groups[gi+1:]:
        for i in range(s1,e1):
          for j in range(s2,e2):
            d=math.dist(P[3*i:3*i+3],P[3*j:3*j+3])
            if d<=4: I['_edges'].add((i,j,max(1,round(d*10)))); added+=1
            if d<best[0]: best=(d,i,j)
    if not added and best[0]<25: I['_edges'].add((best[1],best[2],max(1,round(best[0]*10)))); added=1
    print(isl,'glue edges',added,best[0],file=sys.stderr)
  # connectivity report
  n=len(I['p'])//3; adj=collections.defaultdict(list)
  for a,b,w in I['_edges']: adj[a].append(b); adj[b].append(a)
  seen=set(); comps=[]
  for s in range(n):
    if s in seen: continue
    st=[s]; seen.add(s); c=0
    while st:
      u=st.pop(); c+=1
      for v in adj[u]:
        if v not in seen: seen.add(v); st.append(v)
    comps.append(c)
  comps.sort(reverse=True)
  print(isl,n,'nodes',len(I['_edges']),'edges comps',comps[:4],len(comps),file=sys.stderr)
  I['e']=[x for e in sorted(I['_edges']) for x in e]
  del I['_edges'],I['_glue']
doc={'about':'Walking maps of each SkyBlock island from SkyHanni-REPO constants/island_graphs (MIT licence, Copyright (c) 2022 hannibal2), converted for the ACE NPC guide. p = x,y,z per node; e = a,b,weight*10 per edge; hop = teleport pad nodes; names = [node, name, tag].','source_commit':sys.argv[3],'islands':res}
raw=json.dumps(doc,separators=(',',':')).encode()
open(out,'wb').write(gzip.compress(raw,9) if out.endswith('.gz') else raw)
print(len(raw),'raw',len(gzip.compress(raw,9)),'gz',file=sys.stderr)
