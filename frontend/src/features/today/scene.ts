// Szene der Startseite: ein WebGL-Bildpunktprogramm. Die Sonne steht hinter der Pyramide (Gegenlicht),
// beleuchtet wird nur die Seite, zu der sie seitlich steht, und der Schatten fällt nach vorn.
// Die Farbwerte beschreiben Licht und Stein, keine Oberfläche, und kommen deshalb nicht aus den Tokens.
// Nur der Grund ist die Hintergrundfarbe der Seite, damit in keiner Palette eine Kante entsteht.

const VERTEX = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'

const FRAGMENT = `precision highp float;
uniform vec2 res,sun,A,Lc,F,Rc,T;uniform vec3 sc,nl,nr,L,base;uniform vec4 quiet;uniform float t,swell,hz,power,night,rain,live,kind,orb,R,px,day;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
// Eine Regenschicht: je Zelle höchstens ein Strich, Lage, Länge und Helligkeit gewürfelt, sonst sieht man das Raster.
// Maße in CSS-Pixeln; unten der Tropfen, nach oben verläuft die Spur.
float streaks(vec2 q,float wide,float tall,float speed,float thin,float r){
 vec2 w=vec2((q.x+q.y*.16)/wide,(q.y-mod(t,600.)*speed)/tall);
 float c=floor(w.x);w.y+=h21(vec2(c,7.))*9.;
 vec2 id=vec2(c,mod(floor(w.y),97.));
 float len=.3+.45*h21(id+3.),a=(fract(w.y)-1.+len)/len;
 float x=(fract(w.x)-.5-(h21(id+5.)-.5)*.6)*wide;
 return step(thin,h21(id))*max(a,0.)*smoothstep(1.,.93,a)*exp(-x*x/(r*r))*(.45+.55*h21(id+9.));
}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*vn(p);p=p*2.03+7.1;a*=.5;}return v;}
float seg(vec2 p,vec2 a,vec2 b){vec2 pa=p-a,ba=b-a;return length(pa-ba*clamp(dot(pa,ba)/dot(ba,ba),0.,1.));}
float tri(vec2 p,vec2 a,vec2 b,vec2 c){
 float d=min(seg(p,a,b),min(seg(p,b,c),seg(p,c,a)));
 float s1=(b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x),s2=(c.x-b.x)*(p.y-b.y)-(c.y-b.y)*(p.x-b.x),s3=(a.x-c.x)*(p.y-c.y)-(a.y-c.y)*(p.x-c.x);
 return ((s1>=0.&&s2>=0.&&s3>=0.)||(s1<=0.&&s2<=0.&&s3<=0.))?-d:d;}
vec3 screen(vec3 a,vec3 b){return 1.-(1.-a)*(1.-clamp(b,0.,1.));}
// Tagbild: statt Licht auf Dunkel liegen getönte Schichten auf hellem Grund, je näher desto kräftiger
vec3 shade(float a){return mix(base,sc*.38+vec3(.04,.09,.17),a);}
// Landschaften der Fokus-Seite: Schichten von hinten (hell, im Dunst) nach vorn (dunkel)
float tone(int i){return i==0?.19:i==1?.12:i==2?.065:.02;}
// ziehender Nebel am Fuß einer Schicht
float mist(vec2 p,float y,float n){return exp(-abs(p.y-y)/(res.y*.05))*fbm(vec2(p.x/px*.004-t*(.03+n*.012),p.y/px*.012+n*7.));}
vec3 mountains(vec3 col,vec2 p){
 for(int i=0;i<4;i++){
  float n=float(i);
  float ridge=res.y*(.60+n*.11-(.30-n*.045)*pow(fbm(vec2(p.x/px*(.0028+n*.0006)+n*19.7,n*3.1)),1.5)*1.5);
  if(p.y>ridge){
   float rim=exp(-(p.y-ridge)/(px*2.))*exp(-abs(p.x-sun.x)/(res.x*.22))*step(orb,1.5);
   col=day>.5?shade(.28+n*.2)*(.95+.1*fbm(p/px*.03))+rim*.12:base+sc*power*(tone(i)+rim*.22)*(.85+.15*fbm(p/px*.03));
  }
  float m=mist(p,res.y*(.62+n*.11),n);col=day>.5?mix(col,vec3(1.),m*.2):col+sc*power*m*.07;
 }
 return col;
}
// eine Tanne: Spitze oben, Zweige als Stufen
float pine(vec2 q,float c,float n){
 float h=(.55+.75*h21(vec2(c,n)))*res.y*(.11+n*.055);
 float d=q.y+h;if(d<0.)return 0.;
 float u=d/h;
 float x=abs(q.x-(h21(vec2(n,c))-.5)*.6-sin(t*.5+c)*.035*(1.-u));
 return 1.-smoothstep(-.03,.03,x-(u*.62+fract(u*7.)*.11*u));
}
vec3 forest(vec3 col,vec2 p){
 for(int i=0;i<4;i++){
  float n=float(i),w=px*(26.+n*24.);
  float floor_=res.y*(.70+n*.085)+res.y*.035*sin(p.x/px*.004+n*2.);
  float x=p.x/w+n*31.3,c=floor(x),tree=0.;
  for(int j=-1;j<=1;j++){float k=c+float(j);tree=max(tree,pine(vec2(x-k-.5,p.y-floor_),k,n));}
  if(p.y>floor_)tree=1.;
  col=mix(col,day>.5?shade(.34+n*.21):base+sc*power*tone(i),tree);
  float m=mist(p,floor_,n);col=day>.5?mix(col,vec3(1.),m*.25):col+sc*power*m*.09;
 }
 // Glühwürmchen über dem Vordergrund
 vec2 g=p/(px*90.),c=floor(g);
 float on=step(.86,h21(c+2.))*smoothstep(res.y*.55,res.y*.8,p.y);
 vec2 at=vec2(.5)+.3*vec2(sin(t*(.2+.3*h21(c))+h21(c+5.)*6.28),cos(t*(.25+.2*h21(c+7.))+h21(c+1.)*6.28));
 float glow=exp(-length(fract(g)-at)*38.)*(.35+.65*pow(.5+.5*sin(t*1.3+h21(c+4.)*30.),2.));
 return col+on*glow*vec3(.75,.82,.35)*(1.-day);
}
// Meer. Die Wellen (waves, march, slope) stammen aus „Very fast procedural ocean“ von afl_ext, MIT License,
// Copyright (c) 2017-2024 afl_ext, https://www.shadertoy.com/view/MdXyzX; Himmel und Farben sind von hier.
float waves(vec2 p,int n){
 float shift=length(p)*.1,turn=0.,freq=1.,speed=2.,w=1.,sum=0.,all=0.;
 for(int i=0;i<24;i++){
  if(i>=n)break;
  vec2 d=vec2(sin(turn),cos(turn));
  // Tempo auf Hundertstel gerundet: so läuft swell nach 200 Pi ohne Sprung von vorn
  float x=dot(d,p)*freq+swell*floor(speed*100.+.5)*.01+shift,v=exp(sin(x)-1.);
  p-=d*v*cos(x)*w*.38;
  sum+=v*w;all+=w;w*=.8;freq*=1.18;speed*=1.07;turn+=1232.399963;
 }
 return sum/all;
}
vec3 march(vec3 eye,vec3 ray){
 vec3 q=eye-ray*eye.y/ray.y;
 for(int i=0;i<24;i++){
  float h=waves(q.xz,9)-1.;
  float far=distance(q,eye);
  if(h+.01+.002*far>q.y)break;
  q+=ray*(q.y-h)*(1.+.05*far); // flache Strahlen in der Ferne: größere Schritte
 }
 return q;
}
vec3 slope(vec2 p,int n){
 float h=waves(p,n);
 return normalize(vec3(waves(p-vec2(.01,0.),n)-h,.01,waves(p-vec2(0.,.01),n)-h));
}
vec3 aim(vec2 p){return vec3((p.x-res.x*.5)/res.y*2.,(hz-p.y)/res.y*2.,1.5);}
vec3 sea(vec3 col,vec2 p){
 if(p.y<=hz)return col;
 vec3 eye=vec3(30.,1.5,0.),ray=normalize(aim(p)),q=march(eye,ray);
 float far=distance(q,eye);
 // in der Ferne glatter, sonst flimmert es
 vec3 n=normalize(mix(slope(q.xz,far<25.?24:16),vec3(0.,1.,0.),min(.93,sqrt(far*.01)*1.25)));
 float fres=.04+.96*pow(1.-max(0.,dot(-n,ray)),5.);
 vec3 up=reflect(ray,n);up.y=abs(up.y);
 // tief gerechnetes Licht zieht die Glitzerbahn bis zum Horizont
 vec3 orbAt=normalize(aim(sun)*vec3(1.,.55,1.));
 float s=max(0.,dot(up,orbAt))*step(orb,1.5);
 float crest=clamp(q.y+1.,0.,1.);
 vec3 sky=day>.5?mix(vec3(.86,.92,.97),vec3(.3,.55,.85),sqrt(up.y)):base+sc*power*(.08+.62*exp(-up.y*3.5));
 vec3 deep=day>.5?mix(vec3(.02,.17,.29),vec3(.10,.50,.56),crest*crest):base*.5+mix(sc,vec3(.15,.4,.7),.55)*power*(.04+.5*crest*crest);
 vec3 water=deep+sky*fres+sc*power*(.35*pow(s,12.)+1.6*pow(s,260.));
 return mix(water,col,exp(-(p.y-hz)/(res.y*.012)));
}
void main(){
 vec2 p=vec2(gl_FragCoord.x,res.y-gl_FragCoord.y);
 vec2 ds=p-sun;
 if(orb>.5&&orb<1.5)ds-=vec2(sin(t*.17)*4.,sin(t*.29)*1.4)*R;
 float low=clamp((sun.y-res.y*.12)/(res.y*.12),0.,1.);
 float r=length(ds*vec2(1.,1.+low*.35));
 // Himmel: Dunstband am Horizont, zur Sonne hin heller, langsam ziehende Schleier
 float band=exp(-abs(p.y-hz)/(res.y*.2))*exp(-abs(p.x-sun.x)/(res.x*.55));
 float veil=fbm(vec2(p.x/px*.0028-t*.012,p.y/px*.011));
 vec3 sky=base+sc*power*(band*(.13+low*.09)*(.7+.6*veil)+.045*exp(-r/(res.y*.55)));
 if(day>.5)sky=mix(base,vec3(.33,.57,.87),clamp(1.-p.y/hz,0.,1.)*.8)+vec3(.1,.07,.02)*band;
 // Streulicht: drei abklingende Schichten statt eines Kreises mit Rand
 vec3 glow=sc*power*(.46*exp(-r/(R*1.5))+.2*exp(-r/(R*5.5))+.07*exp(-r/(R*18.)))*(night>.5?.55:1.);
 glow*=step(orb,1.5)*(1.-.5*day);
 vec3 col=screen(sky,glow);
 // Polarlicht: drei wehende Bänder mit Strahlen
 if(orb>1.5&&orb<2.5)for(int i=0;i<3;i++){
  float n=float(i),x=p.x/px;
  float d=p.y-res.y*(.2+.09*n)-res.y*.16*(fbm(vec2(x*.0022+n*3.1+t*.035,n*5.))-.45);
  float band=d<0.?exp(d/(res.y*.13)):exp(-d/(res.y*.018));
  float a=band*(.45+.55*vn(vec2(x*.045+n*9.,t*.35)))*(.22-.05*n);col=day>.5?mix(col,mix(sc,sc.gbr,n*.3),a*2.4):col+mix(sc,sc.gbr,n*.3)*a;
 }
 // Fokus: Wolken, die man ziehen sieht; Boden und Pyramide liegen davor
 float cloud=fbm(vec2(p.x/px*.004-t*.06,p.y/px*.011+t*.008));
 float puff=live*smoothstep(.42,.78,cloud)*(1.-smoothstep(hz*.55,hz,p.y));
 col=day>.5?mix(col,vec3(1.),puff*.75):col+sc*power*puff*.17;
 col+=step(.5,kind)*sc*power*.24*pow(clamp(p.y/hz,0.,1.),2.5)*(1.-.7*day);
 if(day<.5&&rain<.5&&(night>.5||orb>2.5)){
  // runde Sterne: je Zelle höchstens einer
  vec2 q=p/(px*7.),c=floor(q);
  float on=step(.987,h21(c))*step(p.y,hz);
  float dot_=1.-smoothstep(.05,.16,length(fract(q)-.5));
  col+=on*dot_*(.2+.22*h21(c+3.))*(.8+.2*sin(t*.7+h21(c+9.)*40.));
 }
 float disc=1.-smoothstep(R-1.2,R+1.6,length(ds));
 vec3 hot=mix(sc,vec3(1.,.975,.93),night>.5?.35:.82-low*.45);
 if(orb<.5)col=mix(col,mix(sc*1.08,hot,1.-smoothstep(R*.35,R,length(ds))),disc);
 else if(orb<1.5){
  // Planet mit gekipptem Ring; die hintere Ringhälfte liegt dahinter
  float rr=R*2.6;vec2 q=ds/rr,e=mat2(.94,.34,-.34,.94)*q;float l=length(q),er=length(vec2(e.x,e.y*3.4));
  float body=1.-smoothstep(1.-1.5/rr,1.+1.5/rr,l);
  float lit=max(dot(vec3(q,sqrt(max(0.,1.-l*l))),normalize(vec3(-.6,-.5,.62))),0.);
  // Länge auf der Kugel: Bänder und Flecken wandern, der Planet dreht sich
  float lon=atan(e.x,sqrt(max(0.,1.-l*l)))-mod(t,628.318)*.3;
  vec2 globe=vec2(cos(lon),sin(lon))*2.2+vec2(0.,e.y*3.);
  float spots=vn(globe*1.7)*.6+vn(globe*4.1)*.4;
  col=mix(col,sc*(.1+.8*lit)*(.7+.18*sin(e.y*12.+vn(globe)*3.)+.55*smoothstep(.45,.8,spots)),body);
  float turn=mod(t,628.318)*.5;vec2 o=mat2(cos(turn),sin(turn),-sin(turn),cos(turn))*(vec2(e.x,e.y*3.4)/max(er,.01));
  float ring=smoothstep(1.35,1.45,er)*(1.-smoothstep(1.9,2.05,er))*(.65+.35*sin(er*38.))*(.45+.9*vn(o*5.+er*9.));
  col=mix(col,sc*.9,ring*.7*(e.y>0.?1.:1.-body));
 }else if(orb>2.5)for(int i=0;i<2;i++){
  // Sternschnuppen: alle paar Sekunden eine, immer woanders
  float n=float(i),every=5.+n*3.7,k=floor(t/every+n*.5),a=fract(t/every+n*.5)*every;
  if(a<1.2){
   vec2 dir=normalize(vec2(-.85,.42));
   vec2 head=vec2(res.x*(.3+.65*h21(vec2(k,n))),res.y*(.04+.3*h21(vec2(n+2.,k))))+dir*a*res.x*.26;
   float tail=1.-clamp(dot(head-p,dir)/(res.x*.09),0.,1.);
   float m=exp(-seg(p,head-dir*res.x*.09,head)/(px*1.3))*tail*(1.-a/1.2);col=day>.5?mix(col,sc*.85,min(1.,m*1.5)):col+vec3(.85,.9,1.)*m;
  }
 }
 // Boden: nimmt das Licht unter der Sonne auf, nach vorn dunkler
 if(kind<.5&&p.y>hz){
  float g=(p.y-hz)/(res.y-hz);
  float refl=exp(-abs(p.x-sun.x)/(res.x*.3))*(1.-g);
  float sand=fbm(vec2(p.x/px*.012,(p.y-hz)/px*.07));
  col=base+sc*power*(.035+.12*refl)*(.65+.7*sand)*(1.-g*.7);
  if(day>.5)col=mix(vec3(.92,.83,.66),vec3(.75,.61,.43),g)*(.92+.16*sand)+refl*.06;
  float sd=min(tri(p,Lc,F,T),tri(p,F,Rc,T));col*=1.-(.62-.4*day)*(1.-smoothstep(-6.,10.+g*30.,sd));
 }
 col=mix(col,day>.5?vec3(.94,.91,.84):base+sc*power*.1,exp(-abs(p.y-hz)/5.)*.55*step(kind,.5));
 if(kind>2.5)col=forest(col,p);else if(kind>.5&&kind<1.5)col=mountains(col,p);else if(kind>1.5)col=sea(col,p);
 // Pyramide
 float dl=tri(p,A,Lc,F),dr=tri(p,A,F,Rc),d=min(dl,dr);
 if(kind<.5&&d<1.){
  bool left=dl<dr;vec3 n=left?nl:nr;
  float dif=max(dot(n,L),0.),hgt=clamp((hz-p.y)/max(hz-A.y,1.),0.,1.);
  float stone=fbm(p/px*.035)*.6+fbm(p/px*.19)*.4;
  vec3 lit=vec3(.30,.235,.175)*(.72+.56*stone)*sc*dif*power*1.15;
  vec3 amb=(left?vec3(.072,.063,.056):vec3(.056,.049,.044))*(.82+.36*stone)+sc*power*.022;
  vec3 face=lit+amb*(.8+.25*hgt);
  // Dunst am Fuß verbindet die Pyramide mit dem Horizont
  if(day>.5)face=mix(vec3(.58,.45,.32),vec3(.97,.83,.59),dif)*(.86+.28*stone)*(.94+.06*hgt);
  face=mix(face,day>.5?vec3(.9,.82,.67):base+sc*power*.11*(.4+exp(-abs(p.x-sun.x)/(res.x*.4))),pow(1.-hgt,3.)*(.6-.25*day));
  // Gegenlicht: Saum nur an den Außenkanten und nur nahe der Sonne
  float rim=min(seg(p,A,Lc),seg(p,A,Rc));
  face+=step(orb,1.5)*mix(sc,vec3(1.),.25)*power*exp(-rim/1.6)*exp(-length(p-sun)/(res.y*.3))*.95*(1.-.7*day);
  face+=sc*power*exp(-seg(p,A,F)/1.3)*.07*hgt;
  face=screen(face,glow*.22);
  col=mix(col,face,1.-smoothstep(-.8,.8,d));
 }
 // unter der Textspalte weich abgedunkelt, damit alle Zeilen lesbar bleiben
 float s=smoothstep(quiet.x-160.*px,quiet.x,p.x)*(1.-smoothstep(quiet.y,quiet.y+quiet.z,p.x));
 s*=1.-(1.-smoothstep(R*1.3,R*3.6,length(ds)));
 col=mix(col,base+(col-base)*quiet.w,s);
 if(rain>.5){
  // Regenwetter: Farben blasser, Dunst am Horizont, darauf drei Schichten in der Tiefe
  float lum=dot(col,vec3(.299,.587,.114));
  col=mix(col,lum*mix(vec3(.93,.98,1.08),vec3(.84,.89,.96),day),mix(.25,.6,day));
  col=mix(col,day>.5?vec3(.66,.71,.77):base+sc*.1,.45*exp(-abs(p.y-hz)/(res.y*.16)));
  vec2 q=p/px;
  float drops=streaks(q,7.,64.,480.,.5,.6)*.2+streaks(q+31.,17.,150.,820.,.6,.8)*.3+streaks(q+77.,64.,310.,1250.,.6,1.4)*.34;
  col=mix(col,mix(vec3(.68,.76,.88),vec3(.97,.98,1.),day),drops);
 }
 col+=(h21(p)-.5)*(2.2/255.);
 gl_FragColor=vec4(col,1.);
}`

