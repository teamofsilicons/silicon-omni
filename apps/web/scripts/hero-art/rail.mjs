import { r, pick, n, many, path, rect, line, circle, group, shift, gradient, print } from "./studio.mjs"

const W=2400,H=1010
// Three successive ridges of the pass, split into sunlit faces and shadow.
function crag(x,y,w,h,sky,snow,face) {
  const ridge=(a,b,c,d,q=12)=>many(q,i=>{
    const k=(i+1)/q
    return "L"+n(a+(c-a)*k+(k===1?0:r(-9,10)))+" "+n(b+(d-b)*k+(k===1?0:r(-11,10)))
  })
  return group(shift(x,y),
    path("M0 0"+ridge(0,0,w,h)+"H"+(-w)+ridge(-w,h,0,0),sky)+
    path("M0 0"+ridge(0,0,w,h)+ridge(w,h,w*.16,h*.68,7)+ridge(w*.16,h*.68,0,0,6),face)+
    path("M0 0"+ridge(0,0,w*.43,h*.45,6)+ridge(w*.43,h*.45,w*.15,h*.21,5)+
      "l22 72L0 25l-64 102 21-66"+ridge(-43,61,-w*.51,h*.52,7)+ridge(-w*.51,h*.52,0,0,7),snow)+
    many(28,()=>{
      const k=r(.08,.56),side=pick([-1,1]),x=w*r(.1,.78)*k*side,y=h*k
      return path("M"+n(x)+" "+n(y)+"l"+n(side*r(12,44))+" "+n(r(20,50))+" -7 -21Z",side===1?sky:snow,'opacity=".45"')
    })
  )
}
function pines(w,x,y,height,color) {
  return many(Math.floor(w/7),j=>{
    const cx=x+j*7,cy=y+Math.sin(j*.17)*12,ht=height*r(.33,1.13)
    return group(shift(cx,cy,ht/100),path("M0-100L-9-59L-5-61L-14-37L-9-41L-19-11L-10-18L-23 13H21L11-15L18-10L9-43L14-36L5-64L10-59Z",color))
  })
}
let sky='<defs>'+gradient("air",["#060f2e","#0b2357","#164881","#497ab2","#ea9692","#ffe29d"])+
  gradient("lake",["#547ebb","#204076","#0e2250"])+'</defs>'+rect(0,0,W,H,"url(#air)")+
  many(1240,()=>{ const x=r(0,W),y=r(0,750),a=r(.28,1.65)
    return circle(x,y,a,pick(["#90bce8","#e1fffd","#628ed0","#fff7bc"]))+
      (a>1.6?path("M-1-1L0-8L1-1L6 0L1 1L0 9L-1 1L-6 0Z","#fff9d8",'transform="'+shift(x,y)+'"'):"")
  })+
  many(28,()=>{const x=r(0,W),y=r(570,805)
    return path("M"+n(x)+" "+n(y)+"q"+n(r(40,100))+" -12 320 -4l-195 5 47 6Z","#ffc7a9",'opacity=".21"')})
sky+=many(11,i=>crag(261*i-60,r(556,735),r(350,510),430,"#6686bc","#ffc6b2","#526daa"))
for(const [x,y,w] of [[300,485,510],[110,389,641],[1755,536,552],[2323,294,625],[2104,431,581],[540,592,505]]){
  sky+=crag(x,y,w,583,"#345592","#a5c5f5","#203e7d")
}
const hills=(base,offset,col)=>{
  const y=x=>base-260*Math.pow(Math.abs(x-1200)/1260,1.7)+14*Math.sin(x/53+offset)+38*Math.sin(x/122+offset)
  return path("M-2 1050"+many(245,i=>"L"+i*10+" "+n(y(i*10)+r(-5,5)))+"V1050Z",col)
}
sky+=hills(814,25,"#203c78")+hills(911,0,"#0f2b5f")+
 rect(0,819,W,H-819,"url(#lake)")+
 many(970,()=>{const x=r(0,W),y=r(820,H);return rect(x,y,r(2,63),r(.5,2.5),pick(["#94b6c8","#223863","#1e3566","#4970a5"]))})+
 path("M0 890V605L295 710L713 816L1330 828L1870 838L2060 748L2400 633V893L2068 847L1590 845L820 839L250 860Z","#102755")+
 many(435,()=>{const x=r(0,W),y=830-Math.pow(Math.abs(x-1200)/1320,3)*r(16,180);return rect(x,y,r(2,7),r(2,4),pick(["#fbaa6d","#ffdf9f","#ffe7a2","#eb662e"]))})+
 pines(500,0,826,127,"#0b1c40")+pines(500,W-460,830,173,"#0b1c40")+
 pines(240,-30,991,458,"#061633")+pines(185,W-155,992,507,"#061633")
