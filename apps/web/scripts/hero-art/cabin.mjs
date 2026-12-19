import {seed,r,many,n,pick,path,line,circle,ellipse,rect,group,shift,gradient,print} from "./studio.mjs"

// Draw both views from the same elevations so the join stays exactly registered.
function spruce(x,y,s,ink){
  return group(shift(x,y,s),rect(-7,-265,14,265,ink)+many(32,i=>{
    const level=-295+i*7,span=i*1.52+4,dx=r(-5,5)
    return path('M0 '+n(level-30)+'L'+n(span+dx)+' '+n(level+12)+'L0 '+n(level+6)+'L'+n(-span+dx)+' '+n(level+22)+'Z',ink)
  }))
}
function cabin(plan){
  seed(214)
  const pen=plan?"#eefcff":"#30293c"
  const detail=plan?"#b4dfff":"#66252e"
  const fill=plan?"#2558cf":"#fcad55"
  const ink='stroke="'+pen+'" stroke-width="'+(plan?'2.6':'5')+'" stroke-linejoin="round"'
  const area=(d,color,outline=ink)=>path(d,plan?fill:color,outline)
  const stroke=(d,size=2,c=detail,op=1)=>line(d,c,size,op)
  let view='<defs>'+gradient("sky",["#2b63e3","#52bdf0","#fbdb99","#ffc584"])+gradient("pine",["#266359","#093153"])+gradient("lawn",["#ecbf63","#c96035","#2a3f58"])+gradient("wood",["#d55a34","#ef9a50","#eb8128"])+gradient("glass",["#173955","#1d7094","#ffdc9a"])+'</defs>'
  if(plan){
    view+=rect(0,0,1200,1200,fill)+many(50,i=>stroke('M0 '+i*24+'H1200M'+i*24+' 0V1200',i%5?1:1.65,"#c0ebff",i%5?.18:.35))
    view+=many(3,i=>stroke("M0 "+[285,710,939][i]+"H1200",1.8,"white",.6))
    view+=many(4,i=>stroke("M"+[223,523,818,924][i]+" 0V1200",1.6,"white",.64))
    view+=many(24,i=>stroke("M20 "+(i*50)+"h"+(i%5?11:22),2,"#def7ff",.8))
  }else{
    view+=rect(0,0,1200,1200,"url(#sky)")+circle(790,264,149,"#fff79f")
    view+=many(33,i=>{let x=r(-100,1200),y=r(56,490);return ellipse(x,y,r(20,135),r(2,11),pick(["#ffe7c8","#fceec6","#fff5d8"]))})
    view+=path("M0 465L134 300L202 373L391 157L593 427L714 373L834 481L975 308L1130 444L1200 384V885H0Z","#87a9d4")
    view+=path("M133 300L188 362L147 348L122 378L110 337L54 392ZM391 157L518 324L405 250L431 319L377 267L312 345L329 264L227 358ZM975 308L1096 421L982 365L942 396L976 338L899 407Z","#f2f2eb")
    view+=path("M0 389Q274 674 432 496T745 510Q1022 449 1200 258V1000H0Z","#558fb2")
    view+=path("M0 483Q248 393 457 610T1200 439V1000H0Z","#286580")
    const wood=["#245e72","#0c4c5c","#174458","#2f785e","#123c4b"]
    for(let i=0;i<68;i++)view+=spruce(r(-16,1216),r(690,870),r(.2,1.12),pick(wood))
    view+=rect(0,804,1200,396,"url(#lawn)")
    view+=many(560,()=>ellipse(r(-2,1200),r(810,1200),r(6,65),r(1,6),pick(["#ea954b","#f6cc73","#b04127","#47504d"])))
    view+=spruce(1097,919,2.56,"#1a4442")+spruce(1047,931,2.05,"#0b353e")+spruce(161,922,2.46,"#1b5949")+spruce(74,950,2.92,"#0e3740")
    view+=ellipse(546,932,484,49,"#611c20")
    view+=path("M501 933Q732 997 562 1040T464 1200H693Q481 1135 648 1071T575 925Z","#ffd087")
    view+=many(19,i=>ellipse(564+Math.sin(i/4)*81,944+i*13, r(12,69),r(3,12),"#f29b5b"))
  }
  view+=area("M231 612V930H908V602L544 249Z","#94392c")
  view+=area("M227 656L522 290L818 646V930H227Z","url(#wood)")
  view+=many(25,i=>{const y=331+24*i,dx=Math.min(290,(y-288)*.806);return stroke('M'+n(522-dx)+' '+y+'h'+n(dx*2),plan?1.8:4,detail,.78)})
  view+=area("M519 235H669L985 651H814Z","#c43225")
  view+=many(9,i=>stroke("M"+(525+i*17)+" 251l304 400",4,detail))
  view+=area("M721 390V266H810V492Z","#bb5b39")+area("M711 268V243H821V268Z","#7d3932")
  if(!plan)view+=stroke("M764 233C757 173 686 205 717 127Q742 84 669 61",18,"#fff",.5)
  view+=area("M150 685L522 229L891 682L856 704L522 296L181 704Z","#ec4727")
  view+=area("M163 660L520 224L676 224L989 651L969 673L657 251H544L898 676L881 691L522 254L174 680Z","#ffbd6b")
  view+=area("M210 680L523 293L837 680L813 692L523 336L236 692Z","#fff0ba")
  view+=area("M459 930V698Q522 645 585 698V931Z","#2a444a")
  view+=area("M477 785V714Q522 682 567 714V785Z","#ffdb74")
  view+=stroke("M522 704V784M479 745H565",6,pen)+circle(560,836,7,pen)
  for(const x of [276,634]){
    view+=area("M"+x+" 694h142v143h-142Z","#ffedbf")
    view+=area("M"+(x+12)+" 707h118v117h-118Z","#ffba59")
    view+=stroke("M"+(x+71)+" 709v114m-59 -67h118",8,pen)
    view+=area("M"+(x-8)+" 827h158v17h-158Z","#762d21")
  }
  view+=ellipse(522,521,90,90,plan?fill:"#ffdd96").replace("/>"," "+ink+"/>")
  view+=circle(522,521,77,plan?fill:"url(#glass)").replace("/>"," "+ink+"/>")
  view+=stroke("M522 445V598M446 521H598",8,pen)
  view+=many(3,i=>area('M'+(433-i*20)+' '+(909+i*17)+'h'+(175+i*40)+'v17h-'+(175+i*40)+'Z',pick(["#ca743c","#a9562c","#e59558"])))
  if(plan){
    const measure=(p,q)=>stroke(p,2.4)+stroke(q,3.6,pen)
    view+=measure("M190 1018H944M223 982v78M910 982v78","M208 1033l30 -30M895 1033l30 -30")
    view+=measure("M1025 193V997M1001 224h66M996 930h71","M1009 241l32 -32M1009 947l32 -32")
    view+=measure("M110 622V980M70 670h80M70 927h80","M94 686l32 -32M94 943l32 -32")
    view+=stroke("M298 414L200 300H102M456 463L231 187H113",2.6,pen)
    view+=many(5,i=>circle([298,456,110,223,910][i],[414,463,622,1018,1018][i],6,"white"))
    view+=stroke("M473 299Q518 339 567 299M337 1082H720M338 1098H515",2.9)
    view+=many(4,i=>group(shift(i%2?1145:56,i>1?1145:54),stroke("M-15 0H15M0 -15V15",2.5)))
  }else{
    for(let i=0;i<105;i++){
      const x=pick([r(0,363),r(748,1230)]),y=r(868,956)
      view+=ellipse(x,y,r(10,38),r(13,47),pick(["#324f44","#315864","#dd7a27","#df4a25","#274135"]))
    }
    view+=spruce(1179,1154,3.11,"#0e2d35")+spruce(17,1143,2.33,"#153944")
    view+=many(340,i=>{const x=pick([r(0,418),r(772,1215)]),y=r(913,1265);return group(shift(x,y,r(.4,1.33),r(-35,35)),path("M0 0Q-37 -32 -8 -71Q9 -57 0 0",pick(["#143958","#043c36","#485530","#dd5627","#eda22f"])))})
  }
  return view
}
for(const mode of [true,false])await print(mode?"drawing":"cabin",1200,1200,cabin(mode),{quality:91,grain:mode?7:14,screen:5})
