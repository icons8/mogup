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

// What the last shellRay met inside a filled vessel. `wet`: length of the path in the
// liquid, height of the front and of the rear wall crossing over its surface, and the
// surface itself seen from above (1) or from below (-1). `straw`: distance from the
// axis of a dropper tube in its radii, presence, and 1 under the surface.
// Most empty vessels are drawn by a material built without any of this: see wetGlassData.
highp vec4 wet;
highp vec3 straw;
highp vec3 ground; // where the ray met the floor inside
#if defined(MOGUP_LIQUID) || defined(MOGUP_TRACE)
const bool LIQUID=true;
#else
const bool LIQUID=false;
#endif
const highp float WATER=1.33;

// Whether the eye meets the liquid behind this point of the glass. Everywhere else the
// vessel stays exactly as it is when empty.
bool dips(highp vec3 pos, highp vec3 eye) {
    highp vec4 pool=materialParams.liquid;
    highp vec3 p=pos-materialParams.shell.xyz;
    if(!LIQUID || pool.y<=0.) return false;
    if(p.y<pool.x) return true;
    if(eye.y>-.00001) return false;
    p+=eye*(pool.x-p.y)/eye.y;
    highp vec3 axis=materialParams.shellAxis.xyz;
    highp float y=dot(p,axis);
    return y>0. && y<materialParams.shellAxis.w && length(p-axis*y)<materialParams.liquidStain.w;
}
// A dropper tube on the way from p along d, no farther than `far`.
highp vec3 strawAt(highp vec3 p, highp vec3 d, highp float far, bool under) {
    if(!LIQUID || materialParams.straw.x<=0.) return vec3(1.,0.,0.);
    highp vec3 axis=materialParams.shellAxis.xyz;
    highp float py=dot(p,axis), dy=dot(d,axis);
    highp vec3 from=p-axis*py, along=d-axis*dy;
    highp float near=clamp(-dot(from,along)/max(dot(along,along),.000001),0.,far);
    highp float above=py+dy*near-materialParams.straw.y;
    highp float bore=materialParams.straw.x*mix(.42,1.,smoothstep(.25,1.,above/materialParams.straw.z));
    highp float off=length(from+along*near)/bore;
    return above>0. && off<1. ? vec3(off,1.,under ? 1. : 0.) : vec3(1.,0.,0.);
}

