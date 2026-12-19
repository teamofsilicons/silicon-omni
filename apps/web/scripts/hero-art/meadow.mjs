import {seed,many,n,r,rand,pick,path,line,circle,ellipse,rect,group,shift,gradient,print} from "./studio.mjs"

seed(301)
const w=2520,h=520
const hill=(fn,col)=>path('M0 '+h+' '+many(w/4+1,i=>'L'+(i*4)+' '+n(fn(i*4)))+'V520H0Z',col)
const oval=(x,y,s,h,c)=>ellipse(x,y,s,h,c)
function cypress(x,y,s,c,d) {
  return group(shift(x,y,s),rect(-2,-17,4,18,c)+path("M0 -104Q-7 -89 -10 -53T0 -6Q13 -8 12 -37T0 -104Z",c)+
    many(36,()=>{const y=r(-90,-11);return circle(r(-8,8)*(y+100)/90,y,r(1.1,4),pick([c,c,d]))}))
}
function house(x,y,s){
  return group(shift(x,y,s),rect(-38,-40,75,40,"#f6eed0")+path("M-38 -38L-24 -62L-9 -38V0H-38Z","#d4ad92")+
    path("M-44 -36L-25 -63H22L42 -36H-7L-25 -58L-40 -36Z","#cc6539")+
    rect(6,-72,7,21,"#f4d9b1")+rect(5,-75,10,4,"#b96042")+rect(-26,-22,9,22,"#445361")+
    rect(4,-24,7,12,"#678596")+rect(23,-24,7,12,"#678596"))
}
const distant=x=>125-36*Math.cos(x*.006)+12*Math.sin(x*.014)+41*Math.cos(x*.001-1)
const valley=x=>233-94*Math.cos(x*.00245)+38*Math.sin(x*.005)
const meadow=x=>312+78*Math.sin(x*.00257-1.7)-22*Math.cos(x*.006-.6)
const foreground=x=>349+74*Math.cos(x*.003-3.8)+12*Math.sin(x*.017)
let art='<defs>'+gradient("down",["#e4ee89","#9ed670","#50b689","#26977b"])+gradient("bank",["#a2d64a","#4cb568","#007c65","#075667"])+gradient("water",["#aee6ee","#3c99c9"])+'</defs>'
art+=hill(distant,"#b8dcde")+hill(x=>distant(x)+36+58*Math.sin(x*.013+1),"#94ccd1")
art+=hill(x=>190-56*Math.cos(x*.003)-34*Math.cos(x*.011), "#79b9b5")
art+=hill(x=>205+54*Math.cos(x*.0058),"#9acb9b")
art+=many(320,()=>{const x=r(0,w);return circle(x,205+54*Math.cos(x*.0058),r(2,12),"#9acb9b")})
art+=rect(0,219,w,301,"url(#water)")+many(440,()=>rect(r(0,w),r(227,318),r(4,67),r(1,3),pick(["#b9edf4","#dbfdf6","#7ac6e1"])))
for(const x of [900,1520,1630])art+=group(shift(x,r(242,270),r(.5,.85)),path("M-30 0H30L19 6H-24Z","#286b93")+path("M0 -59V-5H-26ZM4 -45L18 -5H4Z","#fffdf4"))
art+=hill(valley,"url(#down)")+many(1400,()=>{const x=r(0,w);return ellipse(x,valley(x)+r(10,67),r(2,11),r(1,3),pick(["#8cc780","#cee988","#a9db78"]))})
for(const x of [80,230,320,620,710,776,836,1875,1980,2130,2370]){
  const y=valley(x)
  if(rand()<.7)art+=house(x,y+4,r(.6,1.04))
  for(let i=0;i<3;i++)art+=cypress(x+55+i*18,y+5,r(.45,1.08),"#337969","#4c9e7b")
}
art+=hill(meadow,"url(#down)")
art+=many(3400,()=>{const x=r(0,w),y=meadow(x)+r(0,118);return ellipse(x,y,r(2,10),r(.5,3.5),pick(["#85c85e","#d3e884","#cde79b","#86c74f"]))})
art+=many(45,()=>{const x=pick([r(0,466),r(1910,w)]);return cypress(x,meadow(x)+r(40,110),r(.7,1.68),"#297660","#429665")})
art+=hill(foreground,"url(#bank)")
for(let i=0;i<6700;i++){
  const x=r(0,w),y=r(foreground(x)+16,555),s=r(.4,1.46)
  art+=path('M'+n(x)+' '+n(y)+'l'+n(s*r(-13,20))+' '+n(-s*r(6,34))+'l'+n(-s*r(0,10))+' '+n(s*r(4,30))+'Z',pick(["#439758","#74b938","#1c8f62","#99c743","#c9d74b","#45985e"]))
}
function poppy(x,y,s,a){
  const dots=rand()>.56
  const red=pick(["#fb4a2f","#ffc42c","#ee4824","#ff6829","#fffef5","#fcfaf8","#ffef45"])
  return group(shift(x,y,s,a),line("M-15 89Q12 46 0 0","#537c42",2.4)+path("M-3 59Q-3 32 -28 38Z","#3f9242")+
    (dots?many(6,i=>group("rotate("+i*60+")",ellipse(0,-8,5,11,red))):path("M-18 -8Q-14 -17 -5 -10Q1 -22 7 -9Q14 -16 21 -4Q9 18 -6 10Q-15 9 -18 -8",red))+
    circle(0,0,5.3,dots?"#ffbd37":"#731e25"))
}
for(let i=0;i<1400;i++){
  const x=r(0,w)
  const y=foreground(x)+r(0,100)
  art+=circle(x,y,r(1,4),pick(["#ffe652","#ffffff","#f06c25","#d3e778","#d3f16a"]))
}
for(let i=0;i<260;i++){
 const x=r(0,w),side=Math.abs(x/w-.5)
 const s=r(.12,.75)*(.3+side*2.2)
 art+=poppy(x,foreground(x)+r(-54,145),s,r(-29,29))
}
for(const x of [90,130,343,494,545,1791,1859,2109,2230,2421])art+=poppy(x,r(357,487),r(1.25,2.15),r(-15,23))
await print("meadow",w,h,art,{grain:14,screen:4,quality:84})
