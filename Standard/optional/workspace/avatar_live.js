(()=>{'use strict';
const {rig,atlas,vertex,fragment}={"rig":{"W":1086,"H":1448,"bind":{"eye_R":[449,567],"eye_R_xMin":[425,567.5],"eye_R_xMax":[473,567.5],"eye_R_yMin":[448,542],"eye_R_yMax":[449,592],"eye_L":[666.5,567],"eye_L_xMin":[643,567.5],"eye_L_xMax":[690,567],"eye_L_yMin":[666.5,542],"eye_L_yMax":[666.5,592],"mouth":[559.5,619.5],"mouth_xMin":[532,614.5],"mouth_xMax":[587,615],"mouth_yMin":[535,613],"mouth_yMax":[560,626],"chin":[553,705],"clasp":[552,770],"moon":[688,161],"bow":[236,416],"hair_root":[560,266],"hair_tip":[541,553],"root_R":[307,366],"lock_R":[399,637],"root_L":[773,300],"lock_L":[710,633],"brow_R_outer":[438,489],"brow_R_inner":[487,489],"brow_L_inner":[656,490],"brow_L_outer":[705,490],"jaw_R":[389,658],"jaw_L":[718,658],"neck":[552.7,724.5],"shoulder_R":[437,807],"elbow_R":[391,888],"wrist_R":[343,947],"hand_R":[307,971],"shoulder_L":[660,807],"elbow_L":[702,888],"wrist_L":[749,947],"hand_L":[783,971],"pelvis":[546,1043],"knee_R":[460,1155],"ankle_R":[442,1244],"sole_R":[438,1399],"knee_L":[625,1155],"ankle_L":[644,1244],"sole_L":[650,1399]},"goals":[{"eye_R":[-16.84558823529401,-36.25],"eye_L":[-25.374999999999893,-23.455882352941178],"mouth":[-37.10294117647048,-40.51470588235294]},{"eye_R":[-5.757352941176325,-26.227941176470612],"eye_L":[0.6397058823530867,-26.227941176470612],"mouth":[-1.492647058823384,-29.426470588235315]},{"eye_R":[44.56617647058843,-27.933823529411814],"eye_L":[24.30882352941196,-42.8602941176471],"mouth":[55.227941176470786,-50.32352941176475]},{"eye_R":[-27.080882352941092,-2.1323529411764706],"eye_L":[-43.07352941176462,0],"mouth":[-43.07352941176462,-1.0661764705882353]},{"eye_R":[0,0],"eye_L":[0,0],"mouth":[0,0]},{"eye_R":[46.911764705882355,-2.772058823529315],"eye_L":[27.720588235294116,-2.772058823529315],"mouth":[46.911764705882355,-2.772058823529315]},{"eye_R":[-21.53676470588228,39.02205882352931],"eye_L":[-37.52941176470581,53.94852941176461],"mouth":[-31.1323529411764,41.154411764705785]},{"eye_R":[0.6397058823530867,55.44117647058823],"eye_L":[-2.5588235294116193,53.30882352941177],"mouth":[-0.42647058823514866,50.11029411764706]},{"eye_R":[40.727941176470885,57.786764705882156],"eye_L":[19.404411764706172,41.79411764705863],"mouth":[32.198529411764994,46.05882352941157]}],"groups":{"shell":["back","neck","lock_R","lock_L","ear_R","ear_L","face","brow_R","brow_L","side_R","side_L","fringe_R","fringe_L","fringe_C","hat","bow"],"eye_R":["eye_R"],"eye_L":["eye_L"],"mouth":["mouth"],"legs_R":["leg_R","sock_R","boot_R"],"legs_L":["leg_L","sock_L","boot_L"],"dress":["torso","skirt"],"upper_R":["upper_R"],"hand_R":["hand_R"],"fore_R":["fore_R"],"upper_L":["upper_L"],"hand_L":["hand_L"],"fore_L":["fore_L"],"cape":["cape_R","cape_L","collar","clasp"]},"grid":10,"files":{"shell":[72,21,996,1033],"eye_R":[411,534,77,73],"eye_L":[629,534,77,73],"mouth":[515,605,91,33],"legs_R":[48,1055,504,359],"legs_L":[548,1055,518,377],"dress":[322,758,450,351],"upper_R":[347,773,146,160],"hand_R":[266,919,108,90],"fore_R":[302,861,121,114],"upper_L":[603,773,146,160],"hand_L":[722,919,105,90],"fore_L":[670,861,123,116],"cape":[331,704,435,216],"lining":[228,800,640,240]},"limits":{"hairX":12,"hairY":8},"source":"f31d42dcb9efaed73e4379999d3cb9acae911ad6edb4a5f484090a9066779a3b","presets":[{"title":"待機","u":0,"v":0,"lean":0,"bow":0,"lift":0,"reach":[0,0],"flex":[0,0],"wrist":[0,0],"step":0,"skew":0},{"title":"挨拶","u":0.25,"v":-0.18,"lean":-2,"bow":0,"lift":-4,"reach":[86,7],"flex":[-1,-11],"wrist":[-6,-4],"step":0,"skew":0},{"title":"傾聴","u":0.4,"v":0.06,"lean":5,"bow":0,"lift":1,"reach":[10,90],"flex":[-17,28],"wrist":[-11,-22],"step":0,"skew":0},{"title":"思考","u":0.24,"v":0.24,"lean":3,"bow":0,"lift":1,"reach":[-28,-42],"flex":[-142,-46],"wrist":[-8,8],"step":0,"skew":0},{"title":"首かしげ","u":0.3,"v":-0.1,"lean":6,"bow":0,"lift":2,"reach":[24,24],"flex":[75,71],"wrist":[-22,-22],"step":0,"skew":0},{"title":"お辞儀","u":0,"v":0.85,"lean":0,"bow":1,"lift":0,"reach":[-46,-44],"flex":[-32,-26],"wrist":[2,-17],"step":0,"skew":0},{"title":"大喜び","u":0,"v":-0.65,"lean":0,"bow":0,"lift":-12,"reach":[100,97],"flex":[-4,1],"wrist":[-20,-21],"step":0,"skew":0},{"title":"びっくり","u":0,"v":-0.2,"lean":0,"bow":0,"lift":-5,"reach":[67,69],"flex":[-15,-15],"wrist":[-19,-18],"step":0,"skew":0},{"title":"照れ笑い","u":-0.35,"v":0.44,"lean":-4,"bow":0,"lift":2,"reach":[-8,-9],"flex":[139,137],"wrist":[-5,-4],"step":0,"skew":0},{"title":"応援","u":0,"v":-0.2,"lean":1,"bow":0,"lift":-5,"reach":[-6,-6],"flex":[119,119],"wrist":[-5,-5],"step":0,"skew":0},{"title":"あくび","u":0,"v":-0.4,"lean":-3,"bow":0,"lift":2,"reach":[33,10],"flex":[141,-7],"wrist":[3,-3],"step":0,"skew":0},{"title":"調査中","u":0.42,"v":0.36,"lean":2,"bow":0,"lift":3,"reach":[-22,4],"flex":[-133,-78],"wrist":[22,-22],"step":0,"skew":0}]},"atlas":{"shell":[0,0],"legs_R":[1000,0],"legs_L":[1508,0],"lining":[1000,380],"dress":[1000,624],"cape":[1454,624],"upper_R":[1000,980],"upper_L":[1150,980],"fore_R":[1300,980],"fore_L":[1430,980],"hand_R":[1560,980],"hand_L":[1670,980],"mouth":[1780,980],"eye_L":[1780,1020],"eye_R":[1862,1020]},"vertex":"precision highp float;\nlayout(location=0) in vec2 p;\nlayout(location=1) in vec2 uv;\nlayout(location=2) in vec4 form;\nout vec2 tex;\nout float radiance;\nuniform vec2 size;\nuniform int part;\nuniform vec4 turn, torso, pulse, ends, lag, gaze, brow, press, arms, joints, feet;\nuniform vec2 shoulder;\nconst float D=.01745329252;\nmat2 rot(float degrees){\n float a=D*degrees,c=cos(a),s=sin(a);\n return mat2(c,s,-s,c);\n}\nfloat bell(vec2 d){return max(0.,1.-dot(d,d));}\nvoid main(){\n tex=uv;\n vec2 q=p;\n float x=p.x-550.,y=p.y;\n bool head=part<4||part==14,arm=part>=7&&part<=12;\n float side=part==4||part>=7&&part<=9?-1.:1.;\n float yaw=turn.x*.610865,pitch=turn.y*.349066,twist=turn.z*.36652;\n float light=0.,z=0.;\n if(part==15){\n  gl_Position=vec4((uv.x-.5)*944./size.x,1.-(1386.+uv.y*37.)*2./size.y,0.,1.);\n  radiance=clamp(1.+feet.w*.012,.24,1.);return;\n }\n if(head){\n  float skull=form.y;\n  float c=cos(yaw),s=sin(yaw),k=cos(pitch),m=sin(pitch);\n  // Rounded front, tapered temples and recessed hair. Orthographic blend\n  // keeps the felt silhouette broad at three-quarter angles.\n  float focus=.34+.66*skull;\n  z=form.x*c-x*s*.51;\n  q.x+=form.x*s+x*(c-1.)*focus*.63;\n  q.y+=m*(form.x*c-x*s*.16)+(y-493.)*(k-1.)*skull;\n  q+=vec2(x,y-505.)*((z-form.x)*.00014)*skull;\n  // Distribute neck rotation across the jaw and rear hair. A hard\n  // lateral mask here pulls the chin into a point on extreme diagonals.\n  float throat=smoothstep(480.,758.,y)*(1.-smoothstep(731.,906.,y));\n  q=mix(q,p+vec2(sin(twist)*98.,0.),throat*.90);\n  // The bead eyes and stitched mouth ride the face as rigid details.\n  if(part>=1&&part<=3){\n   vec2 center=part==3?vec2(559.5,619.5):vec2(part==1?449.:666.5,567.);\n   vec2 local=p-center;\n   float d=center.x-550.,e=center.y-497.;\n   vec2 a=vec2(d/205.,(center.y-551.)/182.);\n   float depth=186.-121.*d*d/156025.-64.*e*e/174724.+33.*exp(-dot(a,a));\n   vec2 shift=vec2(depth*s+d*(c-1.)*.63,m*(depth*c-d*s*.16)+(center.y-493.)*(k-1.));\n   float bindWeight=.90*smoothstep(480.,758.,center.y);\n   shift=mix(shift,vec2(sin(twist)*98.,0.),bindWeight);\n   if(part==3)shift.x+=s*27.;\n   q=center+shift+rot(-6.*m*s)*(local*vec2(1.-max(0.,d*s*.0016),1.));\n  }\n\n  q.y+=torso.w*(725.-y)*.076;\n  if(part==1||part==2)q+=gaze.xy;\n  float r=x<5.?1.:-1.,a=p.x-(x<5.?463.:680.);\n  float w=(1.-smoothstep(14.,60.,abs(a)))*(1.-smoothstep(6.,45.,abs(y-486.)));\n  q.y+=w*(brow.x+r*brow.z-r*a*brow.y);\n  float tail=smoothstep(488.,1000.,y),lock=smoothstep(165.,298.,abs(x))*smoothstep(339.,766.,y);\n  float fringe=bell((p-vec2(548.,451.))/vec2(224.,100.));\n  float bow=bell((p-vec2(230.,458.))/vec2(134.,166.));\n  float cap=(1.-smoothstep(215.,374.,y));\n  q.x+=lag.x*(tail+.34*lock)+lag.y*(fringe*.49+bow)+ends.x*cap;\n  q.y+=lag.y*bow*.57+lag.x*tail*x*.0013+ends.y*cap;\n  q+=vec2(turn.w*form.y,0.);\n  light=-.081*turn.x*x/330.-.042*turn.y*(y-428.)/300.+.027*form.w*abs(turn.x);\n  light-=.048*max(0.,turn.y)*bell((p-vec2(550.,534.))/vec2(231.,101.));\n }else if(arm){\n  if(part==8||part==11)q=rot(arms.z)*(q-joints.zw)+joints.zw;\n  if(part!=7&&part!=10)q=rot(arms.y)*(q-joints.xy)+joints.xy;\n  q=rot(arms.x)*(q-shoulder)+shoulder;\n  q.x+=(cos(twist)-1.)*(q.x-550.)+sin(twist)*60.;\n  q.y+=sin(twist)*(q.x-550.)*.083;\n  light=-.062*turn.z*side;\n }else if(part==4||part==5){\n  float knee=1.-smoothstep(1082.,1255.,y);\n  float foot=side<0.?feet.x:feet.y;\n  q.x+=torso.x*knee+side*(feet.z*knee+foot*.42);\n  q.y+=torso.y*.32*knee+feet.w-foot*(1.-knee);\n  q=rot(side*foot*.32)*(q-vec2(side<0.?438.:650.,1395.))+vec2(side<0.?438.:650.,1395.);\n }else{\n  float hem=smoothstep(790.,1091.,y),edge=smoothstep(30.,188.,abs(x));\n  float skirt=part==6?hem:0.;\n  q.x+=(sin(twist)*form.z+x*(cos(twist)-1.))*(1.-hem*.68)+lag.w*skirt;\n  q.y+=sin(twist)*x*.086+lag.w*skirt*x*.002;\n  if(part==13){\n   float corner=edge*smoothstep(766.,891.,y);\n   q.x+=corner*(lag.z+sign(x)*ends.z);\n   q.y+=corner*(lag.z*sign(x)*.58-ends.z*.56-clamp((x<0.?gaze.z:gaze.w)/82.,0.,1.)*22.);\n  }\n  light=-.083*turn.z*x/210.-.04*abs(pulse.x)*bell((p-vec2(545.,903.))/vec2(208.,36.));\n }\n if(part!=4&&part!=5){\n  float anchor=arm?807.:y;\n  float chest=smoothstep(565.,790.,anchor)*(1.-smoothstep(815.,1067.,anchor));\n  q.y-=pulse.x*chest*9.2+pulse.y*(1.-smoothstep(580.,745.,anchor))*4.7;\n  q.x+=pulse.x*(arm?side*2.2:chest*x*.016);\n  float hip=arm||head?1.:1.-smoothstep(775.,1105.,y);\n  q=rot(torso.z*hip)*(q-vec2(546.,1043.))+vec2(546.,1043.);\n  q+=vec2(torso.x,torso.y*(.32+.68*hip)+torso.w*48.*hip+feet.w);\n }\n float touch=bell((p-press.xy)/max(press.z,1.));\n q+=press.w*touch*touch*((press.xy-p)*.27+vec2(0.,9.));\n radiance=1.+clamp(light-.09*press.w*touch*touch,-.14,.12);\n gl_Position=vec4((q.x-543.)*2./size.x,1.-q.y*2./size.y,0.,1.);\n}\r\n","fragment":"precision highp float;\nin vec2 tex;in float radiance;\nout vec4 color;\nuniform sampler2D img;\nuniform bool wire;\nuniform vec2 reveal;\nuniform int kind, lip, rest;\nuniform vec4 emotion;\nuniform vec4 rect;uniform float shine,accent;\nfloat band(float d,float r){return 1.-smoothstep(r-.72,r+.72,d);}\nvec4 thread(vec2 p,float curve,float halfWidth,float thickness){\n float x=clamp(p.x,-halfWidth,halfWidth);\n float y=curve*(x*x/(halfWidth*halfWidth)-.48);\n float h=length(p-vec2(x,y));\n return vec4(.136,.078,.061,1.)*band(h,thickness);\n}\nvoid main(){\n vec2 xy=rect.xy+tex*rect.zw;\n if(kind==15){vec2 d=vec2((abs(tex.x-.5)-.23)*4.6,(tex.y-.5)*2.);float a=.19*radiance*(1.-smoothstep(0.,1.,dot(d,d)));color=vec4(vec3(.055,.115,.103)*a,a);return;} color=texture(img,tex);\n if(kind==1||kind==2){\n vec2 center=vec2(kind==1?449.:666.5,567.);\n vec2 p=xy-center;\n float closed=emotion.x;\n vec2 scale=vec2(emotion.z,max(.04,(1.-closed)*emotion.z));\n vec2 uv=(p/scale+center-rect.xy)/rect.zw;\n if(closed>0.||emotion.z!=1.){\n color=texture(img,clamp(uv,0.,1.));\n if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))color=vec4(0);\n color=mix(color,thread(p,emotion.y*9.,21.,3.25),smoothstep(.68,.97,closed));\n }\n if(shine>0.&&closed<.65){\n vec2 v=p/scale;\n float gleam=exp(-dot(v-vec2(-8.,7.),v-vec2(-8.,7.))*.06)+.68*exp(-dot(v-vec2(4.,-11.),v-vec2(4.,-11.))*.024);\n color.rgb=mix(color.rgb,vec3(1.,.98,.88)*color.a,min(1.,shine*gleam));}\n }else if(kind==3){\n vec2 p=xy-vec2(559.5,619.5);\n if(lip==0)p/=1.+accent*.48; if(lip>0||rest==2||rest==3||rest==8){\n int k=lip>0?lip:(rest==2?3:(rest==3?5:1));\n vec2 radii=vec2[6](vec2(1),vec2(16,4.7),vec2(20,8),vec2(23,12),vec2(25,5.8),vec2(12,12.5))[k];\n p.y-=1.7;\n if(k==3||k==2)p.y+=.009*p.x*p.x-1.6;\n vec2 n=p/radii;\n float d=length(n);\n vec3 base=mix(vec3(.17,.07,.055),vec3(.40,.135,.13),1.-smoothstep(.66,.95,d+.08*n.y));\n float tongue=1.-smoothstep(.92,1.08,length((n-vec2(0,.72))/vec2(.74,.42)));\n color=vec4(mix(base,vec3(.84,.46,.42),tongue),1.)*(1.-smoothstep(.94,1.05,d));\n }else if(rest>0){\n if(rest==9)p.y+=.2*p.x; if(rest==4)p.y+=p.x*.17;\n color=thread(p,rest==9?-7.:rest==1?-12.:rest==7?9.:rest==6?4.:0.,rest==1?28.:20.,2.6);\n }\n }else if(kind==4&&emotion.w>0.){\n vec2 a=(xy-vec2(xy.x<555.?427.:687.,616.))/vec2(50.,29.);\n color.rgb=mix(color.rgb,vec3(1.,.37,.38),emotion.w*exp(-dot(a,a)));\n }\n color.rgb*=radiance; color*=tex.x<.5?reveal.x:reveal.y;\n if(wire){if(color.a<.1)discard;color=vec4(.1,.52,.43,.65);}\n}\n"};
// closure, lid curvature, brow lift and slope, cheek, eye scale, resting mouth,
// brow asymmetry, gaze X and Y, eye highlight, eyelid difference, mouth accent.
const faces={
 neutral:['通常',0,0,0,0,0,1,0],
 smile:['微笑',.04,.4,-2,.03,.065,1,1,0,0,0,.04,0,-.25],
 happy:['喜び',.1,1,-6,.05,.18,1.05,1,0,0,-1,.19,0,.25],
 laugh:['笑い',1,1,-6,.06,.18,1,2],
 relief:['安心',1,-.75,-2,.02,.06,1,0],
 blank:['無表情',0,0,0,0,0,1,5],
 surprise:['驚き',0,0,-10,0,.02,1.16,3],
 confused:['困惑',.08,0,-1,.21,.03,.99,4,4,-2,0],
 worried:['心配',0,0,-4,.25,.03,1.04,6,0,0,1],
 sad:['悲しみ',.24,-.3,0,.34,.09,1,7,0,0,3],
 angry:['怒り',.23,0,5,-.36,.14,1,7,0,0,-1],
 shy:['照れ',.18,.6,1,.12,.34,.96,1,1,3,2,0,0,-.52],
 listening:['傾聴',0,0,-4,.04,.02,1.08,0,0,0,-1,.13],
 agree:['同意',.31,.85,-2,0,.1,1,1,0,0,1],
 question:['疑問',0,0,-3,.04,.04,1.04,8,6,2,-2,.05],
 thinking:['思考',.09,0,1,-.05,0,.99,5,3,3,-4],
 explaining:['説明',0,0,-3,.04,.04,1,1,-3,0,0,.09,0,-.35],
 serious:['真剣',.13,0,5,-.32,0,1,5],
 delight:['大喜び',1,1.28,-9,.12,.34,1,2,0,0,0,0,0,.35],
 moved:['感動',.03,.2,-5,.22,.16,1.08,0,0,0,-2,.46],
 sparkle:['きらきら',0,0,-5,0,.17,1.13,1,0,0,0,.93],
 wry_smile:['苦笑',.34,.7,1,.15,.08,1,9,4,1,2],
 exasperated:['呆れ',.5,-.1,1,0,0,1,5,2,-4,0,0,0,-.56],
 playful:['いたずら',.09,0,-2,-.18,.11,1,9,-4,3,-2,.12],
 sleepy:['眠気',.66,-.4,4,.04,0,1,8,0,0,2],
 yawn:['あくび',.94,-.32,5,.16,.1,1,3,0,0,0,0,0,.24],
 tired:['疲れ',.5,0,4,.16,.02,.96,6,0,0,3],
 relaxed:['リラックス',.49,.6,-2,.04,.08,1,0],
 focused:['集中',.3,0,3,-.2,0,.98,5,0,0,-1,.08,0,-.24],
 eyes_closed:['目を閉じる',1,-.32,4,0,0,1,0],
 wink:['ウインク',0,.86,-3,0,.15,1,1,3,0,0,.16,1],
 proud:['得意げ',.2,.6,-5,-.1,.07,1,9,3,0,-2,.08],
 tense:['緊張',0,0,-4,.25,.01,1.11,5,0,0,0,0,0,-.6],
 disappointed:['落胆',.58,-.3,5,.29,.02,1,7,0,0,4],
 encourage:['励まし',.12,.9,-3,.12,.16,1.05,2,0,0,0,.21,0,-.21],
 satisfied:['満足',.76,.98,-2,.02,.16,1,1,0,0,0,0,0,-.24]
}
const alias={calm:'neutral',joy:'happy',warm:'relief',care:'worried',troubled:'confused',closed:'eyes_closed',normal:'neutral',angry:'angry',curious:'question',excited:'delight',gentle:'smile'}
const faceId=id=>Object.hasOwn(faces,id)?id:Object.hasOwn(alias,id)?alias[id]:'neutral'
for(const a of Object.values(faces))while(a.length<14)a.push(0)
const poseFace=['neutral','happy','listening','thinking','question','eyes_closed','delight','surprise','shy','encourage','yawn','focused']
const gestures={greet:1,hello:1,wave:1,listen:2,think:3,read:11,bow:5,bye:5,cheer:9,search:11,question:4,celebrate:6}
function chooseFace(face,phase,act){
 let id=faceId(face)
 if(id!=='neutral')return id
 if(phase==='waiting'||phase==='preparing')return 'thinking'
 if(phase==='hearing'||phase==='listening')return 'listening'
 if(phase==='speaking')return 'explaining'
 return poseFace[gestures[act]]||id
}

const clamp=(v,a=-1,b=1)=>Number.isFinite(v)?Math.min(b,Math.max(a,v)):0
const strengths={off:0,quiet:.58,normal:1,rich:1.55}
const variants={happy:['happy','smile','satisfied','sparkle','delight'],relief:['relief','relaxed','agree'],serious:['serious','focused','proud'],worried:['worried','moved','encourage'],shy:['shy','wink','playful'],confused:['confused','question','wry_smile','exasperated'],sad:['sad','disappointed','tired'],surprise:['surprise','tense'],sleepy:['sleepy','yawn']}
function baseLife(random=Math.random){
 let t=0,turn=0,history=[],nextTurn=0,bPhase=0,period=4.2,inTime=.4,nextBlink=2.2,blinkStart=-5,blinkLength=.19
 let weight=0,target=0,changeAt=4,sign=random()<.5?-1:1,expr=faces.neutral.slice(),previous='',entered=0,variation='neutral',round=0,lastDrive=0,hair=0,hv=0,cloth=0,cv=0
 let poseState=structuredClone(rig.presets[0]),depth=1,speed=1,headLift=0
 function rand(a,b){return a+(b-a)*random()}
 function nextSide(){
 if(!history.length){sign*=-1;history=[0,sign,0,-sign]}
 return history.shift()
 }
 return function frame(dt,input){
 dt=clamp(dt,0,.1)
 const force=input.static===true,amount=input.reduce?0:strengths[input.level]??1
 const active=amount>0&&!force
 const blend=(a,b,k=8)=>!active||Math.abs(b-a)<.0001?b:a+(b-a)*(1-Math.exp(-dt*k))
 const phase=input.phase||'idle',act=input.action||'',base=input.emote===false?'neutral':chooseFace(input.face,phase,act)
 if(active)t+=dt
 const tag=base+'|'+phase+'|'+act
 if(tag!==previous){
 previous=tag;entered=t
 const pool=variants[base]
 variation=input.auto&&pool&&input.emote!==false?pool[round++%pool.length]:base
 if(active&&t>nextTurn-.8){turn=nextSide();nextTurn=t+rand(4.5,7.5)}
 }
 const age=t-entered
 if(active&&t>=nextTurn){turn=nextSide();nextTurn=t+rand(4.5,7.5)}
 let id=input.auto?variation:faceId(input.face)
 if(input.emote===false||input.auto&&(!amount||input.reactions==='off'))id='neutral'
 if(input.auto&&age>.8&&['wink','yawn','delight'].includes(id))id=id==='delight'?'happy':id==='wink'?'smile':'sleepy'
 let next=faces[id],targetPose=input.pose
 if(!Number.isInteger(targetPose)){
 targetPose=Object.hasOwn(gestures,act)?gestures[act]:({hearing:2,listening:2,waiting:3,preparing:11})[phase]||0
 if(phase==='speaking')targetPose=({laugh:6,delight:6,surprise:7,shy:8,encourage:9,yawn:10,question:4,thinking:3})[id]||0
 }
 if(input.auto&&(!amount||age>1.7||input.reactions==='off'))targetPose=0
 const preset=rig.presets[targetPose]||rig.presets[0]
 const low=['relief','sleepy','yawn','relaxed','sad','tired'].includes(id),excited=['happy','laugh','surprise','delight','encourage'].includes(id)
 speed=blend(speed,low?.85:excited?1.18:phase==='speaking'?1.08:1,2)
 depth=blend(depth,low?1.16:excited?1.12:phase==='speaking'?.88:1,2)
 if(active){
 bPhase+=dt*speed/period
 if(bPhase>=1){bPhase-=1;period=rand(3.55,5.35);inTime=rand(.36,.44)}
 if(t>=changeAt){target=target===0?sign*rand(.68,1):0;changeAt=t+rand(7,15)}
 weight=blend(weight,target,1.7)
 if(t>=nextBlink){blinkStart=t;blinkLength=rand(.16,.26)*(low?1.35:1);nextBlink=t+rand(2.5,6.1)}
 }
 const wave=bPhase<inTime?bPhase/inTime:(1-bPhase)/(1-inTime)
 const breath=Number.isFinite(input.breath)?clamp(input.breath):active?-Math.cos(wave*Math.PI)*depth:0
 const amp=force&&input.breath!=null?amount:active?amount:0
 const blinkT=(t-blinkStart)/blinkLength
 const blink=active&&blinkT>=0&&blinkT<1&&next[1]<.8&&!next[12]?Math.sin(blinkT*Math.PI)**.8:0
 for(let i=1;i<next.length;i++){
  const speed=i===12?23:i===1?17:i===9||i===10?19:i===5||i===11?5.4:i===4||i===8?8:12
  expr[i]=i===7?next[i]:blend(expr[i],next[i],speed)
 }
 expr[0]=next[0]
 const side=input.side==null?turn:clamp(input.side)
 let facing=input.auto||input.autoSide?side*(Math.abs(preset.u)||.26):input.u??preset.u
 let pitch=input.v??preset.v
 const gain=input.auto?(input.reactions==='quiet'?.36:.75):1
 let tilt=input.auto||input.autoSide?side*Math.abs(preset.lean)*gain:preset.lean
 if(active){
 tilt+=weight*amp*1.05+Math.sin(t*.93)*.31*amp
 pitch+=amp*(.035*Math.sin(t*1.38)+.023*breath)
 if((id==='agree'||act==='nod')&&age<.68)pitch+=.26*Math.sin(Math.PI*age/.68)
 }
 if(!amount&&input.auto){facing=0;pitch=0;tilt=0}
 const desired={u:clamp(facing),v:clamp(pitch),lean:clamp(tilt,-7,7),bow:preset.bow*gain,lift:preset.lift*gain,skew:active?weight*amp*12:0,step:0}
 for(let k in desired)poseState[k]=blend(poseState[k],desired[k],k==='lean'?5:8)
 for(let k of ['reach','flex','wrist'])for(let i=0;i<2;i++){
 let arm=preset[k][i]*gain
 if(active&&k==='reach')arm+=amp*(1.45*breath+1.15*Math.sin(t*1.43+i))
 if(input.auto&&id==='explaining'&&age<1.1&&i===(turn>0?1:0)&&amount)arm+=({reach:24,flex:42,wrist:-8})[k]*Math.sin(Math.PI*age/1.1)
 poseState[k][i]=blend(poseState[k][i],arm,8)
 }
 let drive=poseState.u*8+poseState.lean+.09*poseState.skew
 if(active){
 hv-=16*(drive-lastDrive);cv+=7*(drive-lastDrive)
 let n=Math.max(1,Math.ceil(dt*120)),h=dt/n
 for(let i=0;i<n;i++){
 hv+=h*(-120*hair-16*hv+Math.sin(t*2.3)*94*amp);hair=clamp(hair+h*hv,-8,8)
 cv+=h*(-76*cloth-12*cv-24*hair+55*amp*breath);cloth=clamp(cloth+h*cv,-5,5)
 }
 }else hair=hv=cloth=cv=0
 lastDrive=drive
 headLift=blend(headLift,amp*breath,6)
 return {...poseState,face:id,expr:expr.slice(),breath:amp*breath,headLift,blink,hair,cape:cloth,
 live:!!input.live,lip:input.live?Math.trunc(clamp(+input.lip,0,5)):0,forceClosed:!!input.closed||!!input.live||(!amount&&input.auto)}
 }
}

// Connected panels share border vertices. Rest coordinates are in the 1086 x 1448 source.
const cuts={
 shell:[[230,342,435,557,660,771,864],[255,361,474,560,649,736]], // 56
 cape:[[459,552,650],[790]],dress:[[470,630],[942]],lining:[[],[]],
 legs_R:[[],[1188,1242]], legs_L:[[],[1188,1242]]
}
function grid(id,r){
 const [x,y,w,h]=r,[cols,rows]=cuts[id]||[[],[]],step=id==='shell'?15:16
 const axis=(start,end,bounds)=>{
  const points=[start]
  for(const b of [...bounds,end]){
   const a=points.at(-1),n=Math.ceil((b-a)/step)
   for(let j=1;j<=n;j++)points.push(a+(b-a)*j/n)
  }
  return points
 }
 const X=axis(x,x+w,cols),Y=axis(y,y+h,rows),stride=X.length
 const vertices=[],panels=Array.from({length:(cols.length+1)*(rows.length+1)},()=>[]),lines=[]
 const sq=t=>t*t,fade=t=>{t=clamp(t,0,1);return t*t*(3-2*t)}
 for(let j=0;j<Y.length;j++)for(let i=0;i<X.length;i++){
  const a=X[i],b=Y[j],dx=a-550,dy=b-497
  const skull=1-fade((b-634)/248)
  const cheek=Math.exp(-sq(dx/205)-sq((b-551)/182))
  const dome=186-121*sq(dx/395)-64*sq(dy/418)+33*cheek
  const depth=skull*dome+(1-skull)*(-44+24*Math.cos(dx*.027))
  const chest=114-88*sq(dx/257)
  vertices.push(a,b,(a-x)/w,(b-y)/h,depth,skull,chest,cheek)
  if(!i||!j)continue
  const k=j*stride+i,p=cols.filter(z=>z<a).length+(cols.length+1)*rows.filter(z=>z<b).length
  panels[p].push(k-stride-1,k-stride,k,k-stride-1,k,k-1)
  lines.push(k-1,k,k-stride,k)
 }
 return {vertices:new Float32Array(vertices),indices:new Uint16Array([...panels.flat(),...lines]),count:(X.length-1)*(Y.length-1)*6,edges:lines.length,panels:panels.length}
}
const parts=Object.keys(rig.files).sort((a,b)=>(a==='lining'?.5:Object.keys(rig.files).indexOf(a))-(b==='lining'?.5:Object.keys(rig.files).indexOf(b)))
const defaults={mode:'auto',yaw:0,pitch:0,body:0,power:100,taps:true,pat:true,idle:true,physics:true}
const targets={
 moon:[688,161,65],ribbon:[236,426,95],nose:[559,592,36],cheekR:[424,617,65],cheekL:[692,617,65],
 handR:[307,971,64],handL:[783,971,64],shoeR:[438,1326,87],shoeL:[650,1326,87],
 bangs:[552,433,105],hat:[504,195,140],head:[550,530,190],cape:[552,810,120],body:[550,997,122]
}
// Inverse hit mapping uses projected landmarks from the joint transforms.
function pick(points,x,y){
 for(const [key,pt] of Object.entries(targets)){
  const [a,b]=points[key]||pt
  let dx=x-a,dy=y-b,r=pt[2]
  if(key==='hat'){dx*=.48;dy*=.97}
  if(key==='head'){dx*=.69;dy*=.94}
  if(key==='cape'){dx*=.59}
  if(key==='body'){dx*=.61}
  if(key==='bangs')dx*=.64
  if(dx*dx+dy*dy<=r*r)return key
 }
 return ''
}

const actions=[
 ['帽子を直す','focused',1.48],['髪を払う','smile',1.4],['リボンを揺らす','wink',1.24],['首をかしげる','question',1.6],
 ['きょろきょろ','surprise',2.1],['見上げる','sparkle',1.68],['伸び','relief',2.44],['あくび','yawn',2.3],
 ['うとうと','sleepy',3.2],['足踏み','happy',1.52],['体重移動','relaxed',2.2],['小ジャンプ','delight',1.08],
 ['手を振る','happy',1.9],['両手を合わせる','shy',1.54],['袖を直す','focused',1.46],['ケープを広げる','proud',1.8],
 ['深呼吸','relief',3.1],['うなずく','agree',1.18],['目をこする','sleepy',2.1],['にっこり','smile',1.7],
 ['照れる','shy',1.9],['のぞき込む','playful',1.83],['考え込む','thinking',2.56],['振り向く','listening',2.04]
]
const reactions={
 hat:[0,3,5,17],moon:[5,11,19],ribbon:[2,20,1],bangs:[1,4,3],head:[19,17,16,6],
 cheek:[20,21,3,19],nose:[4,11,17],hand:[12,13,14],body:[13,16,6,22],cape:[15,14,23],shoe:[9,10,11],
 pat:[19,16,8],hold:[21,20,7],rapid:[11,4,12],double:[12]
}
function life(random=Math.random){
 const base=baseLife(random)
 let t=0,next=6,rest=0,serial=-1,move=-1,start=0,side=1,manual=false,previous=-1
 let pressed=0,target='head',held=0,land=0,drive=0,vert=0,energy=0
 let affection=0,attention=0,curiosity=0,incline=0,pulse=0
 const spring=Array.from({length:5},()=>[0,0])
 return function frame(dt,input){
  dt=clamp(dt,0,.1)
  const opt=input.options||defaults,active=opt.power>0&&!input.static&&!input.reduce&&input.level!=='off'
  const gain=active?(strengths[input.level]??1)*opt.power/100:0
  const pausedIdle=!opt.idle&&input.phase==='idle'&&!input.live
  const s=base(dt,{...input,reduce:!active||pausedIdle})
  for(const k of ['reach','flex','wrist'])s[k]=s[k].slice()
  const pointer=input.pointer||{},song=input.song,quiet=input.reactions==='off',auto=input.auto&&active&&!quiet
  const idle=auto&&opt.idle&&input.phase==='idle'&&!input.live&&!song
  const ease=(a,b,k)=>active?a+(b-a)*(1-Math.exp(-k*dt)):b
  const sin=Math.sin,pi=Math.PI
  if(active)t+=dt
  const event=pointer.event
  const fresh=event&&serial!==event.n
  rest=idle&&!fresh&&!pointer.down?rest+dt:0
  function begin(id,hand,trigger){
   move=previous=id;start=t;side=hand;manual=trigger;next=t+actions[id][2]+5+random()*9
  }
  if(fresh){
   serial=event.n
   if(active)begin(event.id,event.side,true)
  }
  if(!active||!manual&&!idle||move>=0&&t-start>=actions[move][2])move=-1
  if(rest>108&&move<0)next=t+4
  if(idle&&!pointer.down&&move<0&&t>=next){
   const pool=rest>65?[7,8,18,16]:[0,1,2,3,4,5,6,9,10,12,13,14,15,16,17,19,20,21,22,23,11]
   let i=Math.floor(random()*pool.length)
   begin(pool[i]===previous?pool[(i+1)%pool.length]:pool[i],random()<.5?-1:1,false)
  }
  const sleeping=rest>108,beat=t*2.53+.32*sin(t*.71)
  let a=gain*(idle?1:auto?.52:0)*(sleeping?.18:1)
  s.skew+=a*(13*sin(beat*.5)+5*sin(beat))
  s.lean+=a*(1.5*sin(beat*.5-.34)+.77*sin(beat))
  s.lift+=a*(5.4*sin(beat*2-.21)-3.3*s.breath)
  s.bow+=a*(.033+.03*sin(beat*2))
  s.u+=a*(.15*sin(t*.93)+.08*sin(t*1.65));s.v+=a*.09*sin(beat-.8)
  for(let i=0;i<2;i++){
   s.reach[i]+=a*(4.6+3.7*sin(beat+i*pi))
   s.flex[i]+=a*(6.2+5.4*sin(beat-.7+i*pi))
  }
  s.foot=[0,0];s.jump=0;s.spread=0;s.hat=0;s.tip=0;s.toss=0
  s.twist=.45*s.u+.09*a*sin(beat*.5-.6)
  if(input.live&&auto&&!song){
   const e=input.energy??(s.lip>0?.3+.12*s.lip:0)
   energy=ease(energy,e,e>energy?19:7)
   const emphasis=energy*gain
   s.v+=emphasis*.17*sin(t*6);s.lift-=emphasis*5
   s.flex[sin(t*1.13)>0?0:1]+=emphasis*19
   s.reach[0]+=emphasis*6;s.reach[1]+=emphasis*6
  }else energy=0
  if(song){
   s.live=true;s.forceClosed=true;s.lip=song.lip
   let wave=sin(song.beat),power=song.level*gain
   if(auto){
    s.lean+=power*3.1*sin(song.beat*.5);s.v+=power*(.13*wave-.29*song.high)
    s.lift-=power*(9+7*wave);s.spread=power*7
    for(let i=0;i<2;i++){s.reach[i]+=power*(18+14*sin(song.beat*.5+i*pi));s.flex[i]+=power*17}
   }
  }
  function expression(name,w){
   if(input.emote===false)return
   const f=faces[name]
   if(w>.5)s.face=name
   for(let i=1;i<f.length;i++)if(i!==7)s.expr[i]+=(f[i]-s.expr[i])*w
   if(w>.5&&!s.live)s.expr[7]=f[7]
  }
  if(sleeping){let d=clamp((rest-108)/3,0,1);expression('eyes_closed',d);s.v+=.38*d;s.bow+=.34*d}
  if(move>=0){
   const [name,face,len]=actions[move],u=(t-start)/len,h=side>0?1:0
   const w=sin(pi*u)**2,r=sin(pi*4*u),f=w*Math.min(1.15,.62+gain*.38)
   function arm(i,b,c,d=0){
    for(const [key,end] of [['reach',b],['flex',c],['wrist',d]])s[key][i]+=(end-s[key][i])*w
   }
   function both(b,c){arm(0,b,c);arm(1,b,c)}
   expression(face,w)
   switch(move){
    case 0:arm(h,126,45);s.v+=.51*f;s.hat=13*r*f;s.tip=17*f;s.lean+=side*5*f;break
    case 1:arm(h,105+15*r,42);s.toss=side*19*r*f;s.u-=side*.48*f;break
    case 2:arm(0,114,35);s.lean-=5*f;s.toss=26*r*f;break
    case 3:s.lean+=side*7*f;s.v-=.24*f;s.u+=side*.32*f;break
    case 4:s.u+=.9*sin(2*pi*u)*sin(pi*u);s.v-=.19*f;break
    case 5:s.v-=.93*f;s.bow-=.14*f;break
    case 6:both(115,19);s.lift-=16*f;s.v-=.47*f;break
    case 7:arm(h,9,145);s.v-=.45*f;s.breath+=.6*f;break
    case 8:s.v+=f*(.55+.19*r);s.bow+=.62*f;s.blink=Math.max(s.blink,w);break
    case 9:s.foot=[Math.max(0,r)*32*f,Math.max(0,-r)*32*f];s.skew+=r*21*f;break
    case 10:s.skew+=side*38*f;s.lean-=side*3*f;s.step=16*f;break
    case 11:s.jump=-39*Math.max(0,-Math.cos(2*pi*u))**1.4;s.lift+=15*sin(2*pi*u)**2;both(74,12);break
    case 12:arm(h,82+15*sin(u*pi*6),42+23*r,21*r);s.lean+=side*3*f;break
    case 13:both(-34,-49);s.v+=.23*f;break
    case 14:arm(h,-23,-81);arm(1-h,-13,-42+13*r);s.v+=.45*f;break
    case 15:both(53,18);s.spread+=26*f;break
    case 16:s.breath+=1.45*f;s.headLift+=1.1*f;both(22,11);break
    case 17:s.v+=f*(.61+.3*r);s.bow+=.37*f;break
    case 18:arm(h,60+6*r,115);s.lean+=side*6*f;s.v+=.45*f;s.blink=Math.max(s.blink,w);break
    case 19:s.lean+=side*3*f;s.blink=Math.max(s.blink,w*.8);break
    case 20:both(-8,137);s.u-=side*.45*f;s.v+=.4*f;break
    case 21:s.skew+=side*36*f;s.lean+=side*5*f;s.u-=side*.38*f;s.bow+=.26*f;break
    case 22:arm(h,-23,-141);s.u+=side*.36*f;s.v-=.49*f;break
    case 23:s.u+=side*.97*f;s.twist+=side*.83*f;break
   }
  }
  // A change of dialogue state is not an end to an emotion. Carry a short
  // trace across listening, thinking and speaking, with a faster attack than
  // release. All time constants use seconds so 30 and 60 Hz agree.
  const social=auto&&input.emote!==false&&!song&&!pausedIdle&&!(manual&&move>=0)
  if(social){
   const {face,phase}=input
   const concern=face==='care'||face==='sad'||face==='troubled'||face==='worried'
   const cheerful=face==='happy'||face==='joy'||face==='delight'||face==='laugh'
   const asking=face==='curious'||face==='question'||!!input.rising
   const valence=concern?-1:cheerful?1:face==='warm'?.42:0
   const listening=phase==='hearing'||phase==='waiting'
   const alert=listening?.84:input.live?.55:phase==='preparing'?.34:0
   affection=ease(affection,valence,valence===0?1.4:concern?6.8:4.2)
   attention=ease(attention,alert,alert>attention?6.7:2.7)
   curiosity=ease(curiosity,asking?1:0,asking?8:3.2)
   const speechDrive=input.live?clamp(input.energy||0,0,1):0
   const emphasis=input.accent?Math.max(.38,speechDrive):speechDrive*.53
   pulse=ease(pulse,emphasis,emphasis>pulse?14:4.5)
   // Eyes lead the head. The jaw follows the actual audio envelope while
   // the upper face and posture move at a slower, conversational tempo.
   const strength=Math.min(1.35,gain)*(input.reactions==='quiet'?.55:1)
   const warm=Math.max(0,affection)*strength,care=Math.max(0,-affection)*strength
   const attentionGain=attention*strength,interest=curiosity*strength
   const motion=pulse*strength
   s.expr[3]=clamp(s.expr[3]-.95*attentionGain-1.9*interest-motion*1.6,-12,7)
   s.expr[4]=clamp(s.expr[4]+care*.063-warm*.02,-.4,.38)
   s.expr[5]=clamp(s.expr[5]+warm*.036,0,.38)
   s.expr[8]+=interest*clamp(s.u*3)*1.45
   s.expr[9]-=s.u*2.9*attentionGain
   s.expr[10]+=care*1.15-.8*interest-.5*attentionGain
   s.expr[11]=clamp(s.expr[11]+warm*.08,0,1)
   s.expr[13]=clamp(s.expr[13]-.18*warm+.09*care+.10*motion,-1,1)
   const posture=.066*care+.031*attentionGain-.043*warm
   incline=ease(incline,posture,4.2)
   s.bow+=incline;s.v+=incline*.72-.065*interest
   s.lean+=interest*clamp(s.u*3)*.84
   const rest=clamp(1-.21*care+.14*warm-.12*motion,.72,1.23)
   s.breath*=rest;s.headLift*=rest
   s.lift+=care*3.4-warm*2.8-motion*1.5
   s.reach[0]+=warm*3.5-care*2;s.reach[1]+=warm*3.5-care*2
  }else affection=attention=curiosity=incline=pulse=0
  if(opt.power!==100&&active){
   const factor=opt.power/100
   s.lean*=Math.sqrt(factor);s.skew*=Math.sqrt(factor);s.breath*=factor;s.headLift*=factor
   s.jump*=factor;s.spread*=factor
  }
  s.u=clamp(s.u);s.v=clamp(s.v);s.twist=clamp(s.twist)
  if(opt.mode==='fixed'){s.u=clamp(opt.yaw/35);s.v=clamp(opt.pitch/20);s.twist=clamp(opt.body/21)}
  if(pointer.down&&pointer.part)target=pointer.part
  pressed=ease(pressed,active&&pointer.down&&pointer.part&&!pointer.lift&&opt.taps?1:0,18)
  s.press=[...targets[target],pressed]
  if(!pointer.lift&&held>.48&&land===0)land=.44
  held=ease(held,active&&pointer.lift?1:0,15)
  land=Math.max(0,land-dt)
  if(active){
   s.jump+=-25*held+land*27*sin((.44-land)*19)
   for(let i=0;i<2;i++){s.reach[i]+=32*held;s.foot[i]+=held*(11+8*sin(t*9+i*pi))}
   s.lean+=held*clamp(pointer.velocity)*4
  }
  s.lean=clamp(s.lean,-8,8);s.lift=clamp(s.lift,-23,27);s.skew=clamp(s.skew,-49,49)
  const dx=s.u*25+s.lean*2+s.skew*.3,dy=s.jump+s.lift+s.bow*28
  const delta=(dx-drive)*.91+(dy-vert)*.54;drive=dx;vert=dy
  const n=Math.max(1,Math.ceil(120*dt)),step=dt/n
  for(let i=0;i<5;i++){
   const b=spring[i],k=8+i*1.73
   if(!active||!opt.physics){b[0]=b[1]=0;continue}
   b[1]-=delta*(i%2?-1:1)*(6+i)
   for(let j=0;j<n;j++){b[1]-=step*(k*k*b[0]+1.16*k*b[1]);b[0]=clamp(b[0]+step*b[1],-23,23)}
  }
  s.lag=opt.physics?[spring[0][0]+s.hair,spring[1][0]+s.toss,spring[2][0]+s.cape,spring[3][0]+s.cape*.6]:[0,s.toss,0,0]
  s.hat+=spring[4][0]*.57;s.move=move
  return s
 }
}

function landmarks(s){
 const points={},rad=Math.PI/180,yaw=s.u*.610865,pitch=s.v*.349066
 const rot=(x,y,d,[a,b])=>[a+(x-a)*Math.cos(d*rad)-(y-b)*Math.sin(d*rad),b+(x-a)*Math.sin(d*rad)+(y-b)*Math.cos(d*rad)]
 for(const [id,[a,b]] of Object.entries(targets)){
  let x=a,y=b
  if(id.startsWith('shoe')){points[id]=[x,y+s.jump-s.foot[id.endsWith('R')?0:1]];continue}
  if(id.startsWith('hand')){
   let side=id.at(-1),i=side==='R'?0:1,k=i?-1:1
   for(const [joint,key] of [['wrist','wrist'],['elbow','flex'],['shoulder','reach']])[x,y]=rot(x,y,k*s[key][i],rig.bind[joint+'_'+side])
   x+=(Math.cos(s.twist*.36652)-1)*(x-550)+Math.sin(s.twist*.36652)*60
  }else if(b<720){
   const z=186-121*((a-550)/395)**2-64*((b-497)/418)**2+33*Math.exp(-((a-550)**2)/42025-(b-551)**2/33124)
   x+=z*Math.sin(yaw)+(a-550)*(Math.cos(yaw)-1)*.63
   y+=Math.sin(pitch)*(z*Math.cos(yaw)-(a-550)*Math.sin(yaw)*.16)+(b-493)*(Math.cos(pitch)-1)
   const g=clamp((b-480)/278,0,1),blend=.9*g*g*(3-2*g)
   x+=(a+Math.sin(s.twist*.36652)*98-x)*blend;y+=(b-y)*blend
  }else x+=Math.sin(s.twist*.36652)*95
  ;[x,y]=rot(x,y,s.lean,[546,1043])
  points[id]=[x+s.skew,y+s.lift+s.bow*48+s.jump-(b<620?s.headLift*4.7:s.breath*7)]
 }
 return points
}

async function create(canvas,path,onLoss,signal){
 const img=new Image();img.src=path;await img.decode()
 if(signal?.aborted)throw Error('Cancelled')
 const scale=img.naturalWidth/2048
 if(![1,2].includes(scale)||img.naturalHeight!==1152*scale)throw Error('Invalid atlas')
 const gl=canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false,preserveDrawingBuffer:true,depth:false,stencil:false})
 if(!gl)throw Error('WebGL2 unavailable')
 let dead=false,items=[],program=gl.createProgram(),last
 const lost=e=>{if(!dead){e.preventDefault();dispose();onLoss?.()}}
 canvas.addEventListener('webglcontextlost',lost)
 function dispose(){
  if(dead)return
  dead=true;canvas.removeEventListener('webglcontextlost',lost)
  for(let i of items){gl.deleteTexture(i.tex);gl.deleteVertexArray(i.vao);for(let b of i.buffers)gl.deleteBuffer(b)}
  items.length=0;gl.deleteProgram(program)
  if(!gl.isContextLost())gl.getExtension('WEBGL_lose_context')?.loseContext()
 }
 try{
  function attach(type,text){
   const sh=gl.createShader(type);gl.shaderSource(sh,'#version 300 es\n'+text);gl.compileShader(sh)
   if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh))
   gl.attachShader(program,sh);gl.deleteShader(sh)
  }
  attach(gl.VERTEX_SHADER,vertex);attach(gl.FRAGMENT_SHADER,fragment);gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
  const u=Object.fromEntries('size kind lip rest rect wire reveal emotion accent shine part turn torso pulse ends lag gaze brow press arms joints feet shoulder'.split(' ').map(k=>[k,gl.getUniformLocation(program,k)]))
  const src=document.createElement('canvas'),ctx=src.getContext('2d')
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
  for(const id of parts){
   const r=rig.files[id],[,,w,h]=r,[a,b]=atlas[id],mesh=grid(id,r),part=Object.keys(rig.files).indexOf(id)
   const item={id,r,part,count:mesh.count,edges:mesh.edges,tex:gl.createTexture(),vao:gl.createVertexArray(),buffers:[]}
   items.push(item)
   src.width=w*scale;src.height=h*scale;ctx.drawImage(img,a*scale,b*scale,w*scale,h*scale,0,0,w*scale,h*scale)
   gl.bindTexture(gl.TEXTURE_2D,item.tex)
   for(let k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE)
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,src);gl.generateMipmap(gl.TEXTURE_2D)
   gl.bindVertexArray(item.vao)
   for(const [target,buf] of [[gl.ARRAY_BUFFER,mesh.vertices],[gl.ELEMENT_ARRAY_BUFFER,mesh.indices]]){
    let buffer=gl.createBuffer();item.buffers.push(buffer);gl.bindBuffer(target,buffer);gl.bufferData(target,buf,gl.STATIC_DRAW)
   }
   for(let i=0;i<3;i++){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,i===2?4:2,gl.FLOAT,false,32,i*8)}
  }
  src.width=src.height=1
  if(gl.getError()!==gl.NO_ERROR)throw Error('Texture upload failed')
  const shadow={...items.find(i=>i.part===3),part:15}
  function draw(s,mode='full',wire=false){
   if(dead)return
   last=s
   const f=s.expr,over=[],height=mode==='upper'?990:mode==='face'?790:1448
   gl.viewport(0,0,canvas.width,canvas.height);gl.clear(gl.COLOR_BUFFER_BIT)
   gl.uniform2f(u.size,height*canvas.width/canvas.height,height)
   gl.uniform1i(u.lip,s.lip);gl.uniform1i(u.rest,s.forceClosed?0:f[7])
   gl.uniform1f(u.shine,f[11]);gl.uniform1f(u.accent,f[13])
   gl.uniform4f(u.turn,s.u,s.v,s.twist,0)
   gl.uniform4f(u.torso,s.skew,s.lift,s.lean,s.bow)
   gl.uniform4f(u.pulse,s.breath,s.headLift,0,0)
   gl.uniform4f(u.ends,s.hat,s.tip,s.spread,0)
   gl.uniform4fv(u.lag,s.lag);gl.uniform4fv(u.press,s.press)
   gl.uniform4f(u.feet,...s.foot,s.step,s.jump)
   gl.uniform4f(u.gaze,f[9],f[10],...s.reach);gl.uniform4f(u.brow,f[3],f[4],f[8],0)
   function paint(item,alpha=1){
    const {id,r,part,vao,tex}=item
    gl.bindTexture(gl.TEXTURE_2D,tex);gl.bindVertexArray(vao)
    gl.uniform4fv(u.rect,r);gl.uniform1i(u.part,part);gl.uniform1i(u.kind,part===15?15:part===0?4:part<=3?part:0)
    if(part>=7&&part<=12){
     const i=part<10?0:1,k=i?-1:1,b=rig.bind,h=i?'L':'R'
     gl.uniform2fv(u.shoulder,b['shoulder_'+h]);gl.uniform4f(u.joints,...b['elbow_'+h],...b['wrist_'+h])
     gl.uniform4f(u.arms,k*s.reach[i],k*s.flex[i],k*s.wrist[i],0)
    }
    gl.uniform4f(u.emotion,Math.max(s.blink,f[1],part===1?f[12]:0),f[2]||-.45,f[6],f[5])
    const reveal=i=>Math.min(1,(Math.abs(s.reach[i])+Math.abs(s.flex[i])*.62+Math.abs(s.lean)+Math.abs(s.twist)*18+s.bow*18)/10)
    gl.uniform2f(u.reveal,part===14?reveal(0):alpha,part===14?reveal(1):alpha)
    gl.uniform1i(u.wire,0);gl.drawElements(gl.TRIANGLES,item.count,gl.UNSIGNED_SHORT,0)
    if(wire){gl.uniform1i(u.wire,1);gl.drawElements(gl.LINES,item.edges,gl.UNSIGNED_SHORT,item.count*2)}
   }
   if(mode==='full')paint(shadow)
   for(const item of items){
    const n=item.part
    if(mode!=='full'&&(n===4||n===5))continue
    if(n===8||n===9||n===11||n===12){
     const i=n<10?0:1,k=clamp(Math.max((Math.abs(s.flex[i])-40)/20,(-s.reach[i]-22)/14),0,1)
     if(k>0)over.push([item,k*k*(3-2*k)])
     if(k===1)continue
    }
    paint(item)
   }
   for(const pair of over)paint(...pair)
  }
  return {draw,dispose,hit:(x,y)=>last?pick(landmarks(last),x,y):''}
 }catch(err){dispose();throw err}
}
const api={create,life,faceId,faces,poseFace,rig,grid,defaults,targets,actions,reactions,landmarks,pick}
if(typeof module!=='undefined'&&module.exports)module.exports=api
else window.StrataLive=api

})();