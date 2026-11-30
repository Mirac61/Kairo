// Szene der Startseite: ein WebGL-Bildpunktprogramm. Die Sonne steht hinter der Pyramide (Gegenlicht),
// beleuchtet wird nur die Seite, zu der sie seitlich steht, und der Schatten fällt nach vorn.
// Die Farbwerte beschreiben Licht und Stein, keine Oberfläche, und kommen deshalb nicht aus den Tokens.
// Nur der Grund ist die Hintergrundfarbe der Seite, damit in keiner Palette eine Kante entsteht.

const VERTEX = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'

const FRAGMENT = `precision highp float;
uniform vec2 res,sun,A,Lc,F,Rc,T;uniform vec3 sc,nl,nr,L,base;uniform vec4 quiet;uniform float t,hz,power,night,R,px;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*vn(p);p=p*2.03+7.1;a*=.5;}return v;}
float seg(vec2 p,vec2 a,vec2 b){vec2 pa=p-a,ba=b-a;return length(pa-ba*clamp(dot(pa,ba)/dot(ba,ba),0.,1.));}
float tri(vec2 p,vec2 a,vec2 b,vec2 c){
 float d=min(seg(p,a,b),min(seg(p,b,c),seg(p,c,a)));
 float s1=(b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x),s2=(c.x-b.x)*(p.y-b.y)-(c.y-b.y)*(p.x-b.x),s3=(a.x-c.x)*(p.y-c.y)-(a.y-c.y)*(p.x-c.x);
 return ((s1>=0.&&s2>=0.&&s3>=0.)||(s1<=0.&&s2<=0.&&s3<=0.))?-d:d;}
vec3 screen(vec3 a,vec3 b){return 1.-(1.-a)*(1.-clamp(b,0.,1.));}
void main(){
 vec2 p=vec2(gl_FragCoord.x,res.y-gl_FragCoord.y);
 vec2 ds=p-sun;float low=clamp((sun.y-res.y*.12)/(res.y*.12),0.,1.);
 float r=length(ds*vec2(1.,1.+low*.35));
 // Himmel: Dunstband am Horizont, zur Sonne hin heller, langsam ziehende Schleier
 float band=exp(-abs(p.y-hz)/(res.y*.2))*exp(-abs(p.x-sun.x)/(res.x*.55));
 float veil=fbm(vec2(p.x/px*.0028-t*.012,p.y/px*.011));
 vec3 sky=base+sc*power*(band*(.13+low*.09)*(.7+.6*veil)+.045*exp(-r/(res.y*.55)));
 // Streulicht: drei abklingende Schichten statt eines Kreises mit Rand
 vec3 glow=sc*power*(.46*exp(-r/(R*1.5))+.2*exp(-r/(R*5.5))+.07*exp(-r/(R*18.)))*(night>.5?.55:1.);
 vec3 col=screen(sky,glow);
 if(night>.5){
  // runde Sterne: je Zelle höchstens einer
  vec2 q=p/(px*7.),c=floor(q);
  float on=step(.987,h21(c))*step(p.y,hz);
  float dot_=1.-smoothstep(.05,.16,length(fract(q)-.5));
  col+=on*dot_*(.2+.22*h21(c+3.))*(.8+.2*sin(t*.7+h21(c+9.)*40.));
 }
 float disc=1.-smoothstep(R-1.2,R+1.6,length(ds));
 vec3 hot=mix(sc,vec3(1.,.975,.93),night>.5?.35:.82-low*.45);
 col=mix(col,mix(sc*1.08,hot,1.-smoothstep(R*.35,R,length(ds))),disc);
 // Boden: nimmt das Licht unter der Sonne auf, nach vorn dunkler
 if(p.y>hz){
  float g=(p.y-hz)/(res.y-hz);
  float refl=exp(-abs(p.x-sun.x)/(res.x*.3))*(1.-g);
  float sand=fbm(vec2(p.x/px*.012,(p.y-hz)/px*.07));
  col=base+sc*power*(.035+.12*refl)*(.65+.7*sand)*(1.-g*.7);
  float sd=min(tri(p,Lc,F,T),tri(p,F,Rc,T));col*=1.-.62*(1.-smoothstep(-6.,10.+g*30.,sd));
 }
 col=mix(col,base+sc*power*.1,exp(-abs(p.y-hz)/5.)*.55);
 // Pyramide
 float dl=tri(p,A,Lc,F),dr=tri(p,A,F,Rc),d=min(dl,dr);
 if(d<1.){
  bool left=dl<dr;vec3 n=left?nl:nr;
  float dif=max(dot(n,L),0.),hgt=clamp((hz-p.y)/max(hz-A.y,1.),0.,1.);
  float stone=fbm(p/px*.035)*.6+fbm(p/px*.19)*.4;
  vec3 lit=vec3(.30,.235,.175)*(.72+.56*stone)*sc*dif*power*1.15;
  vec3 amb=(left?vec3(.072,.063,.056):vec3(.056,.049,.044))*(.82+.36*stone)+sc*power*.022;
  vec3 face=lit+amb*(.8+.25*hgt);
  // Dunst am Fuß verbindet die Pyramide mit dem Horizont
  face=mix(face,base+sc*power*.11*(.4+exp(-abs(p.x-sun.x)/(res.x*.4))),pow(1.-hgt,3.)*.6);
  // Gegenlicht: Saum nur an den Außenkanten und nur nahe der Sonne
  float rim=min(seg(p,A,Lc),seg(p,A,Rc));
  face+=mix(sc,vec3(1.),.25)*power*exp(-rim/1.6)*exp(-length(p-sun)/(res.y*.3))*.95;
  face+=sc*power*exp(-seg(p,A,F)/1.3)*.07*hgt;
  face=screen(face,glow*.22);
  col=mix(col,face,1.-smoothstep(-.8,.8,d));
 }
 // unter der Textspalte weich abgedunkelt, damit alle Zeilen lesbar bleiben
 float s=smoothstep(quiet.x-160.*px,quiet.x,p.x)*(1.-smoothstep(quiet.y,quiet.y+quiet.z,p.x));
 s*=1.-(1.-smoothstep(R*1.3,R*3.6,length(ds)));
 col=mix(col,base+(col-base)*quiet.w,s);
 col+=(h21(p)-.5)*(2.2/255.);
 gl_FragColor=vec4(col,1.);
}`

