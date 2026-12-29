// Convex soda-lime sleeve. Each fragment intersects the printed plane in local
// space. No framebuffer capture, environment map download or scene redraw.
export const glassVertex = `
  attribute vec4 instanceGlass;
  varying vec4 state;
  varying vec3 point;
  varying vec3 nLocal;
  varying vec3 eyeLocal;
  varying vec3 incoming;
  varying vec3 normalWorld;
  varying vec3 worldPoint;
  void main() {
    mat4 pose = modelMatrix * instanceMatrix;
    vec4 world = pose * vec4(position, 1.);
    point = position;
    state = instanceGlass;
    nLocal = normal;
    // The instance transform is rigid, so transpose is its inverse rotation.
    incoming = world.xyz - cameraPosition;
    eyeLocal = incoming * mat3(pose);
    normalWorld = mat3(pose) * normal;
    worldPoint = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

export const glassFragment = `
  uniform vec3 halfSize;
  uniform vec4 aperture;
  uniform sampler2D printMap;
  uniform sampler2D photoMap;
  uniform sampler2D paperPattern;
  uniform float photoMix;
  uniform float welkinNight;
  uniform vec2 lightShift;
  uniform vec3 reflectionSpot;
  uniform vec2 pixelScale;
  varying vec4 state;
  varying vec3 point;
  varying vec3 nLocal;
  varying vec3 eyeLocal;
  varying vec3 incoming;
  varying vec3 normalWorld;
  varying vec3 worldPoint;

  float stripe(float x, float centre, float width, float feather) {
    return 1. - smoothstep(width, width + feather, abs(x - centre));
  }

  void main() {
    vec3 n = normalize(nLocal);
    vec3 i = normalize(eyeLocal);
    vec3 reflected = reflect(normalize(incoming), normalize(normalWorld));
    float cosI = clamp(-dot(n, i), 0., 1.);
    float grazing = 1. - cosI;
    float fresnel = .042 + .958 * grazing * grazing * grazing * grazing * grazing;
    float front = smoothstep(.81, .99, n.z);
    float top = clamp(n.y, 0., 1.);
    float side = abs(n.x);
    vec3 p = point / halfSize;
    float clarity = state.x;
    float accent = state.y;
    float haze = state.z;
    // A broad reflection spans adjacent panes. Only the narrow bevel
    // receives its bright centre, so titles never sit under a white cursor.
    vec2 delta = gl_FragCoord.xy * pixelScale - reflectionSpot.xy;
    delta.x *= pixelScale.y / pixelScale.x;
    float poolLight = exp2(-dot(delta, delta) * 9.) * reflectionSpot.z;

    // Snell's law and distance to the next face. Long paths attenuate warm
    // wavelengths most. Rays above the critical angle see the opposing bevel.
    vec3 ray = refract(i, n, 1. / 1.51);
    vec3 toExit = (halfSize - sign(ray) * point) / max(abs(ray), vec3(.0001));
    float travel = max(.0, min(toExit.x, min(toExit.y, toExit.z)));
    vec3 exitPoint = point + travel * ray;
    vec3 end = exitPoint / halfSize;
    vec3 exitAxis = step(toExit, vec3(travel + .0001));
    float bounce = 1. - smoothstep(.726, .762, dot(abs(ray), exitAxis));
    vec3 transmission = exp2(-vec3(.93, .31, .285) * travel);

    // One broad northern window and a finer secondary highlight. The position
    // follows the reflected direction in world space, not a screen animation.
    float windowX = dot(worldPoint, vec3(.91,.43,-.26)) + 1.94 * reflected.x - .68 * reflected.y;
    windowX += dot(lightShift, vec2(.44,.21));
    float softbox = stripe(windowX, -.32, .19, .34);
    float windowBar = stripe(windowX, -.94, .009, .124);
    float sky = clamp(.47 + .53 * reflected.y + .21 * reflected.z, 0., 1.);
    float light = clamp(.13 + .64 * sky + .20 * p.y + .08 * state.w, .03, 1.);
    float cut = clamp(1. - front, 0., 1.);
    // The large reflected window follows the room. A shorter, brighter
    // reflection on the front follows the viewer, wherever the file began.
    float pane = p.x - .56 * p.y - .71 * (reflected.x - .28)
      + dot(lightShift, vec2(.48,-.21));
    float glint = stripe(pane, -.68, .052, .32) + .51 * stripe(pane, -.34, .009, .049);
    float window = .81 * softbox + .46 * windowBar + .51 * glint * clarity;
    // Distance to the second-closest face measures the real rounded perimeter.
    vec3 d = max(halfSize - abs(point), vec3(0.));
    float edge = min(max(d.x,d.y), min(max(d.y,d.z),max(d.x,d.z)));
    float pixel = clamp(fwidth(edge), .001, .02);
    float lip = 1. - smoothstep(.001, .009 + pixel, edge);
    float bevel = 1. - smoothstep(.009, .046 + pixel, edge);
    float seam = stripe(edge, .022, .001, pixel + .003);
    float polished = smoothstep(-.28,.77,dot(reflected,vec3(-.48,.84,.25)));

    // Internal image of the studio horizon, softened at the rear. The cut
    // edges pick up a dark studio flag and a bright sliver of the sky.
    float parallax = dot(worldPoint, vec3(.9,.2,-.42)) + .55 * reflected.z;
    float pool = stripe(parallax, -2.1, .12, 1.7);
    float sideLight = stripe(parallax, 1.9, .22, 1.18);
    float depth = p.z + .075 * p.x + .078 * p.y + .19 * reflected.y;
    float flag = stripe(depth, -.59 + .185 * end.y, .015, .18);
    float core = stripe(depth, -.17, .032, .37);
    float line = stripe(depth, .60, .013, .108);
    float caustic = stripe(depth, .085 + .085 * reflected.y, .015, .34) * side;
    float streak = stripe(p.y + .16 * p.z, .64 - .31 * p.x, .012, .13);
    float edgeSky = stripe(depth, -.81, .012, .088);
    float edgeBand = stripe(windowX + .65 * p.z, -.8, .052, .68);
    float halo = poolLight * (.21 + .56 * polished + .23 * edgeBand);
    float gold = stripe(p.x, .579, .036, .14) * stripe(p.z, -.46, .04, .46) * top * accent;
    float grad = clamp(.49 * light + .175 * top + .13 * (1. - core) - .37 * flag
      + .048 * accent + .17 * sideLight - .16 * pool + .052 * p.y, 0., 1.);
    vec3 c = mix(vec3(.012,.091,.117),vec3(.98,.995,.99),grad);
    c = mix(c, c * transmission, .84);
    c += cut * vec3(.068,.039,.008) * (1. - pool);
    c = mix(c, vec3(.024,.075,.074), clamp(.44 * seam + .39 * bevel + .18 * bounce, 0., .78));
    float a = .054 + .074 * (1. - light) + cut * (.235 + .096 * side + .245 * flag + .056 * core + .09 * pool);
    float spec = .69 * window + cut * (.71 * line + .83 * edgeSky + .23 * sideLight);
    spec += lip * (.13 + .78 * polished) + .061 * accent + fresnel * (.09 + .81 * sky);
    spec += (.11 + .24 * edgeBand + .48 * bevel) * halo + .24 * lip * edgeBand;
    spec += side * streak * .32 + caustic * (.32 + .27 * pool);
    c = mix(c, vec3(1.), clamp(spec,0.,1.));
    a += .28 * window + .65 * lip + .255 * seam + .21 * fresnel + cut * (.34 * line + .29 * edgeSky);

    // Internal return along the cut. Keep it narrow and irregular so the
    // silhouette stays clear even against light paper.
    float inner = stripe(edge, .061 + .012 * end.x, .003, .012 + pixel);
    float catchLight = stripe(edge, .042 - .009 * end.y, .002, .004 + pixel) * clarity;
    float rim = inner * front * (1. - .49 * polished) * clarity;
    c = mix(c, vec3(.041,.198,.215), .43 * rim);
    c = mix(c, vec3(1.), catchLight * (.46 + .4 * window));
    a += .27 * rim + .36 * catchLight + .19 * caustic;
    float facet = stripe(edge, .028 + .012 * p.x, .002, .011 + pixel);
    c = mix(c, vec3(.024,.153,.161), .54 * facet * (1. - .67 * window) * clarity);
    a += .31 * facet * clarity;
    c = mix(c, vec3(.96, .72, .39), .29 * gold);
    c = mix(c, vec3(1., .985, .936), halo * (.05 + .62 * lip + .17 * top));
    a += .15 * halo * bevel + .16 * gold;
    // A dark room has dimmer broad reflections. Keep a thin, cool specular
    // edge and the warmer return from the brass. Photographs stay in sRGB.
    if (welkinNight > .5) {
      c = c * vec3(.092,.123,.13) + vec3(.003,.006,.008);
      c += vec3(.27,.305,.29) * clamp(.42 * lip * polished + .62 * catchLight +
        .48 * caustic + .29 * edgeSky * cut + .18 * line * side + .28 * halo * bevel, 0., 1.);
      c += vec3(.34,.185,.058) * gold;
    }
    if (clarity > .001) {
      // Trace to the inner sheet. A ray striking an inside wall first folds
      // back once, creating the narrow mirrored image along a polished edge.
      float sheet = (point.z + .071) / max(-ray.z, .001);
      vec2 hit = point.xy + sheet * ray.xy;
      vec2 excess = max(abs(hit) - halfSize.xy, vec2(0.));
      vec2 folded = hit - 2. * sign(hit) * excess;
      vec2 uv = folded / vec2(2.17,1.55) + .5;
      vec2 photo = (uv - aperture.xy) / aperture.zw;
      vec2 frame = min(uv, 1. - uv);
      vec2 inset = min(photo, 1. - photo);
      float margin = min(frame.x, frame.y);
      float photoEdge = min(inset.x, inset.y);
      float paper = smoothstep(-.0005, .001, margin) * step(0., sheet) * step(.005, -ray.z);
      float ink = smoothstep(-.0005, .001, photoEdge);
      vec3 label = texture2D(printMap, uv).rgb;
      vec3 art = texture2D(photoMap, photo).rgb;
      if (photoMix < .999) art = mix(texture2D(paperPattern, photo).rgb, art, photoMix);
      if (welkinNight > .5) {
        float pigment = smoothstep(.044,.84,dot(label,vec3(.21,.72,.07)));
        label = mix(vec3(.78,.742,.643),vec3(.032,.039,.034),pigment);
        if (photoMix < .999) art = mix(vec3(.03,.04,.034) + .022 * art, texture2D(photoMap, photo).rgb, photoMix);
      }
      vec3 content = mix(label, art, ink);
      float secondary = step(.001, max(excess.x, excess.y));
      content *= mix(vec3(1.), transmission, .06 + .64 * cut);
      // A tiny coloured return in the edge is enough. Do not repeat type
      // from the caption along the cut or brighten an entire night scene.
      content = mix(content, mix(mix(vec3(.86,.87,.80),vec3(.04,.05,.044),welkinNight), art, ink), cut * .85);
      content *= 1. - .14 * stripe(margin, 0., 0., .018) - .18 * secondary;
      float echo = stripe(margin, -.017, .0015, .007) * step(0.,sheet)
        * smoothstep(-.15,.02,photoEdge) * front;
      c = mix(c, art, .38 * echo);
      float amount = clarity * paper * (1. - .18 * secondary) * (.51 + .49 * front) * (1. - .61 * top);
      float sheen = stripe(windowX, -.67, .011, .044) * (.61 + .32 * p.y);
      float tone = dot(content, vec3(.21,.72,.07));
      float reflection = clamp(.002 + (.014 + .045 * tone) * window + .017 * sheen
        + .08 * fresnel + .08 * cut + .14 * bevel + .045 * halo * (1. - ink), 0., .85);
      c = mix(c, mix(content, vec3(1.), reflection), amount);
      a = mix(a, 1., amount);
    }

    c = mix(c, mix(vec3(.86,.85,.80),vec3(.016,.018,.014),welkinNight), smoothstep(.05,1.,haze));
    // Reach the room colour continuously before releasing the back row.
    float presence = 1. - smoothstep(.31, .89, haze);
    gl_FragColor = vec4(c, clamp(a + .18 * haze, 0., 1.) * presence);
    #include <colorspace_fragment>
  }
`;
