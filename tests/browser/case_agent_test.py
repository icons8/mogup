import sys,json,base64
from pathlib import Path
from flow_test import artwork
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2]
shots=[]
shot_plans=[]
responses=[]
agent_requests=[]
change_on_retry=False
plan={'execute':True,'casePlan':{'target':'new','name':'Studio Test','frames':[{'create':'mugClassic','patch':{'color':'#ffffff'},'generate':'background','idea':'Mug, light blue background'},{'create':'box','patch':{'color':'#ffffff'},'generate':'background','idea':'Box, light blue background'}],'logo':{'source':'kit','kit':'Acme','variant':1},'allFrames':True}}
def serve(route):
 p=route.request.url.split('49172/')[-1]
 if p=='agent' and route.request.method=='GET': return route.fulfill(json={'codex':'ready','providers':[{'id':'codex','name':'Codex','models':['gpt-6.2-sol']}]})
 if p=='agent':
  agent_requests.append(route.request.post_data_json)
  if change_on_retry and len(responses)==1:
   page.evaluate('project.frames[0].s.angle=13')
  return route.fulfill(json={'text':json.dumps(responses.pop(0) if responses else plan)})
 if p=='shoot/plan':
  shot_plans.append(route.request.post_data_json)
  return route.fulfill(json={'direction':'soft light'})
 if p=='shoot':
  shots.append(route.request.post_data_json)
  return route.fulfill(content_type='image/png',body=artwork('test.png','#a3fc56')['buffer'])
 return route.fulfill(path=root/(p or 'index.html'))
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',headless=True)
 page=b.new_page(viewport={'width':1280,'height':720})
 page.route('**/*',serve); page.set_default_timeout(30000)
 page.goto('http://127.0.0.1:49172/');page.wait_for_function('window.studioStarted && usingCodex()')
 page.evaluate('''async () => {const c=document.createElement('canvas');c.width=40;c.height=40;c.getContext('2d').fillRect(0,0,40,40);brandKits.push({title:'Acme',entries:[{name:'Logo',img:await createImageBitmap(c)}]})}''')
 bad=json.loads(json.dumps(plan));bad['casePlan']['frames'][0]['object']='extra'
 responses.extend([bad,plan])
 page.fill('#question','Create a case Studio Test with a mug and a box, the Acme logo and generate a background')
 page.click('#send')
 page.wait_for_function("projects.some(p=>p.name==='Studio Test' && p.frames.length===2 && p.frames.every(f=>f.s.mode==='generate' && !f.rendering))",timeout=120000)
 print('shots',len(shots))
 print('state',page.evaluate("({name:project.name,frames:project.frames.map(f=>({kind:f.s.items[0].kind,color:f.s.items[0].color,logo:f.s.items[0].logo,history:f.history.length,undo:f.undo.length}))})"))
 assert page.evaluate("project.name==='Studio Test' && project.frames.length===2 && project.frames.every(f=>f.s.items[0].logo===project.brandAssets[0] && f.s.mode==='generate' && f.undo.length)")
 assert len(shots)==2 and len(agent_requests)==2
 assert 'allowed fields' in agent_requests[1]['messages'][-1]['content']
 assert page.evaluate("project.frames.map(f=>f.idea).join('|')==='Mug, light blue background|Box, light blue background'")
 assert 'Mug, light blue background' in json.dumps(shot_plans[0],ensure_ascii=False) and 'Box, light blue background' in json.dumps(shot_plans[1],ensure_ascii=False)
 assert page.evaluate("project.frames.map(f=>f.s.items[0].kind).join('|')==='mugClassic|box' && project.frames.every(f=>f.s.items[0].color.toLowerCase()==='#ffffff')")
 # A second invalid answer is refused without changing data or generating images.
 before=page.evaluate('JSON.stringify(projects.map(p=>[p.name,p.frames.map(f=>f.s)]))')
 rejected=json.loads(json.dumps(plan));rejected['casePlan']['name']='Rejected';rejected['casePlan']['frames'][0]['object']='extra'
 responses.extend([rejected,rejected])
 page.fill('#question','Create a case Rejected and generate a background');page.click('#send')
 page.wait_for_function("document.body.innerText.includes('Couldn’t plan this frame. Make the request more specific.')")
 assert len(agent_requests)==4 and len(shots)==2
 assert before==page.evaluate('JSON.stringify(projects.map(p=>[p.name,p.frames.map(f=>f.s)]))')
 assert page.evaluate("""()=>{const a={target:'new',name:'A',frames:[{create:'box',generate:'frame',extra:1}]};return !sameCaseIntent(a,{target:'new',name:'B',frames:[{create:'box',generate:'frame'}]}) && !sameCaseIntent(a,{target:'new',name:'A',frames:[{create:'box',generate:'background'}]})}""")
 assert page.evaluate("""()=>{const plan=step=>({target:'current',frames:[step]});return !sameCaseIntent(plan({patch:{color:'#ffffff'}}),plan({create:'box',patch:{color:'#ffffff'}})) && !sameCaseIntent(plan({create:'box',frame:1}),plan({frame:1})) && !sameCaseIntent(plan({create:'box',frame:1}),plan({create:'box'}))}""")
 # A scene edit while the correction is pending cancels execution.
 change_on_retry=True
 changed=json.loads(json.dumps(plan));changed['casePlan']['name']='Changed'
 changed_bad=json.loads(json.dumps(changed));changed_bad['casePlan']['frames'][0]['object']='extra'
 responses.extend([changed_bad,changed])
 page.fill('#question','Create a case Changed and generate a background');page.click('#send')
 page.wait_for_function("document.body.innerText.includes('The frame or the selection has changed')")
 assert len(agent_requests)==6 and len(shots)==2 and page.evaluate("!projects.some(p=>p.name==='Changed') && project.frames[0].s.angle===13")
 change_on_retry=False
 assert page.evaluate("""async()=>{try{await agentWorkflow({casePlan:{target:'new',name:'Empty',frames:[],allFrames:true,logo:{source:'kit',kit:'Acme',variant:1}}},'create',[],()=>{});return false}catch(e){return !projects.some(p=>p.name==='Empty')}}""")
 # all-frame logo and undo; existing project targeting and invalid plan atomicity
 page.evaluate("brandKits.push({title:'Other',entries:[{name:'Other',img:brandKits[0].entries[0].img}]})")
 page.evaluate("async()=>agentWorkflow({casePlan:{target:'current',frames:[],allFrames:true,logo:{source:'kit',kit:'Other',variant:1}}},'Apply the logo to all frames',[],()=>{})")
 assert page.evaluate("project.frames.every(f=>f.s.items[0].logo===project.brandAssets.at(-1))")
 assert page.evaluate("cur.undo.length>0")
 page.evaluate("run('undo')")
 assert page.evaluate("current().logo===project.brandAssets[0]")
 # Existing-frame logos preserve artwork pages and placement.
 page.evaluate("project.frames[0].s=startScene('laptopAir15');selectFrame(project.frames[0]);current().page=0;current().pages=[project.brandAssets[0]];current().layers.logo.x=123")
 page.evaluate("async()=>agentWorkflow({casePlan:{target:'existing',name:'Studio Test',frames:[{frame:1}],logo:{source:'kit',kit:'Other',variant:1}}},'Apply the logo',[],()=>{})")
 assert page.evaluate("current().pages[0]===project.brandAssets[0] && current().layers.logo.x===123")
 # Reject ambiguous requests before making any changes or invoking the generator.
 for query in ['generate mockups','render 3D','without generation generate a background',
               'do not generate a background',"don't generate a photo",'no photo, without generating',
               'Generate 3D mockups, change the background to green',
               'don’t generate a background','do not generate an image','no image generation','without image generation',
               'Generate a frame in 3D','Generate a frame in 3D without GPT Image','generate a background without AI','generate a photo without a neural network',
               'generate a frame, only 3D','generate a background, do not use GPT Image','generate a photo without spending the limit',
               'Generate a background without using GPT Image','generate a background without any neural network',
               'generate a photo without using up my limit','generate a background with no use of AI',
               'generate a frame without GPT Image','generate an image without AI','generate a background without neural networks',
               'generate a frame only 3D','generate an image, do not use GPT Image','generate a frame without using credits',
               'generate a background without the use of GPT Image','generate a photo without spending any credits',
               "generate a photo, don't use any AI"]:
  for kind in ['single','case']:
   before=page.evaluate('JSON.stringify(project.frames.map(f=>f.s))')
   denied=page.evaluate("""async ([q,kind])=>{try{const plan=kind==='single'?{create:'mugClassic',generate:'background'}:{casePlan:{target:'current',frames:[{create:'mugClassic',generate:'background'}]}};await agentWorkflow(plan,q,[],()=>{});return false}catch(e){return true}}""",[query,kind])
   assert denied and before==page.evaluate('JSON.stringify(project.frames.map(f=>f.s))'), (query,kind)
 # Exercise explicit generation consent without another image request.
 page.evaluate("()=>{window.realShoot=shootFrame;window.shotCount=0;shootFrame=async()=>{window.shotCount++;return cur.s}}")
 for query in ['generate a background','please generate the background','Generate a frame without a palm tree','generate an image','For me generate a background','in this scene generate a photo','No palms, generate a background','Without palms generate a background','Without palms generate a background with AI']:
  for kind in ['single','case']:
   page.evaluate("""async ([q,kind])=>agentWorkflow(kind==='single'?{generate:'background'}:{casePlan:{target:'current',frames:[{frame:1,generate:'background'}]}},q,[],()=>{})""",[query,kind])
 assert page.evaluate('window.shotCount===18')
 page.evaluate('()=>{shootFrame=window.realShoot}')
 # Explicit attachment applies to each new frame.
 page.evaluate("""async()=>{const c=document.createElement('canvas');c.width=20;c.height=20;const blob=await new Promise(r=>c.toBlob(r));await agentWorkflow({casePlan:{target:'new',name:'Attachment',frames:[{create:'mugClassic'},{create:'penMetal'}],logo:{source:'attachment'}}},'Create with the attached logo',[{photo:blob,name:'logo.png'}],()=>{})}""")
 assert page.evaluate("project.frames.length===2 && project.frames.every(f=>f.s.items[0].logo===project.brandAssets[0] && f.history[0].s.items[0].logo===project.brandAssets[0])")
 page.evaluate("project=projects.find(p=>p.name==='Studio Test');selectFrame(project.frames[0])")
 old=page.evaluate('JSON.stringify(project.frames.map(f=>f.s))')
 error=page.evaluate("""async()=>{try{await agentWorkflow({casePlan:{target:'existing',name:'Studio Test',frames:[{create:'mugClassic'},{create:'no_such_item'}]}},'create',[],()=>{});return ''}catch(e){return e.message}}""")
 assert error and old==page.evaluate('JSON.stringify(project.frames.map(f=>f.s))')
 page.wait_for_function('!dirty && !writing && !failure')
 page.reload();page.wait_for_function('window.studioStarted')
 assert page.evaluate("projects.some(p=>p.name==='Studio Test' && p.frames.length===2)")
 print('PASS chat, 2 frames, 2 fixture generations, logo, per-frame patches, all-frame logo, undo, atomic invalid plan, reload')
 b.close()
