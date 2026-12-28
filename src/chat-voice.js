// Dictation is scoped to the form that opened it. No recording or network
// request on page load. Only an explicit Transcribe sends the captured audio.
(() => {
  let active=null
  const cancel=()=>{if(!active)return false;active.finish();return true}
  function open(options){
    cancel()
    const {host,cloud,disabled,current,receive,focus,isIdea}=options

    const Speech=window.SpeechRecognition||window.webkitSpeechRecognition
    const localLang=options.language==='en'?'en-US':options.language || 'en-US'
    let stream,recorder,speech,ctx,raf,timer,blob,controller,live=false,closed=false,sequence=0,poll
    const box=document.createElement('div');box.className='voiceInline';box.setAttribute('role','group')
    box.setAttribute('aria-label',tr('voice.dictation'))
    const status=document.createElement('span');status.className='voiceStatus';status.setAttribute('role','status')
    const canvas=document.createElement('canvas');canvas.width=144;canvas.height=28;canvas.setAttribute('aria-hidden','true')
    const primary=document.createElement('button'),dismiss=document.createElement('button')
    primary.type=dismiss.type='button';primary.className='voiceAction';dismiss.className='voiceCancel';dismiss.textContent='×'
    dismiss.setAttribute('aria-label',tr('voice.cancelDictation'));dismiss.title=dismiss.getAttribute('aria-label')
    box.append(canvas,status,primary,dismiss)
    if(isIdea)host.append(box);else host.insertAdjacentElement('afterend',box)
    host.classList.add('dictating');host.setAttribute('data-voice-scope',isIdea?'idea':'chat')
    const valid=(s=sequence)=>!closed&&s===sequence&&current()&&box.isConnected
    const cleanup=()=>{
      clearTimeout(timer);cancelAnimationFrame(raf);stream?.getTracks().forEach(track=>track.stop());stream=null
      if(ctx){void ctx.close().catch(()=>{});ctx=null}
      live=false
    }
    function finish(){
      if(closed)return;closed=true;++sequence;active=null;clearInterval(poll);controller?.abort()
      if(recorder?.state==='recording'){recorder.onstop=null;try{recorder.stop()}catch{}}
      if(speech){speech.onend=speech.onresult=speech.onerror=null;try{speech.abort()}catch{}}
      cleanup();blob=null;host.classList.remove('dictating');host.removeAttribute('data-voice-scope');box.remove()
    }
    active={finish};dismiss.onclick=()=>{finish();if(current())focus()}
    box.onkeydown=e=>{if(e.key==='Escape'){e.stopPropagation();dismiss.click()}}
    poll=setInterval(()=>{if(!valid())finish()},300)
    function paint(text,label,fn,kind='idle'){
      if(!valid())return
      box.dataset.state=kind;status.textContent=text;primary.hidden=!fn;primary.disabled=false;primary.textContent=label||''
      primary.onclick=fn||null;canvas.hidden=kind!=='recording'
    }
    function result(text){
      if(!valid())return
      if(!text?.trim())return fail(tr('voice.noSpeechDetectedTryAgain'))
      try{receive(text.trim())}catch(e){return fail(e.message)}
      finish();focus()
    }
    function fail(message){cleanup();paint(message,tr('voice.retry'),()=>void choose(),'error')}
    function errorMessage(code){
      return ({
        NotAllowedError:tr('voice.microphoneAccessIsOffCheckSystemPermissions'),
        'not-allowed':tr('voice.microphonePermissionWasDenied'),
        NotFoundError:tr('voice.noMicrophoneFoundConnectOneFirst'),
        NotReadableError:tr('voice.theMicrophoneIsBusy'),
        'audio-capture':tr('voice.theMicrophoneIsUnavailable'),
        network:tr('voice.theBrowserSSpeechServiceIsUnavailable'),
        'no-speech':tr('voice.noSpeechDetected'),
        'service-not-allowed':tr('voice.noRecognitionServiceIsAvailableInThisApp'),
        'language-not-supported':tr('voice.thisLanguagePackIsNotInstalled')
      })[code]||tr('voice.dictationCouldNotStartCheckYourMicrophone')
    }
    function drawWave(analyser){
      const c=canvas.getContext('2d');if(!c)return
      const values=new Uint8Array(analyser.fftSize)
      function frame(){
        if(!live||!valid())return;analyser.getByteTimeDomainData(values);c.clearRect(0,0,144,28)
        c.fillStyle=getComputedStyle(box).color
        for(let i=0;i<24;i++){
          let peak=0
          for(let j=Math.floor(i*values.length/24);j<Math.floor((i+1)*values.length/24);j++)peak=Math.max(peak,Math.abs(values[j]-128)/128)
          const h=Math.max(2,Math.min(26,peak*64));c.fillRect(i*6+1,(28-h)/2,3,h)
        }
        raf=requestAnimationFrame(frame)
      }
      frame()
    }
    async function transcribe(){
      if(!blob||!valid())return
      const s=++sequence;controller=new AbortController()
      paint(tr('voice.transcribing'))
      try{
        const r=await fetch('/voice',{method:'POST',headers:{'Content-Type':blob.type},body:blob,signal:controller.signal})
        const data=await r.json()
        if(!valid(s))return
        if(!r.ok)throw Error(data.error||tr('voice.serviceUnavailable'))
        result(data.text)
      }catch(e){if(valid(s))paint(e.message,tr('voice.retryTranscription'),transcribe,'error')}
    }
    async function record(){
      const s=++sequence;blob=null
      if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined')return fail(tr('voice.thisDeviceCannotRecordAudio'))
      paint(tr('voice.openingMicrophone'))
      try{
        const type=['audio/webm','audio/mp4'].find(mime=>MediaRecorder.isTypeSupported(mime))
        if(!type)throw new Error('unsupported')
        const opened=await navigator.mediaDevices.getUserMedia({audio:true})
        if(!valid(s)){opened.getTracks().forEach(t=>t.stop());return}
        stream=opened;recorder=new MediaRecorder(stream,{mimeType:type})
        const chunks=[]
        recorder.ondataavailable=e=>{if(valid(s)&&e.data?.size)chunks.push(e.data)}
        recorder.onerror=e=>{if(valid(s)){++sequence;fail(errorMessage(e.error?.name))}}
        recorder.onstop=()=>{
          cleanup();if(!valid(s))return
          blob=new Blob(chunks,{type})
          if(!blob.size)return fail(tr('voice.theRecordingIsEmpty'))
          paint(tr('voice.recordedLocallyTranscriptionSendsAudioToOpenAI'),tr('voice.transcribe'),transcribe)
        }
        recorder.start();live=true
        const stop=()=>{if(recorder.state==='recording'){primary.disabled=true;recorder.stop()}}
        paint(tr('voice.recording'),tr('voice.stop'),stop,'recording')
        try{ctx=new (window.AudioContext||window.webkitAudioContext)();const a=ctx.createAnalyser();a.fftSize=256;ctx.createMediaStreamSource(stream).connect(a);void ctx.resume().catch(()=>{});drawWave(a)}catch{canvas.hidden=true}
        timer=setTimeout(stop,60000)
      }catch(e){if(valid(s))fail(errorMessage(e.name))}
    }
    async function listen(local){
      const s=++sequence
      let words='',failed=false
      try{
        speech=new Speech();speech.lang=localLang;speech.interimResults=true;speech.continuous=true
        if(local)speech.processLocally=true
        speech.onresult=e=>{
          if(!valid(s))return
          words=Array.from(e.results,r=>r[0]?.transcript||'').join(' ').trim()
          if(words)status.textContent=words
          if(!speech.continuous&&e.results[0].isFinal!==false)result(words)
        }
        speech.onerror=e=>{if(!valid(s)||e.error==='aborted')return;failed=true;fail(errorMessage(e.error))}
        speech.onend=()=>{if(!valid(s)||failed)return;clearTimeout(timer);result(words)}
        const stop=()=>{if(speech&&valid(s)){primary.disabled=true;try{speech.stop()}catch{fail(errorMessage())}}}
        paint(tr('voice.listening'),tr('voice.stop'),stop,'listening')
        speech.start();if(valid(s))timer=setTimeout(stop,60000)
      }catch(e){if(valid(s))fail(errorMessage(e.name))}
    }
    async function choose(){
      if(!valid())return;const s=++sequence
      if(disabled)return paint(tr('voice.dictationIsDisabledInThePrivateTest'))
      if(cloud)return record()
      let local=false
      if(Speech?.available){try{local=await Speech.available({langs:[localLang],processLocally:true})==='available'}catch{}}
      if(!valid(s))return
      const embedded=/\bElectron\//i.test(navigator.userAgent)
      if(local)return listen(true)
      if(Speech&&!embedded)return paint(tr('voice.useTheBrowserSSpeechService'),tr('voice.start'),()=>listen(false))
      paint(tr('voice.noSpeechServiceAvailableUseKeyboardDictationOr'),tr('voice.checkAgain'),()=>{if(services.voice&&!cloud){finish();voiceDialog(isIdea)}else void choose()},'error')
    }
    void choose()
  }
  window.mogupVoice=Object.freeze({open,cancel})
})()
