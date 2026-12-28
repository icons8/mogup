from pathlib import Path
import ast,argparse,base64,json,os,shutil,subprocess,tempfile,time,threading,socket,uuid,sys
from contextlib import contextmanager
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
ThreadingHTTPServer.request_queue_size=128   # the page asks for all its scripts at once; the usual 5 are refused on a busy computer
from playwright.sync_api import sync_playwright
lab=Path(__file__).resolve().parent;root=lab.parent.parent;out=Path(os.environ.get('MOGUP_QA_OUT',tempfile.gettempdir()))/'surface-wrap-review';out.mkdir(exist_ok=True);opt=argparse.Namespace(electron=Path(os.environ['MOGUP_ELECTRON']))
tree=ast.parse((root/'pilot/rt_interaction_test.py').read_text().replace("prefix='mogup-qa-profile-'","prefix='mogup-qa-profile-',ignore_cleanup_errors=True"));tree.body=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='isolated_browser'];exec(compile(tree,'<isolated QA>','exec'))
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
s=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(root)));threading.Thread(target=s.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{s.server_port}/'
with isolated_browser() as ctx:
 p=ctx.pages[0];p.set_viewport_size({'width':1440,'height':900});ev=p.evaluate;errs=[];p.on('pageerror',lambda e:errs.append(str(e)));p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort());p.route('**/render/final',lambda r:r.fulfill(status=503,body='isolated'));p.goto(url);p.wait_for_function('window.studioStarted',timeout=180000);
 ev("""async()=>{viewQuality='eco';setRT('simple');const a=surface(2304,440);a.fillStyle='#f3f2df';a.fillRect(0,0,2304,440);for(let k=0;k<8;k++){a.fillStyle=['#264856','#f17736','#0c8180','#653a8b'][k%4];a.fillRect(k*288+5,10,278,340);a.fillStyle='#fff5df';a.font='bold 141px sans-serif';a.fillText(String.fromCharCode(65+k),k*288+80,222);a.fillStyle='#233c40';a.font='30px sans-serif';a.fillText('MOGUP / 0'+(k+1),k*288+38,405)}uploads.set('band01',await createImageBitmap(a.canvas))}""");
 for kind in ['boxTuck','cardUS']:
  result=ev("""kind=>{let s=startScene(kind,null,500,450),o=s.items[0];Object.assign(o,{art:false,logo:'band01',caption:'',color:'#d8cfc4',pitch:0,roll:0,yaw:0,scale:1,height:1,x:0,y:0,z:0,backLabel:null});for(const k of extraKeys(o)){delete o.layers[k];delete o[k]};Object.assign(s,{angle:35,elev:13,zoom:1.07,px:0,py:0,bg:6,ground:'#cbd2d1',floating:false});beginProject(s);draw(false,false);const m=models[0],child=m.children[0],geo=child.geometry.clone().applyMatrix4(child.matrix);geo.computeBoundingBox();const b=geo.boundingBox,span=b.getSize(new T.Vector3()),origin=[b.max.x*.73,(b.min.y+b.max.y)/2,b.max.z],unit=span.y/1152;
 const cfg={child:0,origin,normal:[0,0,1],right:[1,0,0],down:[0,-1,0],unit,wrap:{v:1,axis:'y'}};const chart=wrapGeometry(child,cfg);if(!chart)throw Error('no closed shell '+kind);
 const target=cur.s.items[0],l=target.layers.logo;Object.assign(l,{x:0,y:0,sx:chart.w*.84/420,sy:chart.w*.84/420,angle:0,anchor:cfg});draw(false,false);const d=models[0].gpu.decals.get('logo');if(!d?.chart||models[0].gpu.preview)throw Error('no actual wrapped Filament patch');return {kind,period:chart.w*unit,triangles:chart.indices.length/3,children:m.children.length,oneLayer:layerKeys(target),unit}}""",kind)
  print(result,flush=True)
  # Physical path: two independent mouse drags of the same artwork, orbit between to expose hidden face.
  data={'model':kind,'moves':[]}
  for leg,angle in [(0,82 if kind=='cardUS' else 40),(1,100 if kind=='cardUS' else 135)]:
   points=ev("""({leg,angle,kind})=>{obj=0;cameraMode=false;selectLayer('logo');cur.s.angle=angle;cur.s.elev=kind==='cardUS'?2:10;draw(false,false);
   const m=models[0],geo=m.children[0].geometry.clone().applyMatrix4(m.children[0].matrix),d=m.gpu.decals.get('logo');geo.computeBoundingBox();const b=geo.boundingBox,W=b.max.x-b.min.x,D=b.max.z-b.min.z,Y=(b.min.y+b.max.y)/2;
   function dot(x,z){const q=projectOnCanvas(m.localToWorld(new T.Vector3(x,Y,z))),r=photo.getBoundingClientRect(),a=[r.left+q.x,r.top+q.y],hit=pick(...a);return {a,slot:hit?.slot,face:hit?.faceId,layer:hit?.layer,child:hit?.child,ok:d.chart.accepts(hit?.faceId)}}
   const profile=[dot(b.max.x-W*.13,b.max.z),dot(b.max.x,(b.min.z+b.max.z)/2),dot(b.max.x-W*.13,b.min.z)];
   return [profile[leg],profile[leg+1]]}""",dict(leg=leg,angle=angle,kind=kind));print('hits',kind,leg,points,flush=True)
   assert all(v['child']==0 and v['ok'] for v in points) and points[0]['layer']=='logo'
   before=ev('()=>cur.s.items[0].layers.logo.x');p.mouse.move(*points[0]['a']);p.mouse.down();assert ev("()=>drag?.op==='move' && selected==='logo'");p.mouse.move(*points[1]['a'],steps=3);p.mouse.up();after=ev('()=>cur.s.items[0].layers.logo.x');print('moved',after-before,flush=True);assert abs(after-before)>3
   data['moves'].append(dict(leg=leg,points=points,before=before,after=after))
  layer=ev("()=>structuredClone(cur.s.items[0].layers.logo)")
  if kind=='boxTuck':
   # Store real final transport input; no Cycles render requested.
   jsonScene=ev("()=>{const f=finalScene(cur.s,320,2);const d=models[0].gpu.decals.get('logo');return {f,uv:d.uvs,indices:d.indices,ink:d.canvas.toDataURL().split(',')[1]}}")
   f=jsonScene['f'];part=f['items'][0]['meshes'][-1];slot=part['groups'][0][2];mat=f['items'][0]['surfaces'][slot]
   import struct
   uv=base64.b64decode(part['uv']);ind=base64.b64decode(part['index'])
   assert uv==struct.pack('<'+'f'*len(jsonScene['uv']),*jsonScene['uv']) and ind==struct.pack('<'+'I'*len(jsonScene['indices']),*jsonScene['indices']) and mat['decal'] and mat['label']==jsonScene['ink']
   (out/'shot.json').write_text(json.dumps(f));data['final']={'triangles':len(ind)//12,'decalSlot':slot,'matchedExactUvsPngIndices':True};print('final packed',data['final'],flush=True)
   ev("()=>{selectLayer('logo');draw(false,false)}");p.locator('[data-do="copyWrap"]').first.click(timeout=20000)
   dupe=ev("()=>{const o=cur.s.items[0],ks=layerKeys(o),k=ks.find(x=>x!=='logo');return {k,ks,same:o[k]===o.logo && JSON.stringify(o.layers[k].anchor)===JSON.stringify(o.layers.logo.anchor),d:models[0].gpu.decals.size}}");assert dupe['same'] and len(dupe['ks'])==2 and dupe['d']==2
   p.locator('[data-do="remove:'+dupe['k']+'"]').first.click(timeout=20000);rest=ev("()=>({keys:layerKeys(cur.s.items[0]),count:models[0].gpu.decals.size})");assert rest['keys']==['logo'] and rest['count']==1;data['duplicateRemove']=[dupe,rest]
  else:
   fail=ev("""()=>{const s=cur.s,o=s.items[0];o.bendX=65;draw(false,false);try{requireWrapExport(s,models);return null}catch(e){return {error:e.message,decal:models[0].gpu.decals.has('logo'),preserved:!!o.layers.logo.anchor.wrap}}}""");assert fail and not fail['decal'] and fail['preserved'];data['unsupportedBend']=fail
   ev("()=>{cur.s.items[0].bendX=0;draw(false,false)}")
  test=ev("""()=>{const d=models[0].gpu.decals.get('logo'),o=cur.s.items[0],m=models[0],l=o.layers.logo;const g=m.children[0].geometry.clone().applyMatrix4(m.children[0].matrix);g.computeBoundingBox();const b=g.boundingBox,mid=(b.min.y+b.max.y)/2,x=(b.max.x+b.min.x)/2;
    const front=d.chart.coord([x,mid,b.max.z]);Object.assign(l,{x:front.u/l.anchor.unit,y:front.v/l.anchor.unit,sx:d.w*.16/420,sy:d.w*.16/420});draw(false,false);
    const ctx=d.canvas.getContext('2d');function alpha(z){let q=d.chart.coord([x,mid,z]);const px=Math.floor((q.u/l.anchor.unit-d.left)*d.width/d.w),py=Math.floor((q.v/l.anchor.unit-d.top)*d.height/d.h);return ctx.getImageData(px,py,1,1).data[3]}
    return {front:alpha(b.max.z),back:alpha(b.min.z),children:m.children.length,renderedChild:l.anchor.child,patches:m.gpu.decals.size}}""")
  print('no leak',test,flush=True);assert test['front']>230 and test['back']==0 and test['patches']==1;data['noLeak']=test
  (out/(kind+'-review2.json')).write_text(json.dumps(data,indent=2))
 print('errors',errs,flush=True);assert not errs
s.shutdown()
