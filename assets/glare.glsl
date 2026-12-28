  // Tall white softboxes stand around the set, one of them at the key light, and lean 30 degrees. Only glossy faces see them.
  // The ray from the camera finds them, so they move with the thing, the camera and the light. Cycles: glare in pilot/cycles.py.
  // g: azimuth of the first softbox, place of the rows overhead, angle from one softbox to the next (0 for none), 1 for a street poster.
  float glareEdge(highp float d, float wide, float soft) { return 1.0 - smoothstep(wide - soft, wide + soft, abs(d)); }
  float glareBand(highp vec3 r, highp vec3 n, highp vec4 g) {
    highp float STEP = max(g.z, 0.01);
    float WIDE = STEP * 0.086, SOFT = STEP * 0.046;
    float shine = 0.0;
    if (g.w > 0.5) {
        highp float turn = (atan(r.x, r.z) - g.x + 1.1 * asin(clamp(r.y, -1.0, 1.0))) * 2.8647890;
        highp float u = fract(turn + 0.5) - 0.5;
        shine = glareEdge(u, 0.1, 0.006) * (0.72 - 2.8 * u) + 0.8 * glareEdge(u + 0.17, 0.022, 0.003);
        shine *= 0.6 + 2.5 * pow(1.0 - min(abs(dot(r, n)), 1.0), 3.0);
    } else {
        highp float near = floor((atan(r.x, r.z) - g.x - 0.5774 * asin(clamp(r.y, -1.0, 1.0))) / STEP + 0.5);
        for (int i = -1; i < 2; i++) {
            highp float a = g.x + (near + float(i)) * STEP, c = cos(a), s = sin(a), away = r.x * s + r.z * c;
            // Each softbox is flat, so its edges stay straight in a flat glass.
            if (away > 0.05) shine = max(shine, glareEdge(((r.x * c - r.z * s) * 0.866 - r.y * 0.5) / away, WIDE, SOFT));
        }
        // A thing that lies on the table looks up, at rows of the same softboxes overhead.
        highp float over = ((r.x * 0.866 + r.z * 0.5) / max(abs(r.y), 0.05) - g.y) / STEP;
        shine = mix(shine, glareEdge((fract(over + 0.5) - 0.5) * STEP, WIDE, SOFT), smoothstep(0.6, 0.8, abs(n.y)));
    }
    return min(shine, 1.0);
  }
  // How much white covers a color. At the brightest place the eye sees 26 percent of white. The grade pushes a rich color, and there it makes up to 31.
  // The grade of a new project takes 0.04 of light off a channel, less off a dark one, so the share is counted after it.
  vec3 glareShare(vec3 color, float shine) {
    vec3 c = clamp(color, 0.0, 1.0);
    vec3 d = mix(6.25 * c * c, c - 0.04, step(0.08, c));
    vec3 s = mix(12.92 * d, 1.055 * pow(max(d, vec3(0.0001)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, d));
    s += (1.0 - s) * 0.26 * shine;
    d = mix(s / 12.92, pow((s + 0.055) / 1.055, vec3(2.4)), step(0.04045, s));
    vec3 seen = mix(0.4 * sqrt(d), d + 0.04, step(0.04, d));
    return clamp((seen - c) / (1.04 - c), 0.0, 1.0);
  }
