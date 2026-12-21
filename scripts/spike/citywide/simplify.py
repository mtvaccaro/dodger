import json, math, sys
src, outdir = sys.argv[1], sys.argv[2]
d = json.load(open(src))
KX = 111320*math.cos(math.radians(40.7)); KY = 110540
def dp(pts, tol):
    if len(pts) < 3: return pts
    keep = [False]*len(pts); keep[0]=keep[-1]=True
    stack=[(0,len(pts)-1)]
    while stack:
        a,b = stack.pop()
        ax,ay = pts[a][0]*KX, pts[a][1]*KY; bx,by = pts[b][0]*KX, pts[b][1]*KY
        dx,dy=bx-ax,by-ay; l=math.hypot(dx,dy) or 1e-9
        best,bi=0,-1
        for i in range(a+1,b):
            px,py=pts[i][0]*KX,pts[i][1]*KY
            dd=abs(dy*(px-ax)-dx*(py-ay))/l
            if dd>best: best,bi=dd,i
        if best>tol: keep[bi]=True; stack+= [(a,bi),(bi,b)]
    return [p for p,k in zip(pts,keep) if k]
for f in d['features']:
    name=f['properties']['boroname'].lower().replace(' ','-')
    polys=[poly[0] for poly in f['geometry']['coordinates']]
    polys.sort(key=len, reverse=True)
    out=[]
    for r in polys:
        if len(r)<200: continue  # skip tiny islands
        s=dp([[round(x,6),round(y,6)] for x,y in r[:-1]], 15)
        out.append(s)
    json.dump(out, open(f'{outdir}/{name}.json','w'))
    print(name, [len(r) for r in out])
