import { r, rand, n, pick, many, circle, rect, line, path, ellipse, group, shift, gradient, print } from "./studio.mjs"

const W=720,H=1080
const moon=circle(393,206,78,"#fff4af")+circle(431,170,71,"#232c77")
const stars=many(243,()=>circle(r(0,W),r(0,620),r(1,3.1),pick(["#afe0ff","#ffffff","#ede4a5"])))
const buildings=many(3,layer=>many(11,i=>{
  const x=i*78-16,y=260+layer*94+r(30,248),w=r(58,128),ink=["#4657b0","#2b397d","#172251"][layer]
  return group(shift(x,y),
    rect(0,0,w,H,ink)+rect(w*.6,0,w*.4,H,["#36459d","#222c70","#10193e"][layer])+
    rect(8,-16,28,18,ink)+
    (i%3===0?rect(13,-100,4,94,ink)+circle(15,-100,4,"#ff8875"):"")+
    many(Math.floor(w/18)*20,j=>rand()>.3?"":rect(j%Math.floor(w/18)*18+6,10+Math.floor(j/Math.floor(w/18))*19,10,9,pick(["#bbdcff","#ffc771","#cf9c69","#6899dd"])))
  )
}))
const sill=rect(0,777,W,303,"#151839")+rect(0,777,W,13,"#bf6264")+rect(0,802,W,12,"#8b3437")
const rack=group(shift(147,581),path("M0 0L107-67H437V225L335 295Z","#0a1032")+
  path("M0 0L107-67H437L333 0Z","#7381c8")+
  many(3,i=>group(shift(0,i*96),rect(0,0,333,94,"#1e2860")+rect(0,0,333,8,"#4661ad")+
    rect(13,14,307,66,"#070c21")+rect(12,81,310,2,"#6676b3")+
    many(4,j=>circle(j*23+39,45,6,pick(["#ff683a","#f4aa48","#9bdb32","#25efde"])))+
    many(14,j=>rect(136+j*12,26,6,39,"#394d81"))+
    path("M333 0L437 -67V-62L333 5Z","#41568a")))+
  line("M105 253C59 383 339 422 393 353S553 310 589 309","#ff792e",8)
)
const night='<defs>'+gradient("evening",["#141453","#2d3e98","#5186ce","#ff7764","#141939"])+'</defs>'+
  rect(0,0,W,H,"url(#evening)")+stars+moon+buildings+sill+ellipse(340,882,331,45,"#090d29")+rack
await print("there",W,H,night,{grain:16,quality:88})

const cloud=(x,y,s)=>group(shift(x,y,s),path("M0 0Q8-16 65-15C91-65 148-30 157-49C199-129 285-76 300-46Q367-51 372-24L458 0Z","#fffdf0"))
let bay='<defs>'+gradient("morning",["#50acf3","#96e2f7","#fdfac2","#5bc2ca"])+'</defs>'+
  rect(0,0,W,H,"url(#morning)")+circle(306,230,103,"#fff981")+cloud(-80,338,1)+cloud(389,265,.82)+
  line("M286 366q16-5 28 12q14-20 34-13M425 344q14-6 26 8q10-18 23-13M387 294q11 0 15 11q14-16 24-12","#1c5991",4)+
  path("M-8 428Q171 405 291 523Q516 429 725 560V744H0Z","#689da4")+
  rect(0,528,W,384,"#3faec2")+
  many(235,()=>rect(r(0,W),r(528,822),r(5,83),r(2,5),pick(["#60d5d0","#f6eeb7","#2984bb"])))+
  group(shift(430,585),path("M0 0L-14 20H-128L-153 0Z","#163873")+path("M-75-139L-81-8H-138Z","#fffce5")+path("M-70-117L-67-8H-11Z","#ffe190"))+
  path("M-9 483Q69 492 200 566L127 615L-1 642Z","#146762")+
  path("M733 433Q642 488 620 508L575 575L501 611L740 645Z","#226355")
function leaves(x,y,s){
  return group(shift(x,y,s),many(54,()=>{
    const h=r(148,468)
    return group(shift(0,0,1,r(-46,46)),path("M0 0Q-58 "+n(-h*.69)+" 0 "+n(-h)+"Q54 "+n(-h*.56)+" 0 0",pick(["#329351","#11636b","#e7df46","#599c3a","#709729","#1d715f"]))+
    line("M0 0V"+n(-h*.84),"#004043",2,.46))
  }))
}
bay+=leaves(-23,870,1)+leaves(747,910,1.28)+rect(0,810,W,299,"#ffaf62")+
  many(24,()=>rect(r(-70,544),r(818,H),r(45,300),r(2,6),pick(["#ffcd84","#f99147"])))+
  ellipse(370,930,362,41,"#d76c44")
const screen=rect(153,591,424,294,"#19354c")+rect(164,604,402,264,"#edeee2")+
  rect(164,604,402,27,"#cfdded")+many(3,i=>circle(178+i*15,617,5,["#ee6543","#ffb13e","#8dae58"][i]))+
  many(4,i=>circle(326+i*26,714,19,"#1c2e5d"))+rect(306,772,119,27,"#3659f5")+
  path("M153 885H577L648 935H80Z","#d7ddd9")+rect(80,935,568,10,"#224568")+
  path("M154 890H573L606 916H119Z","#384550")+rect(318,920,90,10,"#a8b6be")
await print("here",W,H,bay+screen,{grain:15,quality:88})
