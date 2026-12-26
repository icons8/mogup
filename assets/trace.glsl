// The primary hit is the rasterized surface. Trace its secondary ray in
// object space so a moved instance only needs a new inverse transform.
highp vec4 rayTexel(highp int k) {
    return texelFetch(materialParams_rayTree,ivec2(k % 1024,k / 1024),0);
}
highp vec2 rayUV(highp float packedUV) {
    return vec2(mod(packedUV,4096.),floor(packedUV/4096.))/4095.;
}
vec4 sceneHit(highp vec3 origin, highp vec3 direction, float roughness, bool transmission, out highp float nearest) {
    nearest=1e5;
    if(roughness>=.60) return vec4(0.);
    vec4 result=vec4(0.);
    if (!transmission && direction.y<-.0001 && materialParams.trace.y>0. && origin.y>.001) {
        nearest=-origin.y/direction.y;
        result=vec4(materialParams.surround.rgb*.66,.58);
    }
    for (int i=0; i<int(materialParams.trace.x); i++) {
        highp vec4 x=texelFetch(materialParams_rayPoses,ivec2(0,i),0);
        highp vec4 y=texelFetch(materialParams_rayPoses,ivec2(1,i),0);
        highp vec4 z=texelFetch(materialParams_rayPoses,ivec2(2,i),0);
        highp mat3 inv=transpose(mat3(x.xyz,y.xyz,z.xyz));
        highp vec3 p=inv*origin+vec3(x.w,y.w,z.w), d=inv*direction;
        highp vec3 r=1./mix(d,vec3(1e-8),lessThan(abs(d),vec3(1e-8)));
        highp vec2 root=texelFetch(materialParams_rayPoses,ivec2(3,i),0).xy;
        highp int k=int(root.x);
        // Preorder traversal. Misses skip an entire subtree without a stack.
        for (int visit=0; visit<128 && k>=0; visit++) {
            highp vec4 lo=rayTexel(k), hi=rayTexel(k+1);
            highp vec3 u=(lo.xyz-p)*r, v=(hi.xyz-p)*r;
            highp vec3 a=min(u,v), b=max(u,v);
            highp float t0=max(max(a.x,a.y),max(.001,a.z));
            highp float t1=min(min(b.x,b.y),min(nearest,b.z));
            if (t1<t0) { k=int(lo.w); continue; }
            k+=2;
            int count=int(hi.w);
            for(int j=0; j<count; j++) {
                highp vec4 vertex=rayTexel(k);
                highp vec4 b1=rayTexel(k+1), b2=rayTexel(k+2);
                highp vec3 e=b1.xyz, f=b2.xyz;
                k+=3;
                highp vec3 h=cross(d,f), s=p-vertex.xyz;
                highp float det=dot(e,h);
                if(abs(det)<1e-9) continue;
                highp float t=dot(s,h)/det;
                if(t<0. || t>1.) continue;
                highp vec3 q=cross(s,e);
                highp float w=dot(d,q)/det, dist=dot(f,q)/det;
                if(w<0. || w+t>1. || dist<.002 || dist>=nearest) continue;
                vec3 n=normalize(transpose(inv)*cross(e,f));
                float light=.28+.64*max(0.,dot(n,materialParams.bank.xyz));
                int slot=int(max(0.,-vertex.w));
                vec4 tint=texelFetch(materialParams_rayPoses,ivec2(4+slot,i),0);
                if(slot==0) {
                    highp vec2 uv=rayUV(vertex.w)*(1.-t-w)+rayUV(b1.w)*t+rayUV(b2.w)*w;
                    int columns=materialParams.trace.x<=2. ? 1 : materialParams.trace.x<=8. ? 2 : 4;
                    highp vec2 grid=vec2(columns,2*columns);
                    highp vec2 tile=vec2(i%columns,i/columns);
                    float lod=clamp(roughness*6.-.35,0.,3.);
                    vec2 inset=exp2(lod)*grid/2048.;
                    vec4 ink=textureLod(materialParams_rayInk,(tile+clamp(uv,inset,1.-inset))/grid,lod);
                    if(root.y>0.) {
                        if(ink.a<.02) continue;
                        nearest=dist;
                        result=mix(result,vec4(ink.rgb*light,1.),ink.a);
                        continue;
                    } else {
                        if(transmission && tint.a<.99 && ink.a<.98) continue;
                        tint=mix(tint,vec4(ink.rgb,1.),ink.a);
                    }
                }
                if(transmission && tint.a<.99) continue;
                nearest=dist;
                result=vec4(tint.rgb*light,tint.a);
            }
            if(count>0) k=int(lo.w);
        }
    }
    if(!transmission) result.a*=1.-smoothstep(.10,.60,roughness);
    return result;
}

vec4 traceScene(highp vec3 origin, highp vec3 direction, float roughness) {
    highp float nearest;
    return sceneHit(origin,direction,roughness,false,nearest);
}