type Vec = number[]
// Farbe des Lichts vom Aufgang bis zum Untergang; nachts Mondgrau.
const SKY: [number, Vec][] = [
  [0, [214, 92, 52]],
  [0.18, [240, 146, 82]],
  [0.5, [250, 218, 176]],
  [0.82, [238, 134, 70]],
  [1, [196, 74, 50]],
]
const MOON = [128, 148, 184]

const mix = (a: Vec, b: Vec, k: number) => a.map((v, i) => v + (b[i]! - v) * k)
const norm = (a: Vec) => {
  const length = Math.hypot(...a)
  return a.map((v) => v / length)
}

function tint(p: number): Vec {
  const i = SKY.findIndex(([stop]) => stop >= p)
  if (i < 1) return SKY[0]![1]
  const [a, from] = SKY[i - 1]!
  const [b, to] = SKY[i]!
  return mix(from, to, (p - a) / (b - a))
}

export interface SceneInput {
  width: number // Maße der Fläche in CSS-Pixeln
  height: number
  textLeft: number // linke und rechte Kante der Textspalte
  textRight: number
  progress: number // 0 bis 1, siehe sunState
  night: boolean
  base: Vec // Hintergrundfarbe der Seite, 0 bis 1
  seconds: number // für die langsame Bewegung
}

// Liefert null, wenn der Browser kein WebGL hergibt oder nur die CPU rechnen würde: dort bremst die Szene
// die ganze Seite, also lieber ohne.
export function createScene(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl', {
    antialias: false,
    powerPreference: 'low-power',
    failIfMajorPerformanceCaveat: true,
  })
  if (!gl) return null
  const program = gl.createProgram()!
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(program, 'a')
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

  const uniform = (name: string, values: Vec) => {
    const at = gl.getUniformLocation(program, name)
    if (values.length === 1) gl.uniform1f(at, values[0]!)
    else if (values.length === 2) gl.uniform2fv(at, values)
    else if (values.length === 3) gl.uniform3fv(at, values)
    else gl.uniform4fv(at, values)
  }

  // Zeichnet ein Bild und gibt zurück, wo die Sonne steht (für die Uhrzeit darunter).
  function draw(s: SceneInput): { x: number; y: number } {
    const { width: W, height: H, textLeft: left, textRight: right, progress: p, night } = s
    const k = Math.min(window.devicePixelRatio || 1, 1.25)
    if (canvas.width !== Math.round(W * k) || canvas.height !== Math.round(H * k)) {
      canvas.width = Math.round(W * k)
      canvas.height = Math.round(H * k)
      gl!.viewport(0, 0, canvas.width, canvas.height)
    }
    const elevation = Math.sin(Math.PI * p)
    const horizon = H * 0.84
    const apexY = H * 0.38
    const cx = right + (W - right) * 0.36
    const tall = horizon - apexY
    const half = tall * 1.12
    // Die Sonne bleibt über der Spitze, damit sie auch morgens und abends zu sehen ist.
    const to = W - 70
    const from = Math.min(right + 92, to)
    const sun = [from + p * (to - from), H * 0.24 - elevation * H * 0.12]
    // Lichtrichtung: seitlich und hinter der Pyramide (z negativ)
    const azimuth = (p - 0.5) * Math.PI * 1.12
    const altitude = 0.12 + elevation * 0.75
    const light = norm([
      Math.sin(azimuth) * Math.cos(altitude),
      Math.sin(altitude),
      -Math.cos(azimuth) * Math.cos(altitude) * 0.75,
    ])
    const reach = 0.45 + (1 - elevation) * 1.1
    const shadowTip = [
      cx - light[0]! * half * reach * 1.5,
      horizon + (H - horizon) * Math.min(1.1, 0.35 + reach * 0.55),
    ]

    uniform('res', [canvas.width, canvas.height])
    uniform('px', [k])
    uniform('t', [s.seconds])
    uniform('hz', [horizon * k])
    uniform('R', [(night ? 10 : 15 + (1 - elevation) * 5) * k])
    uniform('night', [night ? 1 : 0])
    uniform('power', [night ? 0.42 : 0.66 + 0.34 * elevation])
    for (const [name, point] of [
      ['sun', sun],
      ['A', [cx, apexY]],
      ['Lc', [cx - half, horizon]],
      ['F', [cx + half * 0.2, horizon + tall * 0.1]],
      ['Rc', [cx + half * 0.92, horizon - 2]],
      ['T', shadowTip],
    ] as const)
      uniform(name, [point[0]! * k, point[1]! * k])
    uniform(
      'sc',
      (night ? MOON : tint(p)).map((v) => v / 255),
    )
    uniform('base', s.base)
    uniform('L', light)
    uniform('nl', norm([-0.74, 0.52, 0.43]))
    uniform('nr', norm([0.5, 0.52, 0.69]))
    uniform('quiet', [left * k, right * k, 220 * k, 0.32])
    gl!.drawArrays(gl!.TRIANGLES, 0, 3)
    return { x: sun[0]!, y: sun[1]! }
  }

  return { draw }
}
