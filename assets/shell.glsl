// Intersect the ray with a closed cylinder, returning entry and exit distances.
// All calculations use the object's axis in user world space, including roll.
highp vec2 cylinderInterval(highp vec3 p, highp vec3 d, highp vec3 axis, highp float r, highp vec2 heights) {
    highp float y = dot(axis,p), dy = dot(axis,d);
    highp vec3 radial = p - axis*y, tangent = d - axis*dy;
    highp float aa = max(dot(tangent,tangent),.0000001);
    highp float b = dot(radial,tangent);
    highp float det = b*b - aa*(dot(radial,radial)-r*r);
    if (det < 0.0) return vec2(10000.,-10000.);
    highp vec2 wall = (-b+vec2(-1.,1.)*sqrt(det))/aa;
    highp vec2 ends = (heights-y)/(abs(dy)<.000001 ? .000001 : dy);
    return vec2(max(wall.x,min(ends.x,ends.y)),min(wall.y,max(ends.x,ends.y)));
}

// Glass crossed by a ray through both walls of a round vessel. Use the radius
// at the shaded point: a neck is narrower than the widest part of the bottle.
highp float wallPath(highp float r, highp float miss, highp float slant, highp float wall) {
    highp float inner = max(r-wall,0.);
    highp float glass = sqrt(max(r*r-miss*miss,0.)) - sqrt(max(inner*inner-miss*miss,0.));
    return 2.*max(glass,wall)/max(slant,.5);
}

// Trace glass -> cavity -> glass -> air. Total internal reflections consume
// a step too. The normal at the first interface comes from the real bevel.
highp vec3 shellRay(highp vec3 pos, highp vec3 incident, highp vec3 normal, highp float ior, highp float deep,
                    out highp vec3 ray, out highp float path, out highp float internal,
                    out highp float lid, out highp vec2 bottomHit) {
    highp vec3 axis = materialParams.shellAxis.xyz;
    highp float radius = materialParams.shell.w;
    highp float h = materialParams.shellAxis.w;
    highp vec2 inner = vec2(materialParams.section.y,h+.01);
    highp vec2 outer = vec2(0.,h);
    highp vec3 p = pos-materialParams.shell.xyz;
    ray = refract(incident,normal,1.0/ior);
    highp vec3 radial = p-axis*dot(p,axis), across = ray-axis*dot(ray,axis);
    highp float slant = max(length(across),.0001);
    highp float wall = materialParams.section.x, local = length(radial);
    highp float walls = wallPath(local,length(cross(radial,across))/slant,slant,wall);
    path = 0.;
    internal = 0.;
    lid = 0.;
    bottomHit=vec2(0.,3.);
    bool cavity = false;
    for (int stepId=0;stepId<6;stepId++) {
        highp vec2 inside = cylinderInterval(p,ray,axis,radius-materialParams.section.x,inner);
        highp vec2 outside = cylinderInterval(p,ray,axis,radius,outer);
        bool enters = !cavity && inside.x>.0001 && inside.x<inside.y && inside.x<outside.y;
        highp float dist = cavity ? inside.y : (enters ? inside.x : outside.y);
        if(dist<=.00001 || dist>20.) break;
        if(!cavity) path += dist;
        p += ray * dist;
        highp float y = dot(p,axis);
        if(y>=h-.0001) { lid=1.; break; }
        highp float bottom = (cavity || enters) ? inner.x : 0.;
        if(cavity && abs(y-bottom)<.00015) {
            bottomHit=vec2(1.,length(p-axis*y)/(radius-materialParams.section.x));
        }
        highp vec3 n = abs(y-bottom)<.00015 ? -axis : normalize(p-axis*y);
        n = dot(n,ray)>0.0 ? -n : n;
        highp vec3 next = refract(ray,n,cavity ? 1.0/ior : ior);
        if (dot(next,next)<.25) {
            ray = reflect(ray,n);
            internal += 1.;
        } else {
            ray = next;
            if (!enters && !cavity) break;
            cavity = !cavity;
        }
        p += ray*.0002;
    }
    // The cylinder above has one radius, so a narrow part would count as solid
    // glass. Keep its path only where the vessel really is that wide, and for
    // pale glass, which it never blackened.
    highp float wide = (1.-deep)*smoothstep(radius-wall,radius-.5*wall,local);
    path = mix(path,walls,(1.-wide)*smoothstep(0.,.05,deep));
    return p+materialParams.shell.xyz;
}
