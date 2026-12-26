// All mesostructure is generated in object UV, not painted in screen coordinates.
highp float stockHash(highp vec2 v){highp vec3 h=fract(v.xyx*vec3(.1031,.1030,.0973));h+=dot(h,h.yzx+33.33);return fract((h.x+h.y)*h.z);}
float aaWave(float x){float d=fwidth(x);return sin(6.2831853*x)*(1.-smoothstep(.17,.62,d));}
vec2 stockFlake(vec2 uv,vec2 count,float seed){
 vec2 p=uv*count+seed*.27,id=mod(floor(p),count);float r=stockHash(id+seed);
 vec2 off=(vec2(stockHash(id+seed+23.),stockHash(id+seed+61.))-.5)*.52;
 vec2 v=fract(p)-.5-off;float a=stockHash(id+seed+2.)*6.28318;
 vec2 t=vec2(cos(a),sin(a));float distance=length(vec2(dot(v,t),dot(v,vec2(-t.y,t.x))*1.55));
 float radius=.07+.21*r,fp=max(fwidth(p.x),fwidth(p.y));
 return vec2(mix((1.-smoothstep(radius-.035-fp*.38,radius+.035+fp*.38,distance))*smoothstep(.22,.46,r),.055,smoothstep(.35,.9,fp)),r);
}
// xy is a tangent-space slope, z local roughness perturbation, w diffuse/conductor flake value.
vec4 stockDetail(vec2 uv, vec4 profile,out vec3 axis,out float anis){
 float mode=profile.x, sc=profile.y, wt=profile.z;float a=profile.w;vec2 dx=vec2(cos(a),sin(a)),dy=vec2(-dx.y,dx.x);
 vec2 v=uv/sc;axis=vec3(dx,0.);anis=0.;vec4 outv=vec4(0.);
 if(mode<2.5){
   vec2 q=v*vec2(430.,220.);vec2 cell=floor(q);vec2 u=fract(q);u=u*u*(3.-2.*u);float k=mix(mix(stockHash(cell+5.),stockHash(cell+vec2(6.,5.)),u.x),mix(stockHash(cell+vec2(5.,6.)),stockHash(cell+6.),u.x),u.y)-.5, l=mix(mix(stockHash(cell+82.),stockHash(cell+vec2(83.,82.)),u.x),mix(stockHash(cell+vec2(82.,83.)),stockHash(cell+83.),u.x),u.y)-.5;float band=1.-smoothstep(.26,.94,max(fwidth(q.x),fwidth(q.y)));
   outv=vec4(vec2(k,l)*band*(mode<1.5?.17:.27),k*band*.12,k*band*.07)*wt;
   if(mode>1.5)anis=.31*wt;
 }else if(mode<3.5 || (mode>5.5&&mode<6.5)){
   bool turned=mode<3.5;vec2 p=(uv-vec2(.5))*vec2(1.52,1.);
   if(!turned){float g=a+.73;dx=vec2(cos(g),sin(g));dy=vec2(-dx.y,dx.x);axis=vec3(dx,0.);}
   float dist=turned?length(p)/sc:dot(v,dy);
   vec2 normalDir=turned?normalize(p+vec2(.0001)):dy;
   if(turned){axis=vec3(-normalDir.y,normalDir.x,0.);float c=cos(a),s=sin(a);axis.xy=mat2(c,s,-s,c)*axis.xy;}
   float wav=turned?.68*aaWave(dist*112.)+.32*aaWave(dist*258.+.19):.53*aaWave(dist*232.)+.31*aaWave(dist*427.+.23)+.16*aaWave(dist*78.);
   outv=vec4(normalDir*wav*(turned?.15:.084),wav*(turned?.135:.09),wav*(turned?.074:.044))*wt;
   anis=turned?.74*wt:clamp(.97*wt,0.,.80);
 }else if(mode<5.5){
   vec2 grains=mode<4.5?vec2(87.,49.):vec2(246.,123.);
   vec2 fl=stockFlake(uv,round(grains/sc),7.),sl=stockFlake(uv,round(grains*1.58/sc),13.);
   float f=fl.x+sl.x*(mode<4.5?.27:.78);
   outv=vec4(f*(fl.y-.5)*(mode<4.5?.45:.20),f*(sl.y-.5)*(mode<4.5?.40:.17),-f*(mode<4.5?.19:.11),f*(mode<4.5?.72:.32))*wt;
 }else if(mode<7.5){
   vec2 q=v*vec2(69.,42.);vec2 b=floor(q),p=fract(q);float best=9.,n=0.,m=0.;
   for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 d=vec2(float(x),float(y));vec2 key=b+d;
     vec2 jitter=vec2(stockHash(key+23.),stockHash(key+67.));vec2 vr=d+.18+jitter*.64-p;float h=dot(vr,vr);
     if(h<best){best=h;n=stockHash(key+33.)-.5;m=stockHash(key+15.)-.5;}}
   float fade=1.-smoothstep(.2,.8,max(fwidth(q.x),fwidth(q.y)));
   outv=vec4(vec2(n,m)*.152,n*.149,m*.192)*wt*fade;
 }
 return outv;
}
