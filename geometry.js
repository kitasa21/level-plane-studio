// Exact 2D polygon boolean union via planar segment subdivision and half-edge tracing.
// Handles overlapping interiors, collinear/touching grid edges, concave polygons, circles, and N>=2 inputs.

function polySignedArea(pts){
 let sum=0;
 for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length];sum+=a.x*b.y-b.x*a.y}
 return sum/2;
}

function cleanRing(raw,eps=1e-6){
 let pts=[];
 for(const p of raw){
  if(!pts.length||Math.hypot(p.x-pts[pts.length-1].x,p.y-pts[pts.length-1].y)>eps)pts.push({x:p.x,y:p.y});
 }
 while(pts.length>1&&Math.hypot(pts[0].x-pts[pts.length-1].x,pts[0].y-pts[pts.length-1].y)<=eps)pts.pop();
 let changed=true;
 while(changed&&pts.length>=3){
  changed=false;
  const next=[];
  for(let i=0;i<pts.length;i++){
   const prev=pts[(i-1+pts.length)%pts.length],curr=pts[i],nxt=pts[(i+1)%pts.length];
   const ax=curr.x-prev.x,ay=curr.y-prev.y,bx=nxt.x-curr.x,by=nxt.y-curr.y;
   const la=Math.hypot(ax,ay),lb=Math.hypot(bx,by);
   if(la<=eps||lb<=eps){changed=true;continue}
   const cross=Math.abs(ax*by-ay*bx)/(la*lb);
   const dot=(ax*bx+ay*by)/(la*lb);
   if(cross<1e-5&&dot>0){changed=true;continue}
   next.push(curr);
  }
  pts=next;
 }
 return pts;
}

function normalizePolygon(raw){
 const pts=cleanRing(raw,1e-6);
 if(pts.length<3)return null;
 const area=polySignedArea(pts);
 if(Math.abs(area)<1e-8)return null;
 return area<0?pts.reverse():pts;
}

function pointInPolygon(p,poly){
 let inside=false;
 for(let i=0,j=poly.length-1;i<poly.length;j=i++){
  const a=poly[i],b=poly[j];
  if((a.y>p.y)!==(b.y>p.y)){
   const xInt=a.x+(p.y-a.y)*(b.x-a.x)/(b.y-a.y);
   if(p.x<xInt)inside=!inside;
  }
 }
 return inside;
}

function pointOnSegmentDist(p,a,b){
 const dx=b.x-a.x,dy=b.y-a.y,len2=dx*dx+dy*dy;
 if(len2<1e-16)return Math.hypot(p.x-a.x,p.y-a.y);
 const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/len2));
 return Math.hypot(p.x-(a.x+t*dx),p.y-(a.y+t*dy));
}

function segmentSplitParams(a,b,c,d,eps=1e-7){
 const rx=b.x-a.x,ry=b.y-a.y,sx=d.x-c.x,sy=d.y-c.y;
 const lenA=Math.hypot(rx,ry),lenC=Math.hypot(sx,sy);
 if(lenA<eps||lenC<eps)return{tA:[],tC:[]};
 const denom=rx*sy-ry*sx;
 const qpx=c.x-a.x,qpy=c.y-a.y;
 const tA=[],tC=[];
 if(Math.abs(denom)>eps*lenA*lenC){
  const t=(qpx*sy-qpy*sx)/denom;
  const u=(qpx*ry-qpy*rx)/denom;
  const tolA=eps/lenA,tolC=eps/lenC;
  if(t>=-tolA&&t<=1+tolA&&u>=-tolC&&u<=1+tolC){
   tA.push(Math.max(0,Math.min(1,t)));
   tC.push(Math.max(0,Math.min(1,u)));
  }
 }else{
  // Parallel: check collinearity via perpendicular distance
  const perp=Math.abs(qpx*ry-qpy*rx)/lenA;
  if(perp<=eps*10){
   const lenA2=rx*rx+ry*ry,lenC2=sx*sx+sy*sy;
   for(const p of [c,d]){
    const t=((p.x-a.x)*rx+(p.y-a.y)*ry)/lenA2;
    if(t>=-eps/lenA&&t<=1+eps/lenA)tA.push(Math.max(0,Math.min(1,t)));
   }
   for(const p of [a,b]){
    const u=((p.x-c.x)*sx+(p.y-c.y)*sy)/lenC2;
    if(u>=-eps/lenC&&u<=1+eps/lenC)tC.push(Math.max(0,Math.min(1,u)));
   }
  }
 }
 return{tA,tC};
}

