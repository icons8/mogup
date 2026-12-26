// Soft holographic foil. One low-frequency field lives in object space, so it is
// isotropic on every shape; the view and key directions slide it over the surface.
// pilot/cycles.py rebuilds the same field for Cycles: change both together.
highp float holoNoise(highp vec2 p){
 highp vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
 return mix(mix(stockHash(i+7.),stockHash(i+vec2(8.,7.)),f.x),mix(stockHash(i+vec2(7.,8.)),stockHash(i+8.),f.x),f.y);
}
vec3 holoHue(float t){return .5+.5*cos(6.2831853*(vec3(t)+vec3(0.,.36,.68)));}
// Dust and short hairline scratches: x darkens, y lifts.
vec2 holoWear(highp vec2 p){
 vec2 result=vec2(0.);
 for(int k=0;k<2;k++){
  highp vec2 q=p*(k==0?23.:41.);highp vec2 id=floor(q);vec2 f=fract(q)-.5;
  float r=stockHash(id+float(k)*37.+3.),fp=max(fwidth(q.x),fwidth(q.y)),keep=1.-smoothstep(.12,.4,fp);
  vec2 d=f-(vec2(stockHash(id+19.),stockHash(id+53.))-.5)*.6;
  float a=6.2831853*stockHash(id+71.);vec2 t=vec2(cos(a),sin(a));d=vec2(dot(d,t),dot(d,vec2(-t.y,t.x)));
  float speck=1.-smoothstep(.025,.06+fp,length(d*vec2(1.,1.7)));
  float hair=(1.-smoothstep(.008,.022+fp,abs(d.y+d.x*d.x*.35)))*(1.-smoothstep(.12,.30,abs(d.x)));
  result+=vec2(speck*step(.72,r),hair*step(r,.025))*keep;
 }
 return result;
}
// p: object position, longest half extent 1. n, v, l: object-space directions.
vec3 holoColor(vec3 tint,vec4 profile,highp vec3 p,vec3 n,vec3 v,vec3 l,out float gleam){
 float kind=profile.x,amount=profile.z;
 vec3 reach=v+l*.55;reach-=n*dot(n,reach);
 highp vec3 q=p/profile.y;
 highp vec2 c=vec2(q.x+q.z*.62,q.y+q.z*.38)+vec2(reach.x+reach.z*.62,reach.y+reach.z*.38)*.55;
 vec2 w=vec2(holoNoise(c*.95+vec2(3.1,7.7)),holoNoise(c*.95+vec2(11.3,2.9)))-.5;
 highp vec2 b=c+w*.62;
 // Diagonal light fans out from beyond the upper left corner.
 highp vec2 o=c+w*.22-vec2(-1.55,.80);
 float ray=atan(o.y,o.x),far=length(o);
 float t=ray*1.05+far*.10+w.x*.55+.18*dot(v,l);
 float blob=smoothstep(.46,.84,holoNoise(b*1.45+vec2(5.2,1.3)));
 float blush=smoothstep(.44,.86,holoNoise(b*1.25+vec2(1.7,9.4)));
 float phase=ray*9.5+w.y*2.2+dot(v,l)*2.+1.1,fade=smoothstep(4.6,.3,far);
 float veil=smoothstep(.35,1.,.5+.5*sin(phase))*fade;
 float warm=smoothstep(.45,1.,.5+.5*sin(phase+1.25))*fade,cool=smoothstep(.45,1.,.5+.5*sin(phase-1.25))*fade;
 vec3 hue=holoHue(t+.62);
 vec3 soft=mix(vec3(.64,.74,.99),hue*.50+.48,.32);
 soft=mix(soft,mix(vec3(.36,.84,.95),vec3(.42,.95,.66),smoothstep(.3,.7,holoNoise(b*1.1+vec2(4.4,8.1)))),blob*.88);
 soft=mix(soft,vec3(.76,.70,1.),blush*.80*(1.-blob));
 soft=mix(soft,vec3(.60,.80,1.),cool*.55);
 soft=mix(soft,vec3(1.,.97,.86),veil*.42);
 soft=mix(soft,mix(vec3(1.,.74,.84),vec3(1.,.91,.58),smoothstep(.0,.7,veil)),warm*.62);
 gleam=veil;
 soft*=soft; // authored in display values, lit in linear ones
 float vivid=kind<9.5?2.3:kind<10.5?2.6:kind<11.5?1.9:2.2;
 float mean=dot(soft,vec3(.3333));
 vec3 shift=max(vec3(.04),vec3(mean)+(soft-mean)*vivid)/vec3(.52,.53,.56);
 vec3 color=tint*mix(vec3(1.),shift,amount);
 // A dark stock cannot show a hue by multiplication: the foil adds light instead.
 float dark=1.-smoothstep(.02,.45,dot(tint,vec3(.2126,.7152,.0722)));
 color+=dark*amount*(soft-.30)*(.10+.42*veil+.24*blob+.16*blush);
 if(kind>9.5&&kind<10.5)color=mix(color,max(color,vec3(.94)*mix(vec3(1.),hue,.22)),veil*.62*amount);
 vec3 an=abs(n);highp vec2 face=an.z>max(an.x,an.y)?p.xy:an.x>an.y?p.zy:p.xz;
 if(kind>11.5){
  highp vec2 g=face*vec2(118.)/profile.y;float fp=max(fwidth(g.x),fwidth(g.y));
  highp float r=stockHash(floor(g)+29.);
  color*=1.+((holoHue(r+t*2.)-.5)*.34+(r-.5)*.16)*amount*(1.-smoothstep(.35,1.1,fp));
 }
 vec2 wear=holoWear(face);
 color*=1.-.30*min(1.,wear.x);
 color+=.10*wear.y*(1.-color);
 return max(color,vec3(0.));
}
