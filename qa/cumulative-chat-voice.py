"""Mogup's real HOME input; fixture providers, no account, cloud call or real mic."""
from pathlib import Path
from io import BytesIO
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
from PIL import Image
import base64,os,subprocess,wave,struct,math,tempfile
root=Path(__file__).resolve().parents[1]
out=Path(os.environ.get('MOGUP_CHAT_EVIDENCE',str(Path(tempfile.gettempdir())/'mogup-chat04-evidence')));out.mkdir(parents=True,exist_ok=True)
wav=out/'qa-tone.wav'
provided=os.environ.get('MOGUP_QA_AUDIO')
if provided:
    from shutil import copyfile
    copyfile(provided,wav)
else:
 with wave.open(str(wav),'wb') as f:
    f.setparams((1,2,16000,0,'NONE','not compressed'))
    f.writeframes(b''.join(struct.pack('<h',int(5000*math.sin(2*math.pi*320*i/16000))) for i in range(16000)))
img=BytesIO();Image.new('RGB',(32,32),'#006060').save(img,format='PNG')
media={'name':'teal-ref.png','mimeType':'image/png','buffer':img.getvalue()}
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
class Static(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
class StaticHTTP(ThreadingHTTPServer):request_queue_size=128
http=StaticHTTP(('127.0.0.1',0),partial(Static,directory=str(root)))
Thread(target=http.serve_forever,daemon=True).start()
origin='http://127.0.0.1:'+str(http.server_port)
def main(b,old=False):
    c=b.new_context(viewport={'width':1180,'height':800},permissions=['microphone'])
    p=c.new_page();errors=[];p.on('pageerror',lambda e:(errors.append(str(e)),print('Page error:',e,flush=True)))
    configured={'providers':[{'id':'codex','name':'Codex','models':['gpt-6.3-astra','gpt-6.2-sol']}], 'codex':'ready','voice':True}
    uploads=[];chats=[];answer={'text':'Reference received.'};code=[200];voiceCode=[200]
    def respond(r):
        path=urlparse(r.request.url)
        if path.hostname!='127.0.0.1':return r.abort()
        name=path.path.lstrip('/') or 'index.html'
        if name=='agent' and r.request.method=='GET':return r.fulfill(json=configured)
        if name=='agent':chats.append(r.request.post_data_json);return r.fulfill(status=code[0],json=answer)
        if name=='voice':
            uploads.append((r.request.headers.get('content-type'),r.request.post_data_buffer));(out/'captured-test.webm').write_bytes(uploads[-1][1])
            return r.fulfill(status=voiceCode[0],json={'text':'test transcription'} if voiceCode[0]==200 else {'error':'Service unavailable'})
        if old and name in ['src/agent.css','src/agent.js','index.html','src/mcp-dot-chat.js']:
            data=subprocess.check_output(['git','show','62f00f6:'+name.removeprefix('src/')],cwd=root)
            return r.fulfill(body=data,content_type={'css':'text/css','html':'text/html','js':'application/javascript'}[name.split('.')[-1]])
        file=root/name
        if not file.is_file():return r.fulfill(status=404,body='not found')
        return r.fulfill(path=file)
    p.on('requestfailed',lambda r:print('HTTP failure',urlparse(r.url).path,r.failure,flush=True))
    p.on('console', lambda m:print('CONSOLE',m.text,flush=True) if m.type=='error' else None)
    p.route('**/agent',respond);p.route('**/voice',respond)
    if old:
        for name in ['src/agent.js','src/agent.css','src/mcp-dot-chat.js']:
            p.route('**/'+name,respond)
    p.add_init_script("""window.paired=false;window.submissions=[];window.jobState='complete';
    window.refsVersion=0;window.mogupDot={get referenceImagesVersion(){return window.refsVersion},status:async()=>({ok:true,value:{paired:window.paired,activeFrameConsent:window.paired,previewAllowed:true,referenceImagesVersion:window.refsVersion}}),
    submit:async function(...args){window.submissions.push(args);return {ok:true,value:{id:'fixture-job',referenceCount:args[4]?.length}}},
    job:async()=>({ok:true,value:{state:window.jobState,reply:'Transport fixture reply'}})};""")
    print('Loading', 'baseline' if old else 'candidate',flush=True);p.set_default_timeout(60000)
    p.goto(origin,wait_until='domcontentloaded',timeout=90000)
    print('Startup:',p.evaluate("[typeof window.studioStarted,typeof usingCodex,typeof modelIndex!=='undefined'?modelIndex:null,typeof services!=='undefined'?services.codex:null]"), flush=True)
    try:p.wait_for_function("window.studioStarted && usingCodex() && document.querySelector('#question')",timeout=45000)
    except Exception:
        print('UI startup:',p.locator('body').inner_text()[:450],flush=True);raise
    p.evaluate("document.documentElement.dataset.theme='light'")
    def send(q):
        p.fill('#question',q);p.press('#question','Enter')
    def drop():
        p.evaluate("""async data=>{const a=Uint8Array.from(atob(data),c=>c.charCodeAt(0)),dt=new DataTransfer();dt.items.add(new File([a],'teal-ref.png',{type:'image/png'}));
        document.querySelector('#question').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}))}""",__import__('base64').b64encode(img.getvalue()).decode())
        p.wait_for_function('chatOwner.media?.length===1')
    def shot(n):
        p.locator('#chat').evaluate("el=>{document.documentElement.style.scrollBehavior='auto'}");p.screenshot(path=str(out/(n+'.png')))
    def no_errors():assert not errors,errors
    print('Home ready',flush=True)
    drop();send('Describe the reference');p.wait_for_function('thread().at(-1)?.text==="Reference received."')
    assert len(chats)==1 and len(chats[0]['images'])==1 and chats[0]['images'][0].startswith('/9j/') and p.evaluate("page==='projects'")
    shot('before' if old else 'after');no_errors();print('Home image verified',flush=True)
    if old:c.close();return
    p.wait_for_function("$('#messages').clientHeight >= $('#messages').scrollHeight-1")
    assert p.locator('#resetChat').inner_text().strip()=='New chat'
    assert p.locator('#collapseChat').get_attribute('aria-label')=='Collapse chat'
    assert p.locator('#collapseChat').get_attribute('title')=='Collapse chat'
    geom=p.evaluate("""()=>{let r=s=>$(s).getBoundingClientRect();return [r('#messages').top,r('.chatToolbar').bottom,r('#conversation').bottom,r('#composer').top,getComputedStyle($('#collapseChat')).backgroundColor]}""")
    assert geom[0]>=geom[1]-1 and abs(geom[2]-geom[3])<3 and geom[4]=='rgba(0, 0, 0, 0)',geom
    p.evaluate("thread().push(...Array.from({length:32},(_,i)=>({role:i%2?'user':'assistant',text:'Long message '+i})));conversation(true)")
    p.wait_for_function("$('#messages').scrollHeight > $('#messages').clientHeight+30")
    p.evaluate("document.documentElement.dataset.theme='dark'");p.set_viewport_size({'width':540,'height':690});shot('dark-narrow')
    p.click('#collapseChat');p.wait_for_selector('#conversation',state='hidden');assert p.is_visible('#toggle')
    p.set_viewport_size({'width':1180,'height':800});p.evaluate("document.documentElement.dataset.theme='light'")
    code[0]=503;answer.clear();answer.update(error='Test error')
    p.evaluate("chooseModel(connections.findIndex(c=>c.provider==='codex'&&c.model.includes('sol')))")
    p.set_input_files('#media',media);p.wait_for_function('chatOwner.media?.length===1');send('Keep my text')
    p.wait_for_function("$('#question').value==='Keep my text'&&chatOwner.media?.length===1&&!thread().at(-1)?.waiting")
    assert len(chats)==2 and chats[-1]['model']=='gpt-6.2-sol'
    p.evaluate("chooseModel(connections.findIndex(c=>c.provider==='dot'))");p.wait_for_function('thread().at(-1)?.dotSetup')
    send('Dot with an image');p.wait_for_function("thread().at(-1)?.dotSetup");assert p.input_value('#question')=='Dot with an image' and p.evaluate("chatOwner.media.length===1 && page==='projects' && !submissions.length")
    p.evaluate("window.paired=true");send('Dot with an image');p.wait_for_function("thread().at(-1)?.text.includes('separate file')")
    assert p.input_value('#question')=='Dot with an image' and p.evaluate("chatOwner.media.length===1 && !submissions.length")
    # Temporary frame contract owned/tested in #02. If integrated, use the real API.
    p.evaluate("""()=>{window.refsVersion=1;window.mogupDrafts??={openForAgent(){if(page!=='projects'||brief)return false;const s=startScene('cup');s.name='Draft';s.items=[];const f=frame(s);project={name:s.name,frames:[f]};selectFrame(f);return true}}}""")
    expected=p.evaluate('chatOwner.media[0].frames[0]');n=p.evaluate('projects.length');send('List the items');p.wait_for_function("page==='editor'&&thread().at(-1)?.text==='Transport fixture reply'")
    received=p.evaluate('submissions[0][4]');assert received==[expected]
    with Image.open(BytesIO(base64.b64decode(received[0]))) as ref:
        assert ref.size==(32,32) and max(abs(a-b) for a,b in zip(ref.convert('RGB').getpixel((16,16)),(0,96,96)))<5
    assert p.evaluate('projects.length')==n and p.evaluate('submissions.length')==1
    p.evaluate("window.jobState='failed'");send('Keep my request');p.wait_for_function("$('#question').value==='Keep my request'&&!thread().at(-1)?.waiting&&submissions.length===2")
    p.click('#voice');p.wait_for_function("document.querySelector('.voiceInline')?.dataset.state==='recording'")
    p.wait_for_timeout(int(os.environ.get('MOGUP_QA_RECORD_MS','800')));shot('inline-recording');assert not p.is_visible('#action') and p.is_hidden('#composer') and not uploads
    p.click('.voiceAction');p.wait_for_function("document.querySelector('.voiceAction')?.textContent==='Transcribe'")
    voiceCode[0]=503;p.click('.voiceAction');p.wait_for_function("document.querySelector('.voiceAction')?.textContent==='Transcribe again'")
    assert p.input_value('#question')=='Keep my request' and len(uploads)==1 and len(uploads[0][1])>300
    voiceCode[0]=200;p.click('.voiceAction');p.wait_for_function("$('#question').value.endsWith('test transcription')");assert not p.locator('.voiceInline').count()
    oldText=p.input_value('#question');p.click('#voice');p.wait_for_function("document.querySelector('.voiceInline')?.dataset.state==='recording'");p.click('.voiceCancel');assert p.input_value('#question')==oldText and len(uploads)==2
    p.evaluate("()=>{navigator.mediaDevices.getUserMedia=()=>Promise.reject(new DOMException('denied','NotAllowedError'))}");p.click('#voice');p.wait_for_function("document.querySelector('.voiceInline')?.dataset.state==='error'")
    assert 'Microphone access is off' in p.inner_text('.voiceStatus') and p.input_value('#question')==oldText;p.click('.voiceCancel')
    no_errors();c.close()
def browser_voice_fallbacks(b):
    c=b.new_context();p=c.new_page()
    p.set_content('<form id="field"></form><input id="text" value="draft">')
    for asset in ['src/i18n.js','i18n/en.js','src/chat-voice.js']:p.add_script_tag(path=str(root/asset))
    p.evaluate("""()=>{window.services={voice:false};window.start=()=>mogupVoice.open({host:field,cloud:false,
      disabled:false,current:()=>true,focus:()=>{},receive:t=>text.value+=' '+t,language:'en'});
      window.speechCalls=0;class Speech{
       static available=async()=>window.localPack?'available':'unavailable';
       start(){window.speechCalls++;window.lastSpeech=this}
       stop(){this.onresult({results:[[{transcript:'spoken result'}]]});this.onend()} abort(){}
      };window.SpeechRecognition=Speech}""")
    p.evaluate('start()');p.wait_for_function("document.querySelector('.voiceAction').textContent==='Start'")
    assert p.evaluate('speechCalls')==0
    p.click('.voiceAction');assert p.evaluate('speechCalls')==1 and p.input_value('#text')=='draft'
    p.click('.voiceAction');assert p.input_value('#text')=='draft spoken result'
    p.evaluate("()=>{window.localPack=true;start()}");p.wait_for_function('lastSpeech.processLocally===true')
    p.click('.voiceCancel');assert p.input_value('#text')=='draft spoken result'
    p.evaluate("()=>{window.localPack=false;Object.defineProperty(navigator,'userAgent',{value:'fixture Electron/1.0'});start()}")
    p.wait_for_function("document.querySelector('.voiceInline').dataset.state==='error'")
    assert 'No speech service' in p.inner_text('.voiceStatus') and p.evaluate('speechCalls')==2
    c.close()
with sync_playwright() as pw:
    opt={'args':['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+str(wav),'--enable-unsafe-swiftshader']}
    if os.environ.get('CHROMIUM_EXECUTABLE'):opt['executable_path']=os.environ['CHROMIUM_EXECUTABLE']
    b=pw.chromium.launch(**opt)
    browser_voice_fallbacks(b)
    if not os.environ.get('FALLBACK_ONLY'):
        if not os.environ.get('SKIP_BEFORE'):main(b,True)
        main(b)
    b.close()
if os.environ.get('FALLBACK_ONLY'):print('PASS: browser fallback, offline pack, unavailable Electron')
else:print('PASS: Home drop, two multimodal agents, API failure recovery, unpaired and paired Dot, temporary frame contract, genuine fake-device audio capture, retry/cancel/deny, connected short/long dark/narrow chat; no real account, microphone or provider used.')