await print("pass",W,H,sky,{grain:8,screen:4,quality:88})

// The rolling stock is one continuous print. The viaduct and the exhaust move independently.
const black="#061022",brass="#ffb144",shade="#932a17"
const wheel=(x,y,s)=>circle(x,y,s,black)+circle(x,y,s*.93,"#4e6272")+circle(x,y,s*.82,black)+
  many(12,i=>group(shift(x,y,1,i*30),rect(0,-1,s*.78,2,"#566378")))+circle(x,y,s*.25,brass)
const axle=x=>wheel(x,157,19)+wheel(x+44,157,19)+rect(x-3,155,50,6,black)
function coach(i){
  let art=rect(-18,130,369,13,black)+axle(32)+axle(254)+rect(78,139,157,18,black)+rect(0,39,330,99,black)+
    path("M-2 44Q0 25 20 25H309Q324 24 334 44Z","#263555")+rect(18,26,298,2,"#8090ad")+
    rect(2,48,326,83,"#922216")+rect(2,55,326,44,"#601c18")+rect(2,105,325,3,brass)+
    rect(2,125,325,3,"#fe8932")+rect(127,113,76,5,"#200f1e")
  for(let j=0;j<10;j++){
    const x=j*31+12
    const glow=pick(["#ff9e30","#ffcf44","#fff1a4","#ffbd40"])
    art+=rect(x,61,26,32,glow)+rect(x,61,26,4,"#ff8426")+rect(x+11,61,2,32,"#e7862c")
    if(r(0,1)>.38) art+=circle(x+10,80,5,"#602222")+path("M"+(x+2)+" 93q6 -18 16 0Z","#602222")
  }
  if(!i)art+=circle(-2,104,7,"#ff512b")
  return group(shift(i*342+4,0),art)
}
const engine=group(shift(1371,0),
  rect(0,123,454,18,black)+rect(0,56,125,65,"#131f36")+rect(1,100,121,11,"#cb3f28")+
  path("M0 62L36 39L73 35L112 52L117 62Z","#14253d")+
  rect(137,33,108,84,"#912215")+rect(137,34,105,63,"#12203b")+rect(150,45,34,41,"#ff9733")+
  rect(186,45,31,41,"#ffc048")+rect(124,18,127,15,"#061326")+rect(124,18,127,3,"#718bac")+
  rect(232,64,203,56,"url(#boiler)")+rect(223,47,215,23,"#1a2646")+rect(231,46,218,4,"#adadc0")+
  many(4,j=>rect(248+49*j,53,6,66,"#a94c2a"))+
  rect(245,87,196,4,"#f8b767")+circle(299,45,23,"#1a2646")+rect(277,37,43,21,"#1a2646")+
  path("M380 54V33L365 10V3H435V10L420 33V54Z","#0a1528")+rect(365,6,70,4,"#af5a31")+
  rect(430,54,23,71,black)+circle(457,76,11,"#fff1a4")+rect(137,105,79,4,brass)+
  path("M426 137L466 139L496 174H435Z","#ab2617")+
  axle(39)+wheel(168,147,29)+wheel(232,145,31)+wheel(305,145,31)+wheel(378,145,31)+wheel(431,156,20)+
  line("M164 154H382L431 122","#b7a597",7)+rect(273,121,184,7,"#ee6229"))
await print("express",1888,177,'<defs>'+gradient("boiler",["#2c3a51","#1a2542","#071124"])+'</defs>'+many(4,coach)+engine,{grain:4,quality:94})