// Trace glass -> cavity -> glass -> air. Total internal reflections consume
// a step too. The normal at the first interface comes from the real bevel.
// A filled cavity has a second medium under a plane that stays level in the world.
highp vec3 shellRay(const bool filled, highp vec3 pos, highp vec3 incident, highp vec3 normal, highp float ior, highp float deep,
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
    bool cavity = false, under = false;
    highp float level = materialParams.liquid.x;
    wet=vec4(0.,10.,10.,0.);
    ground=vec3(0.);
    straw=filled ? vec3(1.,0.,0.) : strawAt(p,incident,20.,false);
    // A filled shoulder or neck bends light by its own radius.
    if(filled && p.y<level && dot(p,axis)>inner.x*1.5) radius=min(radius,local);
    // A thin bottom is nearly lost in the liquid: follow the wall down, or it shows as a dark sickle.
    if(filled && inner.x<wall*2.) inner.x=outer.x=-20.;
    // Over the surface a shoulder is a thin shell, not a solid lens: look straight through it.
    bool shoulder = local<radius-wall*.6 || dot(normal,axis)>.03;
    if(filled && p.y>=level && materialParams.mouth!=1. && shoulder) {
        ray=incident;
        cavity=true;
        path=wall*2.;
    }
    // An empty jar or a dropper bottle has a slope inside too, on the shoulder and on the round heel.
    // Cross the first wall by that slope, and the picture goes on evenly into the straight wall.
    // The dark edge of the straight wall, where the slope is a mirror, fades out up the shoulder.
    // Only the material of the liquid carries this: see wetVessel in liquid.js.
#if defined(MOGUP_LIQUID) || defined(MOGUP_TRACE)
    highp float tilt=dot(normal,axis), calm=0.;
    highp vec3 through=p;
    if(!filled && abs(materialParams.mouth)>1.5 && (shoulder || abs(tilt)>.002)) {
        path=max(cylinderInterval(p,ray,axis,local-wall,vec2(-20.,20.)).x,0.);
        p += ray*path;
        highp vec3 slope=normalize(p-axis*dot(p,axis))*sqrt(max(1.-tilt*tilt,0.))+axis*tilt, next=refract(ray,slope,ior);
        cavity=dot(next,next)>.25;
        if(!cavity) {
            internal=1.;
            calm=local<radius-wall*.6 ? 1. : smoothstep(0.,.3,tilt);
            through=p+incident*max(cylinderInterval(p,incident,axis,radius,outer).y,0.);
        }
        ray=cavity ? next : reflect(ray,slope);
    }
#endif
    int steps = filled ? 9 : 6;
    for (int stepId=0;stepId<steps;stepId++) {
        highp vec2 inside = cylinderInterval(p,ray,axis,radius-materialParams.section.x,inner);
        highp vec2 outside = cylinderInterval(p,ray,axis,radius,outer);
        bool enters = !cavity && inside.x>.0001 && inside.x<inside.y && inside.x<outside.y;
        highp float dist = cavity ? inside.y : (enters ? inside.x : outside.y);
        if(dist<=.00001 || dist>20.) break;
        if(!cavity) path += dist;
        else if(filled) {
            highp float t=(level-p.y)/(abs(ray.y)<.000001 ? .000001 : ray.y);
            bool crosses=t>.00001 && t<dist;
            if(crosses) dist=t;
            if(straw.y==0.) straw=strawAt(p,ray,dist,under);
            if(under) wet.x += dist;
            if(crosses) {
                p += ray*dist;
                highp vec3 up=vec3(0.,ray.y>0. ? -1. : 1.,0.);
                highp vec3 bent=refract(ray,up,under ? WATER : 1./WATER);
                if(wet.w==0.) wet.w=under ? -1. : 1.;
                if(dot(bent,bent)<.25) ray=reflect(ray,up);
                else { ray=bent; under=!under; }
                p += ray*.0002;
                continue;
            }
        }
        p += ray * dist;
        highp float y = dot(p,axis);
        if(y>=h-.0001) { lid=materialParams.mouth>0. ? 0. : 1.; break; }
        highp float bottom = (cavity || enters) ? inner.x : 0.;
        // In the corner where the wall meets the floor a ray is close to both, and the nearer one
        // bends it. By the height alone the wall bent like the floor there and drew a dark dotted ring.
        highp float off = abs(y-bottom);
        bool onFloor = off<.00015 && off<=abs(length(p-axis*y)-(radius-(cavity || enters ? materialParams.section.x : 0.)));
        if(cavity && onFloor) {
            bottomHit=vec2(1.,length(p-axis*y)/(radius-materialParams.section.x));
            if(LIQUID) ground=p;
        }
        highp vec3 n = onFloor ? -axis : normalize(p-axis*y);
        n = dot(n,ray)>0.0 ? -n : n;
        highp float medium = 1.;
        if(filled && (cavity || enters)) {
            if(enters) { under=p.y<level; if(wet.y>9.) wet.y=p.y-level; }
            else wet.z=p.y-level;
            if(under) medium=WATER;
        }
        highp vec3 next = refract(ray,n,cavity ? medium/ior : ior/medium);
        if(filled && !cavity && !enters) {
            // Where the wall turns from clear to a mirror the picture would break off in a straight
            // line. Let the ray slide out along the wall instead and count how much of it is mirrored.
            highp float c=dot(n,ray), k=1.-ior*ior*(1.-c*c);
            highp float seen=smoothstep(0.,.4,k);
            // The foot under the liquid goes over into its lower face the same way.
            if(bottomHit.x>0.) seen*=smoothstep(0.,inner.x,dot(p,axis));
            internal += 1.6*(1.-seen);
            ray = ior*ray-(ior*c+sqrt(max(k,0.)))*n;
            break;
        }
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
#if defined(MOGUP_LIQUID) || defined(MOGUP_TRACE)
    if(calm>0.) {
        p=mix(p,through,calm);
        ray=normalize(mix(ray,incident,calm));
        path=mix(path,wall*2.,calm);
        internal*=1.-calm;
        lid*=1.-calm;
        if(calm>.5) bottomHit=vec2(0.,3.);
    }
#endif
    // The cylinder above has one radius, so a narrow part would count as solid
    // glass. Keep its path only where the vessel really is that wide, and for
    // pale glass, which it never blackened.
    highp float wide = (1.-deep)*smoothstep(radius-wall,radius-.5*wall,local);
    path = mix(path,walls,(1.-wide)*smoothstep(0.,.05,deep));
    return p+materialParams.shell.xyz;
}
