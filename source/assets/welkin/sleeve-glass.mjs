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
    float haze = state.z;

    // Snell's law and distance to the next face. Long paths attenuate warm
    // wavelengths most. Rays above the critical angle see the opposing bevel.
    vec3 ray = refract(i, n, 1. / 1.51);
    vec3 toExit = (halfSize - sign(ray) * point) / max(abs(ray), vec3(.0001));
    float travel = max(.0, min(toExit.x, min(toExit.y, toExit.z)));
    vec3 exitAxis = step(toExit, vec3(travel + .0001));
    float bounce = 1. - smoothstep(.726, .762, dot(abs(ray), exitAxis));
    vec3 transmission = exp2(-vec3(.93, .31, .285) * travel);

    // Project the reflected rays onto a single high side window shared
    // by the entire row, in the world coordinates of the room.
    float run = clamp((5. - worldPoint.x) / max(.20, reflected.x), 0., 14.);
    vec2 wall = worldPoint.yz + run * reflected.yz;
    float along = wall.y + .16 * (wall.x - 4.);
    float source = stripe(along, -3.12, .48, 1.34) * stripe(wall.x, 4.3, 1.75, 1.65)
      * smoothstep(.18, .52, reflected.x);
    // The pale wall facing the glass supplies a much dimmer return.
    float forward = clamp((4.8 - worldPoint.z) / max(.22, reflected.z), 0., 10.);
    vec2 fillPoint = worldPoint.xy + forward * reflected.xy;
    float fill = stripe(fillPoint.x - .29 * fillPoint.y, -.86, .12, .97)
      * stripe(fillPoint.y, 4., 1.8, 2.4) * smoothstep(.29, .74, reflected.z);
    // A slim reflector opposite the window gives the side facets a
    // continuous falloff across a row instead of a repeated white edge.
    float back = clamp((worldPoint.x + 4.6) / max(.22, -reflected.x), 0., 9.);
    vec2 bouncePoint = worldPoint.yz + back * reflected.yz;
    float rimFill = stripe(bouncePoint.y + .31 * bouncePoint.x, -1.82, .34, 2.18)
      * smoothstep(.16, .58, -reflected.x) * smoothstep(-1.7, 1.36, bouncePoint.x);
    float sky = smoothstep(-.48, .86, reflected.y);
    float sun = smoothstep(.14, .98, dot(reflected, vec3(-.36,.84,.418)));
    float cut = 1. - front;
    float glassDepth = p.z + .14 * ray.x + .08 * ray.y;
    // How much of the upper hemisphere is blocked by the next pane?
    // The slot is narrow at rest and opens as a file travels out of it.
    // Per-instance Y and W store the differential height and face gap.
    float clearance = state.w + max(0., halfSize.z - point.z);
    float overlap = max(0., state.y - clearance * .24);
    float shade = top * overlap / (overlap + clearance + .065);
    float access = 1. - shade * .73;
    // The finite key fades near the end of the shelf. Its footprint spans
    // multiple files; light is stable when the archive is at rest.
    vec2 fromKey = worldPoint.xz + vec2(.56,.9) - .16 * worldPoint.y;
    float keyLight = exp2(-dot(fromKey * vec2(.145,.20), fromKey));
    float window = (.86 * source * access + .74 * fill + .35 * rimFill) * (.48 + .52 * keyLight);

    // The transition from the bevel to the flat face is continuous at
    // sub-pixel widths. Use the footprint of the projected edge as a filter.
    vec3 d = max(halfSize - abs(point), vec3(0.));
    float edge = min(max(d.x,d.y), min(max(d.y,d.z),max(d.x,d.z)));
    float pixel = clamp(fwidth(edge), .0012, .026);
    float lip = 1. - smoothstep(.0015, .008 + pixel, edge);
    float bevel = 1. - smoothstep(.006, .038 + pixel, edge);
    float seam = stripe(edge, .017, .001, pixel + .005);
    // The reflected opening belongs to the room. A raised file crosses it,
    // but the pointer, artwork loading and elapsed time never move the light.
    float pane = fillPoint.x + .43 * fillPoint.y;
    float softbox = stripe(pane, 1.82, .17, .86) * smoothstep(.48, .91, reflected.z);
    float glint = stripe(pane, 1.26, .018, .12) * smoothstep(.48, .91, reflected.z);

    // The rear face appears cool at the critical angle. One soft return
    // follows the refracted ray through the thickness of the cut.
    float rear = stripe(glassDepth, -.55, .027, .32);
    float returnLight = stripe(glassDepth, .46 - .14 * ray.z, .014, .176);
    float farLip = stripe(glassDepth, -.78, .01, .11);
    float exitHeight = (point.y + travel * ray.y) / halfSize.y;
    float prism = stripe(glassDepth, .005 + .07 * exitHeight, .002, .31) * side;
    float foot = stripe(point.y + .12 * point.z, halfSize.y - .14, .008, .24) * side;
    float low = smoothstep(-1., 1., p.y);
    float exposure = .20 + .27 * sky + .13 * low + .09 * top - .24 * shade;
    exposure -= .065 * cut * (1. - window) + .04 * shade * rear;
    float value = clamp(exposure - .24 * rear * cut - .075 * side + .055 * returnLight * cut, .03, .9);
    vec3 c = mix(vec3(.027,.122,.135), vec3(.976,.99,.973), value);
    c *= mix(vec3(1.), transmission, .76);
    c = mix(c, vec3(.034,.115,.125), clamp(.34 * seam + .28 * bevel + .18 * bounce, 0., .72));
    float a = .030 + .026 * (1. - low) + cut * (.194 + .12 * side + .15 * rear + .17 * shade);
    float soft = window * (.22 + .51 * fresnel + .18 * bevel);
    float luster = .12 + .32 * sky + .25 * source + .31 * rimFill;
    float glimmer = lip * (.13 + .36 * sky + .56 * sun + .23 * window) + .18 * sun * bevel;
    float caustic = cut * (.62 * returnLight + .72 * farLip) * (.45 + luster);
    caustic *= .57 + .51 * keyLight;
    caustic += prism * (.14 + .23 * rimFill) + foot * (.09 + .18 * rimFill);
    glimmer *= .47 + .49 * keyLight + .28 * window;
    float gloss = (glimmer + caustic + .44 * fresnel * sky) * access;
    c = mix(c, vec3(1.,.998,.982), clamp(soft + gloss, 0., 1.));
    a += .14 * window + .47 * lip + .20 * seam + .19 * fresnel + .25 * caustic;

    // Break the reflected lip where it turns away from the window.
    float catchLight = bevel * (.13 + .48 * softbox + .28 * glint + .31 * window) * clarity;
    c = mix(c, vec3(.966,1.,1.), catchLight);
    a += .32 * catchLight;
    if (welkinNight > .5) {
      c = c * vec3(.076,.096,.10) + vec3(.004,.007,.006);
      c += vec3(.285,.339,.347) * min(1., .68 * glimmer + .84 * catchLight + .67 * caustic + .24 * soft);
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
      float edgeAA = clamp(fwidth(margin), .0007, .012);
      float inkAA = clamp(fwidth(photoEdge), .0007, .016);
      float paper = smoothstep(-.5 * edgeAA, .5 * edgeAA, margin) * step(0., sheet) * step(.005, -ray.z);
      float ink = smoothstep(-.5 * inkAA, .5 * inkAA, photoEdge);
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
      c = mix(c, art, .38 * echo * clarity);
      float amount = clarity * paper * (1. - .18 * secondary) * (.51 + .49 * front) * (1. - .61 * top);
      float tone = dot(content, vec3(.21,.72,.07));
      float reflection = .025 * fresnel + (.003 + .024 * tone) * window + .065 * cut + .075 * bevel;
      reflection += (.012 * glint + .044 * softbox) * (.38 + .62 * tone) * front;
      vec3 reflectedColor = mix(vec3(1.,.998,.972), vec3(.46,.55,.59), welkinNight);
      c = mix(c, mix(content, reflectedColor, reflection), amount);
      a = mix(a, 1., amount);
      // Light piped through the clear margin returns the colour of the
      // studio behind it. Keep the photograph and lettering untouched.
      float surround = front * (1. - paper) * clarity * (1. - bevel);
      float edgeRay = stripe(edge, .031 + .006 * p.x, .001, pixel + .005);
      // The opposite bevel catches a narrow, reversed image of the window.
      // Its footprint sweeps only with the viewing angle, including at night.
      float opposite = stripe(fillPoint.x - .46 * fillPoint.y, .28, .12, .78);
      float returnBeam = edgeRay * (.16 + .65 * softbox + .58 * opposite + .24 * window);
      vec3 transmitted = mix(vec3(.79,.934,.92), vec3(.057,.089,.090), welkinNight);
      c = mix(c, transmitted, .58 * surround);
      c = mix(c, reflectedColor, clamp(surround * returnBeam, 0., 1.));
      a += (.12 + .23 * softbox + .16 * glint + .56 * returnBeam) * surround;
    }

    c = mix(c, mix(vec3(.86,.85,.80),vec3(.016,.018,.014),welkinNight), smoothstep(.05,1.,haze));
    // Reach the room colour continuously before releasing the back row.
    float presence = 1. - smoothstep(.31, .89, haze);
    gl_FragColor = vec4(c, clamp(a + .18 * haze, 0., 1.) * presence);
    #include <colorspace_fragment>
  }
`;
