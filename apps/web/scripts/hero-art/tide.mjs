import { seed, many, r, pick, n, line, path, rect, circle, group, shift, gradient, print } from "./studio.mjs"

// One shoreline under three skies. Keep the coastline and reflections in
// registration so the boat stays on the same course across account changes.
const phases = [
  ["#fffbd6","#99c9cd","#418c9a","#1d667d","#153453","#2cabae","#82dde5","#0088b2","#064874","#fffdd5","#ff6630"],
  ["#fff0aa","#da9089","#a15969","#613a63","#241e49","#bd665d","#fb9265","#ba5480","#102a62","#ffde87","#cf4146"],
  ["#688ac5","#375389","#263a6e","#152854","#07153d","#1b3665","#3d73ae","#233f87","#090f3c","#d6e6ff","#ad4859"],
]
for(const [index,palette] of phases.entries()) {
  const [cloud,peak,far,near,ink,pine,light,mid,sea,glint,roof] = palette
  const paper = index===2 ? "#94aadb" : "#fff9cf"
  const W=2280, H=1200
  seed(444)
  // Leave the sky transparent so the sun stays round at every aspect ratio.
  let art = '<defs>'+gradient("sea",[light,mid,sea])+'</defs>'
  art += many(22,i=>{
    const x=i%2?r(1670,2370):r(-120,570),y=r(140,715)
    return group(shift(x,y,r(.45,1.6)),path("M-134 0Q-85 -9 -66 -7Q-52 -29 -21 -21Q8 -63 54 -22Q91 -22 95 -9Q173 -4 180 0Z",cloud)
      +rect(-121,7,113,2,cloud)+rect(37,7,155,2,cloud),'opacity=".65"')
  })
  if (index===2) {
    seed(728)
    art+=many(340,()=>circle(r(0,W),r(0,606),r(.4,2.6),pick(["#fffacd","#8aafe4"])))
  }
  seed(543)
  const ridge=(f,c)=>path('M0 950'+many(191,j=>'L'+12*j+' '+n(f(j*12)+r(-3,3)))+'V950Z',c)
  art+=ridge(x=>803-88*Math.cos(x*.004)+23*Math.sin(x*.014)+18*Math.cos(x*.025),peak)
  art+=ridge(x=>850-85*Math.cos(x*.005-1)+20*Math.sin(x*.014)+14*Math.sin(x*.009),far)
  art+=rect(0,880,W,320,"url(#sea)")
  art+=many(1600,()=>{
    const x=r(-90,W),y=r(881,H),a=n((y-880)/300)
    return line("M"+n(x)+" "+n(y)+"l"+n(r(5,140))+" 0",pick([ink,sea,glint,light,mid]),r(.7,2.1+4*a),r(.12,.65))
  })
  art+=many(310,()=>{
    const y=r(882,H),w=112+(y-880)*.41
    return rect(1800+(r(-w,w)+r(-w,w))*.5,y,r(2,69),r(.9,4.2),glint)
  })
  function pinetree(x,y,s) {
    return group(shift(x,y,s),rect(-2,-94,4,94,ink)+many(10,i=>
      path("M0 "+(-117+i*9)+"l"+(6+2*i)+" 28l-"+(6+2*i)+" -5l-"+(6+2*i)+" 5Z",i%3===0?near:ink)))
  }
  art+=path("M0 590L203 656L313 701L447 809L526 825L671 899H0Z",near)
  art+=many(155,()=>{const x=r(-50,560);return pinetree(x,602+.51*x,r(.29,1.84)*(1.6-x/500))})
  art+=path("M0 694L207 730L383 808L494 826L616 902L701 944H0Z",ink)
  art+=many(270,()=>{const x=r(0,560);return circle(x,666+Math.pow(x/560,1.56)*211,r(6,32),pick([pine,near,ink]))})
  art+=path("M0 928L96 713L262 774L329 785L408 835L471 841L621 933Z",near)
  art+=path("M113 717L201 734L195 776L400 852L283 823L334 923L201 890Z",pine)
  art+=path("M2280 626L2134 729L2014 799L1947 836L1895 875L1760 909H2280Z",near)
  art+=many(144,()=>{const x=r(1931,2320);return pinetree(x,877-.54*(x-1930),r(.17,.88)*(x-1780)/260)})
  art+=path("M2280 762L2108 790L1927 857L1898 900L1760 930H2280Z",ink)
  function house(x,y,s) {
    return group(shift(x,y,s),rect(-41,-45,93,45,paper)+path("M-43 -44L-12 -79L12 -42V0H-43Z",peak)
      +path("M-52 -39L-12 -83H34L63 -41H10L-12 -71L-43 -39Z",roof)+rect(26,-95,9,26,paper)
      +rect(-24,-26,14,26,ink)+rect(25,-33,12,17,index===2?glint:near))
  }
  art+=house(220,738,1.06)+house(423,825,.67)+house(2081,845,.87)+house(2191,844,.82)
  art+=group(shift(339,787),path("M-53 0L-30 -215H30L53 0Z",paper)+
    path("M-53 0L-30 -215L-9 -215L-13 0Z",peak)+path("M-35 -161H35L40 -109H-40ZM-47 -58H47L52 -10H-52Z",roof)+
    rect(-44,-225,88,12,ink)+rect(-28,-269,56,44,ink)+rect(-19,-260,38,30,glint)+
    path("M-40 -268L0 -299L40 -268Z",roof)+rect(-2,-319,4,22,ink)+circle(0,-319,5,ink)+
    rect(-5,-187,16,24,ink)+rect(-4,-96,15,24,ink)+rect(-10,-41,22,41,ink))
  art+=many(16,i=>{
    const x=i<10?r(0,621):r(1980,2280),y=i<10?r(950,1002):r(927,983)
    return group(shift(x,y,r(.43,1.42)),path("M-47 0L-13 -37L23 -29L51 0Z",ink)+path("M-47 0L-13 -37L23 -29L-9 -27Z",pine)+
      line("M-83 4H83M-113 11H32",glint,2,.83))
  })
  art+=many(15,i=>group(shift(i%2?r(245,555):r(1595,1710),r(338,718),r(.4,1.15),r(-19,19)),
    path("M-33 -8Q-19 -13 0 -5Q19 -21 33 -13Q13 -12 1 2Q-15 -9 -33 -8Z",ink)))
  await print("tide-"+index,W,H,art,{grain:13,screen:4,quality:82})
}