function roundCoord(v){
 const r=Math.round(v);
 if(Math.abs(v-r)<1e-5)return r===0?0:r;
 return +v.toFixed(4);
}

function unionPolygons(rawPolygons){
 if(!Array.isArray(rawPolygons)||rawPolygons.length<2)return{ok:false,reason:'need_multiple',message:'请至少选择 2 个图形进行合并'};
 const polys=[];
 for(const raw of rawPolygons){
  const norm=normalizePolygon(raw);
  if(!norm)return{ok:false,reason:'invalid_polygon',message:'所选图形包含无效轮廓，无法合并'};
  polys.push(norm);
 }
 // 1. Collect all segments with bounding boxes
 const segs=[];
 for(let pi=0;pi<polys.length;pi++){
  const poly=polys[pi];
  for(let i=0;i<poly.length;i++){
   const a=poly[i],b=poly[(i+1)%poly.length];
   segs.push({a,b,poly:pi,minX:Math.min(a.x,b.x),maxX:Math.max(a.x,b.x),minY:Math.min(a.y,b.y),maxY:Math.max(a.y,b.y),splits:[0,1]});
  }
 }
 // 2. Compute all pairwise intersections / collinear split points
 const pad=1e-5;
 for(let i=0;i<segs.length;i++){
  const si=segs[i];
  for(let j=i+1;j<segs.length;j++){
   const sj=segs[j];
   if(si.maxX+pad<sj.minX||sj.maxX+pad<si.minX||si.maxY+pad<sj.minY||sj.maxY+pad<si.minY)continue;
   const {tA,tC}=segmentSplitParams(si.a,si.b,sj.a,sj.b);
   for(const t of tA)si.splits.push(t);
   for(const u of tC)sj.splits.push(u);
  }
 }
 // 3. Spatial vertex welding
 const weldEps=1e-5;
 const vertices=[];
 const cellSize=1e-3;
 const grid=new Map();
 function getVertexId(x,y){
  const cx=Math.floor(x/cellSize),cy=Math.floor(y/cellSize);
  for(let dx=-1;dx<=1;dx++){
   for(let dy=-1;dy<=1;dy++){
    const bucket=grid.get((cx+dx)+','+(cy+dy));
    if(!bucket)continue;
    for(const id of bucket){
     const v=vertices[id];
     if(Math.hypot(v.x-x,v.y-y)<=weldEps)return id;
    }
   }
  }
  const id=vertices.length;
  vertices.push({x,y});
  const key=cx+','+cy;
  if(!grid.has(key))grid.set(key,[]);
  grid.get(key).push(id);
  return id;
 }
 // 4. Split segments into unique undirected elementary edges
 const edgeMap=new Map();
 for(const s of segs){
  s.splits.sort((a,b)=>a-b);
  const uniq=[s.splits[0]];
  for(let i=1;i<s.splits.length;i++){
   if(s.splits[i]-uniq[uniq.length-1]>1e-7)uniq.push(s.splits[i]);
  }
  const dx=s.b.x-s.a.x,dy=s.b.y-s.a.y;
  for(let i=0;i<uniq.length-1;i++){
   const t0=uniq[i],t1=uniq[i+1];
   const u=getVertexId(s.a.x+dx*t0,s.a.y+dy*t0);
   const v=getVertexId(s.a.x+dx*t1,s.a.y+dy*t1);
   if(u===v)continue;
   const a=Math.min(u,v),b=Math.max(u,v);
   const key=a+':'+b;
   if(!edgeMap.has(key))edgeMap.set(key,{u:a,v:b});
  }
 }
 // 5. Filter elementary edges: keep only union boundary (inside on exactly one side)
 const polyBoxes=polys.map(poly=>{
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(const p of poly){if(p.x<minX)minX=p.x;if(p.y<minY)minY=p.y;if(p.x>maxX)maxX=p.x;if(p.y>maxY)maxY=p.y}
  return{minX,minY,maxX,maxY};
 });
 function insideUnion(pt){
  for(let i=0;i<polys.length;i++){
   const b=polyBoxes[i];
   if(pt.x<b.minX||pt.x>b.maxX||pt.y<b.minY||pt.y>b.maxY)continue;
   if(pointInPolygon(pt,polys[i]))return true;
  }
  return false;
 }
 const allEdges=[...edgeMap.values()];
 const boundaryEdges=[];
 for(const e of allEdges){
  const pu=vertices[e.u],pv=vertices[e.v];
  const dx=pv.x-pu.x,dy=pv.y-pu.y,len=Math.hypot(dx,dy);
  if(len<1e-7)continue;
  const mx=(pu.x+pv.x)/2,my=(pu.y+pv.y)/2;
  // Find minimum distance from midpoint to any non-incident elementary edge so probe stays inside adjacent face
  let minDist=Infinity;
  for(const other of allEdges){
   if(other===e)continue;
   const oa=vertices[other.u],ob=vertices[other.v];
   // Quick bbox check
   const d=pointOnSegmentDist({x:mx,y:my},oa,ob);
   if(d>1e-8&&d<minDist)minDist=d;
  }
  const delta=Math.min(1e-3,len*.1,minDist*.25);
  const nx=-dy/len,ny=dx/len;
  const inLeft=insideUnion({x:mx+nx*delta,y:my+ny*delta});
  const inRight=insideUnion({x:mx-nx*delta,y:my-ny*delta});
  if(inLeft&&!inRight)boundaryEdges.push({from:e.u,to:e.v,used:false});
  else if(!inLeft&&inRight)boundaryEdges.push({from:e.v,to:e.u,used:false});
 }
 if(!boundaryEdges.length)return{ok:false,reason:'empty',message:'无法生成合并轮廓'};
 // 6. Build adjacency list and trace closed loops (hugging interior on the left)
 const outMap=new Map();
 for(const be of boundaryEdges){
  if(!outMap.has(be.from))outMap.set(be.from,[]);
  outMap.get(be.from).push(be);
 }
 function nextEdge(prev){
  const list=outMap.get(prev.to);
  if(!list)return null;
  const avail=list.filter(e=>!e.used);
  if(!avail.length)return null;
  if(avail.length===1)return avail[0];
  const curr=vertices[prev.to],from=vertices[prev.from];
  const backAngle=Math.atan2(from.y-curr.y,from.x-curr.x);
  let best=avail[0],bestCw=Infinity;
  for(const cand of avail){
   const nxt=vertices[cand.to];
   const outAngle=Math.atan2(nxt.y-curr.y,nxt.x-curr.x);
   let cw=(backAngle-outAngle)%(Math.PI*2);
   if(cw<=1e-9)cw+=Math.PI*2;
   if(cw<bestCw){bestCw=cw;best=cand}
  }
  return best;
 }
 const outerLoops=[],holeLoops=[];
 for(const start of boundaryEdges){
  if(start.used)continue;
  const loop=[];
  let curr=start,guard=0;
  while(curr&&!curr.used&&guard<=boundaryEdges.length+2){
   curr.used=true;
   loop.push(vertices[curr.from]);
   if(curr.to===start.from)break;
   curr=nextEdge(curr);
   guard++;
  }
  if(!curr||curr.to!==start.from||loop.length<3)return{ok:false,reason:'topology',message:'轮廓拓扑不闭合，无法合并'};
  const cleaned=cleanRing(loop,1e-5);
  if(cleaned.length<3)continue;
  const area=polySignedArea(cleaned);
  if(area>1e-7)outerLoops.push(cleaned);
  else if(area<-1e-7)holeLoops.push(cleaned);
 }
 if(outerLoops.length>1)return{ok:false,reason:'disjoint',message:'所选图形边缘未重合（存在分离或仅顶点接触的图形）'};
 if(outerLoops.length===0)return{ok:false,reason:'empty',message:'无法生成有效合并轮廓'};
 if(holeLoops.length>0)return{ok:false,reason:'hole',message:'合并结果包含内部镂空区域，单多边形暂不支持带洞图形，请保留开口或分步合并'};
 const points=cleanRing(outerLoops[0].map(p=>({x:roundCoord(p.x),y:roundCoord(p.y)})),1e-5);
 if(points.length<3)return{ok:false,reason:'empty',message:'合并后的顶点数量不足'};
 if(points.length>2000)return{ok:false,reason:'too_complex',message:'合并后的顶点数超过上限 (2000)'};
 return{ok:true,points};
}

if(typeof module!=='undefined')module.exports={unionPolygons,polySignedArea,cleanRing,normalizePolygon};
