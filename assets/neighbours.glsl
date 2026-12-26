// A broad reflection can use the apparent size and colour of the neighbour.
// The detailed mode replaces this approximation with an actual cube capture.
vec4 reflectedObject(vec3 R, vec4 shape, vec4 paint, float gloss) {
    if (shape.w <= 0.0) return vec4(0.0);
    vec3 delta = shape.xyz - getUserWorldPosition();
    delta.y *= paint.w;
    R.y *= paint.w;
    float t = dot(delta, R) / dot(R, R);
    if (t <= 0.0) return vec4(0.0);
    vec3 miss = delta - R * t;
    float softness = mix(0.84, 0.24, gloss);
    float radius = shape.w * 1.1 + t * softness;
    float footprint = 1.0 - smoothstep(0.12, 1.0, dot(miss, miss) / (radius * radius));
    float size = shape.w * shape.w;
    float weight = footprint * size / (size + t * t * (0.035 + 0.12 * softness * softness));
    return vec4(paint.rgb, 1.0) * weight;
}

vec4 nearbyLight(vec3 reflection) {
    vec3 R = mat3(getUserWorldFromWorldMatrix()) * reflection;
    float gloss = materialParams.polish;
    vec4 a = reflectedObject(R, materialParams.shapeA, materialParams.paintA, gloss);
    vec4 b = reflectedObject(R, materialParams.shapeB, materialParams.paintB, gloss);
    return (a + b * (1.0 - a.a)) * smoothstep(0.08, 0.72, gloss);
}

// Analytic rectangular studio card. Keep a continuous lobe as the surface roughens.
vec3 studioCard(vec3 direction, float roughness) {
    vec3 L = materialParams.bank.xyz;
    vec3 U = normalize(cross(vec3(0,1,0), L));
    vec3 V = cross(L,U);
    vec3 R = mat3(getUserWorldFromWorldMatrix()) * direction;
    float facing = dot(R,L);
    vec2 p = abs(vec2(dot(R,U), dot(R,V))) / max(0.05, facing);
    vec2 size = vec2(materialParams.bank.w * 0.58, 0.87);
    float b = 0.018 + roughness * roughness * 1.65;
    vec2 edge = 1.0 - smoothstep(size - b, size + b, p);
    return materialParams.cardColor * edge.x * edge.y * smoothstep(0.05,0.2,facing)
        * size.x / (size.x + b) / (1.0 + b);
}
vec3 surfaceDetail(vec2 uv, vec2 normalXY) {
    vec2 offset = vec2(1.0/1024.0,1.0/512.0);
    float dx = texture(materialParams_detail,uv + vec2(offset.x,0)).b
             - texture(materialParams_detail,uv - vec2(offset.x,0)).b;
    float dy = texture(materialParams_detail,uv + vec2(0,offset.y)).b
             - texture(materialParams_detail,uv - vec2(0,offset.y)).b;
    // flipUV turns the map over but not the tangent frame, so Y changes sign.
    return normalize(vec3(((normalXY*2.0-1.0)*materialParams.finish.y
                     + vec2(-dx,dy)*materialParams.finish.x)*vec2(1,-1),1.0));
}
