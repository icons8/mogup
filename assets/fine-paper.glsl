// UV1 carries true 12 mm tiles independent of the original printed artwork UV0.
// Central slopes are derived from the same uint16 relief as the Cycles height input.
// Solve screen derivatives in the existing tangent basis (artwork and material axes may differ).
highp vec3 finePaperNormal(highp vec2 chart, highp vec2 slope) {
    highp vec3 p=getWorldPosition();
    highp mat3 basis=getWorldTangentFrame();
    highp vec3 dx=dFdx(p),dy=dFdy(p);
    highp vec2 a=vec2(dot(dx,basis[0]),dot(dx,basis[1]));
    highp vec2 b=vec2(dot(dy,basis[0]),dot(dy,basis[1]));
    highp float det=a.x*b.y-a.y*b.x;
    if(abs(det)<1.e-15)return vec3(0.,0.,1.);
    highp float sx=dot(slope,dFdx(chart)),sy=dot(slope,dFdy(chart));
    highp vec2 g=materialParams.repeatUV.x*vec2(b.y*sx-a.y*sy,a.x*sy-b.x*sx)/det;
    return normalize(vec3(-g,1.));
}