type Vec = number[]
// Reihenfolge = Wert von kind im Shader; dazu die Höhe des Horizonts
export const LANDSCAPES = ['Pyramide', 'Berge', 'Meer', 'Wald'] as const
const HORIZON = [0.84, 0.82, 0.52, 0.84]
// Lichtfarben der Fokus-Seite; „Abendrot“ folgt wie die Startseite dem Tageslauf
export const COLORS = ['Abendrot', 'Eisblau', 'Violett', 'Polargrün', 'Rosa'] as const
export const TINTS = [null, [112, 164, 255], [172, 128, 255], [96, 214, 164], [255, 128, 172]]
// Was am Himmel steht; Reihenfolge = Wert von orb im Shader
export const SKIES = ['Sonne & Mond', 'Planet', 'Polarlicht', 'Sternschnuppen'] as const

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
  rain?: boolean
  live?: boolean // ziehende Wolken (Fokus)
  kind?: number // Index in LANDSCAPES
  color?: number // Index in COLORS
  orb?: number // Index in SKIES
  day?: boolean // Tagbild fürs helle Design (Fokus)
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
    const { width: W, height: H, textLeft: left, textRight: right, progress: p } = s
    const night = s.night && !s.day
    // Das Meer rechnet je Bildpunkt viel: höchstens 1,6 Millionen, große Fenster werden etwas weicher
    const most = s.kind === 2 ? Math.sqrt(1.6e6 / (W * H)) : 1.25
    const k = Math.min(window.devicePixelRatio || 1, 1.25, most)
    if (canvas.width !== Math.round(W * k) || canvas.height !== Math.round(H * k)) {
      canvas.width = Math.round(W * k)
      canvas.height = Math.round(H * k)
      gl!.viewport(0, 0, canvas.width, canvas.height)
    }
    const elevation = Math.sin(Math.PI * p)
    const horizon = H * (HORIZON[s.kind ?? 0] ?? 0.84)
    const apexY = H * 0.38
    const cx = right + (W - right) * 0.36
    const tall = horizon - apexY
    const half = tall * 1.12
    // Die Sonne bleibt über der Spitze, damit sie auch morgens und abends zu sehen ist.
    const planet = s.orb === 1
    const to = W - (planet ? 130 : 70)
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
    uniform('swell', [s.seconds % (200 * Math.PI)])
    uniform('hz', [horizon * k])
    uniform('R', [(night ? 10 : 15 + (1 - elevation) * 5) * k])
    uniform('night', [night ? 1 : 0])
    uniform('power', [night ? (s.live ? 0.62 : 0.42) : 0.66 + 0.34 * elevation])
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
      // Polarlicht ist ohne eigene Wahl grün, nicht orange
      (TINTS[s.color ?? 0] ?? (s.orb === 2 ? TINTS[3]! : night ? MOON : tint(p))).map(
        (v) => v / 255,
      ),
    )
    // am Tag bringt die Szene ihren eigenen Himmel mit: diese Farbe liegt am Horizont
    uniform('base', s.day ? [0.82, 0.89, 0.96] : s.base)
    uniform('day', [s.day ? 1 : 0])
    uniform('rain', [s.rain ? 1 : 0])
    uniform('live', [s.live ? 1 : 0])
    uniform('kind', [s.kind ?? 0])
    uniform('orb', [s.orb ?? 0])
    uniform('L', light)
    uniform('nl', norm([-0.74, 0.52, 0.43]))
    uniform('nr', norm([0.5, 0.52, 0.69]))
    // auf der Fokus-Seite liegt der Text auf eigenen Flächen, eine Abdunklung gäbe nur eine sichtbare Kante
    uniform('quiet', [left * k, right * k, 220 * k, s.live ? 1 : 0.32])
    gl!.drawArrays(gl!.TRIANGLES, 0, 3)
    return { x: sun[0]!, y: sun[1]! + (planet ? 30 : 0) } // die Uhrzeit steht unter dem Planeten
  }

  return { draw }
}
