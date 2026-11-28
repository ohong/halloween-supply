/** Two-device browser E2E with synthetic camera/audio. PHONE_PROVIDER_E2E=1 also
 * runs the actual photo, GPT Live and Lucy providers and consumes credits. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const origin = process.env.PHONE_BASE_URL ?? 'http://localhost:3026';
const output = mkdtempSync(path.join(tmpdir(), 'phone-camera-e2e-'));
const camera=process.env.MIRROR_TEST_VIDEO ?? path.join(output,'camera.y4m');
const microphone=process.env.MIRROR_TEST_AUDIO ?? path.join(output,'speech.wav');
if(!process.env.MIRROR_TEST_VIDEO) execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-loop','1','-i','public/costumes/models/cosmic-cowboy-male.webp','-t','3','-vf','scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=white','-r','15','-pix_fmt','yuv420p',camera]);
if(!process.env.MIRROR_TEST_AUDIO){const speech=path.join(output,'speech.aiff');execFileSync('say',['-o',speech,'Choose the cheapest jacket.']);execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-i',speech,'-af','adelay=3000,apad=whole_dur=12','-ar','48000','-ac','1',microphone]);}
const browser = await chromium.launch({headless:true, args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',`--use-file-for-fake-video-capture=${camera}`,`--use-file-for-fake-audio-capture=${microphone}`,'--autoplay-policy=no-user-gesture-required']});
const desktopContext = await browser.newContext({viewport:{width:1440,height:1100},permissions:['camera','microphone']});
const phoneContext = await browser.newContext({viewport:{width:390,height:844},isMobile:true,permissions:['camera','microphone']});
const desktop=await desktopContext.newPage(), phone=await phoneContext.newPage();
const errors=[], checks=[];
let rejectedConnections = 0;
if (process.env.PHONE_RECOVERY_E2E === '1') {
 assert.equal(process.env.PHONE_PROVIDER_E2E, '1', 'Recovery verification finishes with real provider video.');
 await desktop.routeWebSocket(/wss:\/\/fal\.run\/decart\/lucy-2-5\//, socket => {
  if (rejectedConnections >= 2) { socket.connectToServer(); return; }
  rejectedConnections++;
  socket.onMessage(() => socket.send(JSON.stringify({ type: 'error', error: 'Temporary signaling failure' })));
 });
}
let phoneClaimant;
phone.on('request',request=>{if(request.method()==='POST'&&new URL(request.url()).pathname.startsWith('/api/camera-pair/')){const body=request.postDataJSON();if(body?.action==='claim')phoneClaimant=body.claimant;}});
const log=(check,data={})=>{checks.push({check,...data});console.log(JSON.stringify(checks.at(-1)));};
for(const page of [desktop,phone]) {
 page.setDefaultTimeout(20000);
 page.on('console', msg=>{if(msg.type()==='error') console.log('console-error',msg.text());});
 page.on('pageerror', error=>errors.push(error.message));
 await page.addInitScript(forceRelay=>{
  window.cameraTest={peers:[],tracks:[],requests:[],events:[],peerEvents:[]};
  window.cameraTest.cutoffs=new Map();
  const schedule=window.setTimeout.bind(window),cancel=window.clearTimeout.bind(window);
  window.setTimeout=(callback,delay,...args)=>{const id=schedule(callback,delay,...args);if(delay>=170000&&delay<=610000)window.cameraTest.cutoffs.set(id,delay);return id;};
  window.clearTimeout=id=>{window.cameraTest.cutoffs.delete(id);return cancel(id);};
  const Peer=window.RTCPeerConnection;
  window.RTCPeerConnection=class extends Peer {constructor(...args){if(forceRelay && args[0]?.iceServers?.some(s=>/turns?:/.test(JSON.stringify(s.urls))))args[0]={...args[0],iceTransportPolicy:'relay'};super(...args);window.cameraTest.peers.push(this); const index=window.cameraTest.peers.length-1; this.addEventListener("connectionstatechange",()=>window.cameraTest.peerEvents.push({index,state:this.connectionState,at:performance.now()})); this.addEventListener("icecandidate",event=>{if(event.candidate)window.cameraTest.peerEvents.push({index,candidateType:event.candidate.type,protocol:event.candidate.protocol,at:performance.now()});});} close(){window.cameraTest.peerEvents.push({close:window.cameraTest.peers.indexOf(this),at:performance.now(),stack:new Error().stack}); return super.close();}createDataChannel(...args){const channel=super.createDataChannel(...args);channel.addEventListener('message',({data})=>{try{const event=JSON.parse(data);window.cameraTest.events.push({type:event.type,delta:event.delta});}catch{}});return channel;}};
  const replace=RTCRtpSender.prototype.replaceTrack;
  RTCRtpSender.prototype.replaceTrack=async function(track){await replace.call(this,track);if(window.cameraTest.delayNextReplace){window.cameraTest.delayNextReplace=false;await new Promise(resolve=>{window.cameraTest.releaseReplace=resolve;});}};
  const capture=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia=async constraints=>{window.cameraTest.requests.push(constraints);if(window.cameraTest.failNextCamera){window.cameraTest.failNextCamera=false;throw new DOMException('Test lens unavailable','NotReadableError');}const stream=await capture(constraints);window.cameraTest.tracks.push(...stream.getTracks());if(window.cameraTest.holdNextCamera){window.cameraTest.holdNextCamera=false;await new Promise(resolve=>{window.cameraTest.releaseCamera=resolve;});}return stream;};
 },process.env.PHONE_FORCE_RELAY==='1');
}
try{
 if(process.env.MIRROR_ACCESS_URL){await desktop.goto(process.env.MIRROR_ACCESS_URL);await phone.goto(process.env.MIRROR_ACCESS_URL);}
 await desktop.goto(`${origin}/costumes/cosmic-cowboy`);
 await desktop.getByRole('tab',{name:'Try it on',exact:true}).click();
 await desktop.getByRole('button',{name:'Take photo',exact:true}).click();
 const link=desktop.getByRole('link',{name:'Open phone camera link'});
 await link.waitFor({timeout:20000});
 const url=await link.getAttribute('href');
 let retriedSignals=0, retriedCandidates=0;
 if(process.env.PHONE_RELIABILITY_E2E==='1') {
  await phone.route('**/api/camera-pair/*',async route=>{
   const request=route.request(),body=request.method()==='POST'?request.postDataJSON():null;
   if(body?.action==='signal'&&retriedSignals===0){retriedSignals++;await route.fetch();await route.abort('connectionfailed');return;}
   if(body?.action==='candidates'&&retriedCandidates===0){retriedCandidates++;await route.fulfill({status:503,json:{error:'Temporary signaling interruption.'}});return;}
   await route.continue();
  });
 }
 let delayedCandidates=0;
 if(process.env.PHONE_DELAY_CANDIDATES==='1') {
  for(const page of [desktop,phone]) await page.route('**/api/camera-pair/*',async route=>{
   const request=route.request();
   if(request.method()==='POST'&&request.postDataJSON()?.action==='candidates') {
    delayedCandidates++;
    await new Promise(resolve=>setTimeout(resolve,7000));
   }
   await route.continue();
  });
 }
 assert.equal(await desktop.evaluate(()=>window.cameraTest.requests.length),0);
 await phone.goto(url);
 await phone.getByRole('checkbox').check();
 await phone.getByRole('button',{name:'Open camera',exact:true}).click();
 await desktop.getByText('Phone camera connected',{exact:true}).waitFor({timeout:40000});
 await desktop.waitForFunction(()=>document.querySelector('video[aria-label="Phone camera preview"]')?.videoWidth>0);
 let rawVideo=[];
 const videoDeadline=Date.now()+20000;
 while(Date.now()<videoDeadline) {
  rawVideo=await desktop.evaluate(async()=>{const result=[];for(const peer of window.cameraTest.peers)for(const stat of (await peer.getStats()).values())if(stat.type==='inbound-rtp'&&stat.kind==='video')result.push({framesDecoded:stat.framesDecoded,width:stat.frameWidth,height:stat.frameHeight});return result;});
  if(rawVideo.some(stat=>stat.framesDecoded>=10))break;
  await new Promise(resolve=>setTimeout(resolve,200));
 }
 assert.ok(rawVideo.some(stat=>stat.framesDecoded>=10),'The phone must deliver at least ten decoded video frames.');
 log('phone-video-on-desktop-without-desktop-camera',{rawVideo});
 if(process.env.PHONE_RELIABILITY_E2E==='1') {
  assert.equal(retriedSignals,1);assert.equal(retriedCandidates,1);
  await phone.unroute('**/api/camera-pair/*');
  log('lost-offer-response-and-temporary-candidate-failure-recover');
  await desktop.evaluate(()=>{const peer=window.cameraTest.peers[0];Object.defineProperty(peer,'connectionState',{configurable:true,value:'disconnected'});peer.dispatchEvent(new Event('connectionstatechange'));});
  await desktop.getByText('Reconnecting phone…',{exact:true}).waitFor();
  assert.equal(await desktop.getByRole('button',{name:'Take photo from phone',exact:true}).isVisible(),true,'Recovery must keep the existing connected media source for mirror and voice consumers.');
  assert.equal(await phone.evaluate(()=>window.cameraTest.tracks.filter(track=>track.kind==='video'&&track.readyState==='live').length),1);
  await desktop.evaluate(()=>{const peer=window.cameraTest.peers[0];delete peer.connectionState;peer.dispatchEvent(new Event('connectionstatechange'));});
  await desktop.getByText('Phone camera connected',{exact:true}).waitFor();
  log('injected-brief-disconnect-recovers-existing-peer-and-camera');
 }
 if(process.env.PHONE_DELAY_CANDIDATES==='1') {
  assert.ok(delayedCandidates>=2,'Both peers must exchange late candidates.');
  log('late-candidates-connect-after-old-six-second-cutoff',{delayedCandidates});
  for(const page of [desktop,phone])await page.unroute('**/api/camera-pair/*');
 }
 if(process.env.PHONE_TESTING_MODE==='1') {
  for(const page of [desktop,phone])assert.equal(await page.evaluate(()=>[...window.cameraTest.cutoffs.values()].some(delay=>delay>500000)),false,'Connected demo phone must clear its ten-minute cutoff.');
  log('testing-mode-clears-connected-phone-cutoff');
 }
 const [id,token]=new URL(url).hash.slice(1).split('.');
 const base=`${origin}/api/camera-pair/${id}`;
 const configuration=await (await phoneContext.request.post(base,{headers:{origin,authorization:`Bearer ${token}`},data:{action:'claim',claimant:phoneClaimant}})).json();
 assert.equal(configuration.relayAvailable,configuration.relayStatus==='ready');
 if(process.env.PHONE_EXPECT_RELAY_STATUS)assert.equal(configuration.relayStatus,process.env.PHONE_EXPECT_RELAY_STATUS);
 if(process.env.PHONE_FORCE_RELAY==='1')assert.equal(configuration.relayAvailable,true,'Forced relay needs usable METERED_TURN_APP and METERED_TURN_API_KEY.');
 if(configuration.relayStatus==='unavailable')await desktop.getByText('The network relay is unavailable. Trying a direct connection; keep both devices on the same Wi-Fi.',{exact:true}).waitFor();
 log('relay-configuration-reports-state',{relayStatus:configuration.relayStatus,relayProvider:configuration.relayProvider});
 if(process.env.PHONE_FORCE_RELAY==='1') {
  const candidate=await phone.evaluate(async()=>{const stats=await window.cameraTest.peers[0].getStats();for(const stat of stats.values())if(stat.type==='transport'&&stat.selectedCandidatePairId){const pair=stats.get(stat.selectedCandidatePairId);return stats.get(pair.localCandidateId)?.candidateType;}});
  assert.equal(candidate,'relay');log('forced-turn-relay',{candidate});
 }
 assert.equal((await phoneContext.request.get(base)).status(),401);
 assert.equal((await phoneContext.request.post(base,{headers:{origin,authorization:`Bearer ${token}`},data:{action:'candidates',candidates:[],claimant:crypto.randomUUID()}})).status(),403);
 assert.equal((await phoneContext.request.post(base,{headers:{origin,authorization:`Bearer ${token}`},data:{action:'candidates',candidates:Array.from({length:129},()=>({candidate:'x'}))}})).status(),400);
 assert.equal((await phoneContext.request.post(base,{headers:{origin,authorization:`Bearer ${token}`},data:{action:'claim',claimant:crypto.randomUUID()}})).status(),409);
 assert.equal((await phoneContext.request.post(base,{headers:{origin,authorization:`Bearer ${token}`},data:{action:'signal',description:{type:'answer',sdp:'invalid'}}})).status(),403);
 log('pairing-rejects-missing-token-second-phone-and-wrong-role');
 await desktop.screenshot({path:path.join(output,'raw-phone-preview.png')});
 assert.equal(await desktop.evaluate(()=>window.cameraTest.requests.length),0);
 await phone.getByRole('button',{name:'Take photo',exact:true}).click();
 await desktop.getByRole('img',{name:'Your photo',exact:true}).waitFor();
 await phone.getByText('Photo received on your computer. You can take another.').waitFor();
 const before=await desktop.getByRole('img',{name:'Your photo',exact:true}).getAttribute('src');
 await phone.getByRole('button',{name:'Take photo',exact:true}).click();
 await desktop.waitForFunction(src=>document.querySelector('img[alt="Your photo"]')?.src!==src,before);
 log('photo-and-retake-confirmed-by-desktop');
 await phone.getByRole('button',{name:'Switch camera',exact:true}).click();
 await phone.getByRole('button',{name:'Switch camera',exact:true}).waitFor();
 assert.equal(await phone.evaluate(()=>window.cameraTest.tracks.filter(track=>track.kind==='video'&&track.readyState==='live').length),1);
 log('camera-switch-keeps-one-live-camera');
 if(process.env.PHONE_RELIABILITY_E2E==='1') {
  const microphone=await phone.evaluate(()=>window.cameraTest.tracks.find(track=>track.kind==='audio'&&track.readyState==='live')?.id);
  await phone.evaluate(()=>{window.cameraTest.failNextCamera=true;});
  await phone.getByRole('button',{name:'Switch camera',exact:true}).click();
  await phone.getByRole('alert').filter({hasText:'The previous camera is restored.'}).waitFor();
  assert.equal(await phone.evaluate(()=>window.cameraTest.tracks.filter(track=>track.kind==='video'&&track.readyState==='live').length),1);
  assert.equal(await phone.evaluate(()=>window.cameraTest.tracks.find(track=>track.kind==='audio'&&track.readyState==='live')?.id),microphone);
  await phone.getByRole('button',{name:'Take photo',exact:true}).click();
  await phone.getByText('Photo received on your computer. You can take another.').waitFor();
  log('failed-lens-switch-restores-camera-keeps-microphone-and-transfers-photo');
 }
 await desktop.screenshot({path:path.join(output,'desktop-phone-preview.png')});
 await phone.screenshot({path:path.join(output,'phone-controls.png')});
 if(process.env.PHONE_PROVIDER_E2E!=='1'){
  await desktop.getByRole('button',{name:'Try it on live',exact:true}).click();
  await desktop.getByRole('button',{name:'Use photo mode',exact:true}).click();
  await desktop.getByText('Phone camera connected',{exact:true}).waitFor();
  assert.equal(await desktop.evaluate(()=>window.cameraTest.peers.filter(peer=>peer.connectionState==='connected').length),1);
  log('photo-mode-retains-paired-phone');
 }
 if(process.env.PHONE_PROVIDER_E2E==='1'){
  if(process.env.PHONE_SKIP_PHOTO!=='1') {
  await desktop.getByRole('button',{name:'Try it on',exact:true}).click();
  await desktop.getByRole('img',{name:/AI preview/}).waitFor({timeout:150000});
  log('real-photo-try-on-from-phone');
  await desktop.screenshot({path:path.join(output,'photo-result.png')});
  }
  await desktop.getByRole('button',{name:'Try it on live',exact:true}).click();
  const mirror=desktop.getByRole('dialog',{name:/Costume Mirror/});
  await desktop.waitForFunction(()=>document.querySelector('video[aria-label="Connected phone camera, original view"]')?.videoWidth>0);
  log('original-phone-view-fills-mirror-before-provider-start');
  await mirror.getByRole('checkbox').check();
  const voiceOnly=process.env.PHONE_VOICE_ONLY==='1';
  await mirror.getByRole('button',{name:voiceOnly?'Start voice styling':'Start my mirror',exact:true}).click();
  if(process.env.PHONE_RECOVERY_E2E==='1') {
   await mirror.getByText(/Reconnecting costume video/).waitFor({timeout:45000});
   assert.equal(await mirror.locator('.mirror-error').count(),0);
   await desktop.waitForFunction(()=>{const v=document.querySelector('video[aria-label="Connected phone camera, original view"]');return v?.videoWidth>0&&v.currentTime>0;});
   await desktop.screenshot({path:path.join(output,'recovering-phone-preview.png')});
   log('provider-retry-keeps-original-phone-view');
  }
  if(!voiceOnly){
  const videoDeadline=Date.now()+60000;
  let decoded=false;
  while(Date.now()<videoDeadline){
    const problem=await mirror.locator('.mirror-error').count()?await mirror.locator('.mirror-error').textContent():null;
    if(problem)throw new Error(problem);
    decoded=await desktop.evaluate(async()=>{const video=document.querySelector('video[aria-label="Live costume preview"]');if(!video?.srcObject || !video.videoWidth)return false;let streams=0;for(const peer of window.cameraTest.peers){if(peer.connectionState!=='connected')continue;for(const stat of (await peer.getStats()).values())if(stat.type==='inbound-rtp'&&stat.kind==='video'&&stat.framesDecoded>=20)streams++;}return streams===2;});
    if(decoded)break;
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  assert.equal(decoded,true,'Both phone and Lucy must deliver decoded video frames.');
  }
  await desktop.waitForFunction(()=>window.cameraTest.events.some(event=>event.type==='session.started'),{}, {timeout:30000});
  assert.equal(await desktop.evaluate(()=>window.cameraTest.requests.length),0);
  if(process.env.PHONE_RECOVERY_E2E==='1') {
   assert.equal(rejectedConnections,2);
   assert.equal(await desktop.evaluate(()=>window.cameraTest.events.filter(event=>event.type==='session.started').length),1,'Video retries must retain the existing voice session.');
   log('two-signaling-failures-recover-to-real-generated-video-without-restarting-voice');
  }
  const stats=await desktop.evaluate(async()=>{const result=[];for(const peer of window.cameraTest.peers)for(const stat of (await peer.getStats()).values())if(stat.type==='inbound-rtp')result.push({kind:stat.kind,framesDecoded:stat.framesDecoded,totalSamplesReceived:stat.totalSamplesReceived});return result;});
  log(voiceOnly?'real-gpt-live-uses-phone-media':'real-lucy-and-gpt-live-use-phone-media',{stats});
  if(process.env.PHONE_TESTING_MODE==='1') {
   assert.equal(await desktop.evaluate(()=>[...window.cameraTest.cutoffs.values()].includes(180000)),false,'Demo mirror must not schedule a three-minute cutoff.');
   log('testing-mode-has-no-three-minute-mirror-cutoff');
  }
  assert.equal(await desktop.evaluate(()=>window.cameraTest.peers.filter(peer=>peer.connectionState==='connected').length),voiceOnly?2:3);
  await mirror.evaluate(element=>element.scrollTo(0,0));
  await desktop.screenshot({path:path.join(output,'live-result.png')});
  const cowboy=await (await desktopContext.request.get(`${origin}/api/live-mirror/catalog?slug=cosmic-cowboy`)).json();
  const jacket=cowboy.pieces.find(({piece})=>piece.id==='fringe-jacket');
  const cheap=[...jacket.options].sort((a,b)=>a.product.priceCents-b.product.priceCents)[0].product.id;
  await desktop.waitForFunction(id=>document.getElementById('mirror-piece-fringe-jacket')?.value===id,cheap,{timeout:35000});
  assert.equal(await mirror.locator('.mirror-error').count(),0);
  log('spoken-phone-command-changes-live-outfit');
  if(process.env.PHONE_RECOVERY_E2E==='1') {
   await mirror.getByRole('button',{name:'Freeze look',exact:true}).click();
   await desktop.waitForFunction(()=>window.cameraTest.peers.filter(peer=>peer.connectionState==='connected').length===2);
   assert.equal(await phone.evaluate(()=>window.cameraTest.tracks.filter(track=>track.kind==='video'&&track.readyState==='live').length),1);
   await mirror.getByRole('button',{name:'Resume camera',exact:true}).click();
   await desktop.waitForFunction(()=>{const v=document.querySelector('video[aria-label="Live costume preview"]');return v?.videoWidth>0&&v.currentTime>0&&!document.querySelector('.mirror-freeze')?.disabled;},null,{timeout:60000});
   assert.equal(await desktop.evaluate(()=>window.cameraTest.requests.length),0);
   assert.equal(await desktop.evaluate(()=>window.cameraTest.events.filter(event=>event.type==='session.started').length),1);
   log('freeze-resume-retains-phone-and-voice-without-desktop-camera');
   const beforeSwitch=await desktop.evaluate(async()=>{
    const peer=window.cameraTest.peers.find(peer=>peer.connectionState==='connected'&&peer.getSenders().some(sender=>sender.track?.kind==='video'));
    for(const stat of (await peer.getStats()).values())if(stat.type==='outbound-rtp'&&stat.kind==='video')return stat.framesEncoded;
   });
   await phone.getByRole('button',{name:'Switch camera',exact:true}).click();
   await desktop.waitForFunction(async before=>{
    const peer=window.cameraTest.peers.find(peer=>peer.connectionState==='connected'&&peer.getSenders().some(sender=>sender.track?.kind==='video'));
    if(!peer)return false;
    for(const stat of (await peer.getStats()).values())if(stat.type==='outbound-rtp'&&stat.kind==='video'&&stat.framesEncoded>before+10)return true;
    return false;
   },beforeSwitch);
   assert.equal(await desktop.evaluate(()=>window.cameraTest.peers.filter(peer=>peer.connectionState==='connected').length),3);
   log('phone-lens-switch-keeps-sending-real-video-to-lucy');
  }
  await mirror.getByRole('button',{name:'Use photo mode',exact:true}).click();
  assert.equal(await desktop.getByText('Phone camera connected',{exact:true}).isVisible(),true);
  await desktop.waitForFunction(()=>window.cameraTest.peers.filter(peer=>peer.connectionState==='connected').length===1,{}, {timeout:10000});
  await desktop.getByRole('button',{name:'Change Fringed western jacket',exact:true}).click();
  const picker=desktop.getByRole('dialog',{name:'Fringed western jacket',exact:true});
  await picker.getByRole('button').filter({hasText:jacket.options.find(option=>option.product.id!==cheap).product.title}).click();
  await picker.getByRole('button',{name:'Close',exact:true}).click();
  const stylist=desktop.getByRole('region',{name:'Photo voice styling'});
  const transcripts=await desktop.evaluate(()=>window.cameraTest.events.filter(event=>event.type==='session.input_transcript.delta').length);
  await stylist.getByRole('button',{name:'Start photo voice styling'}).click();
  await desktop.waitForFunction(n=>window.cameraTest.events.filter(event=>event.type==='session.input_transcript.delta').length>n,transcripts,{timeout:30000});
  await desktop.locator('.outfit-piece').filter({has:desktop.getByRole('button',{name:'Change Fringed western jacket',exact:true})}).getByText(jacket.options.find(option=>option.product.id===cheap).product.title,{exact:true}).waitFor({timeout:20000});
  log('photo-gpt-live-reuses-phone-microphone');
  assert.equal(await desktop.evaluate(()=>window.cameraTest.requests.length),0);
  await desktop.getByRole('button',{name:'Disconnect phone',exact:true}).click();
 }else {
  await phone.evaluate(()=>{window.cameraTest.delayNextReplace=true;});
  await phone.getByRole('button',{name:'Switch camera',exact:true}).click();
  await phone.waitForFunction(()=>typeof window.cameraTest.releaseReplace==='function');
  await desktop.getByRole('button',{name:'Disconnect phone',exact:true}).click();
  await phone.getByRole('button',{name:'Open camera',exact:true}).waitFor();
  await phone.evaluate(()=>window.cameraTest.releaseReplace());
  log('disconnect-during-camera-switch');
 }
 await phone.waitForFunction(()=>window.cameraTest.tracks.every(track=>track.readyState==='ended'),{}, {timeout:15000});
 await desktop.waitForFunction(()=>window.cameraTest.peers.every(peer=>peer.connectionState==='closed'),{}, {timeout:10000});
 log('desktop-close-stops-phone-and-all-peers');
 // A used link cannot rejoin, and no camera permission is requested before validation.
 const priorRequests=await phone.evaluate(()=>window.cameraTest.requests.length);
 await phone.getByRole('button',{name:'Open camera',exact:true}).click();
 await phone.getByRole('alert').waitFor();
 assert.equal(await phone.evaluate(()=>window.cameraTest.requests.length),priorRequests);
 log('closed-link-rejected-before-camera-capture');
 if(process.env.PHONE_RELIABILITY_E2E==='1') {
  await desktop.getByRole('button',{name:/^(?:Take|Retake) photo$/}).click();
  const fresh=desktop.getByRole('link',{name:'Open phone camera link'});await fresh.waitFor();
  const nextUrl=await fresh.getAttribute('href');assert.notEqual(nextUrl,url);
  await phone.goto(nextUrl);
  await phone.getByRole('button',{name:'Open camera',exact:true}).click();
  await desktop.getByText('Phone camera connected',{exact:true}).waitFor({timeout:40000});
  log('new-qr-reconnects-after-closed-link');
  await desktop.evaluate(()=>{const peer=window.cameraTest.peers.at(-1);Object.defineProperty(peer,'connectionState',{configurable:true,value:'disconnected'});peer.dispatchEvent(new Event('connectionstatechange'));});
  await desktop.getByText('Reconnecting phone…',{exact:true}).waitFor();
  await desktop.getByRole('alert').filter({hasText:'Your phone disconnected.'}).waitFor({timeout:16000});
  await desktop.evaluate(()=>{delete window.cameraTest.peers.at(-1).connectionState;});
  assert.equal(await desktop.evaluate(()=>window.cameraTest.peers.every(peer=>peer.connectionState==='closed')),true);
  await phone.waitForFunction(()=>window.cameraTest.tracks.every(track=>track.readyState==='ended'));
  log('persistent-disconnect-bounds-recovery-and-stops-phone');
  await desktop.getByRole('button',{name:'Use phone camera',exact:true}).click();
  await fresh.waitFor();await phone.goto(await fresh.getAttribute('href'));
  const peersBeforePermission=await phone.evaluate(()=>window.cameraTest.peers.length);
  await phone.evaluate(()=>{window.cameraTest.holdNextCamera=true;});
  await phone.getByRole('button',{name:'Open camera',exact:true}).click();
  await phone.waitForFunction(()=>typeof window.cameraTest.releaseCamera==='function');
  await phone.getByText('Waiting for camera permission…',{exact:true}).waitFor();
  await phone.getByRole('button',{name:'Stop sharing',exact:true}).click();
  await phone.evaluate(()=>window.cameraTest.releaseCamera());
  await phone.waitForFunction(()=>window.cameraTest.tracks.every(track=>track.readyState==='ended'));
  assert.equal(await phone.evaluate(()=>window.cameraTest.peers.length),peersBeforePermission);
  log('stop-during-camera-permission-releases-late-track-without-peer');
  await desktop.getByRole('button',{name:'Use phone camera',exact:true}).waitFor();
  if(process.env.PHONE_PERMISSION_TIMEOUT_E2E==='1') {
   await desktop.getByRole('button',{name:'Use phone camera',exact:true}).click();
   await fresh.waitFor();await phone.goto(await fresh.getAttribute('href'));
   await phone.evaluate(()=>{delete window.cameraTest.releaseCamera;window.cameraTest.holdNextCamera=true;});
   await phone.getByRole('button',{name:'Open camera',exact:true}).click();
   await phone.waitForFunction(()=>typeof window.cameraTest.releaseCamera==='function');
   await phone.getByRole('alert').filter({hasText:'Camera permission timed out.'}).waitFor({timeout:35000});
   await phone.evaluate(()=>window.cameraTest.releaseCamera());
   await phone.waitForFunction(()=>window.cameraTest.tracks.every(track=>track.readyState==='ended'));
   assert.equal(await phone.evaluate(()=>window.cameraTest.peers.length),peersBeforePermission);
   log('camera-permission-timeout-releases-late-track-without-peer');
  }
 }
 assert.deepEqual(errors,[]);
 writeFileSync(path.join(output,'results.json'),JSON.stringify({checks,errors},null,2));
 console.log(`PASS ${output}`);
}catch(error){console.error(error);await desktop.screenshot({path:path.join(output,'desktop-failure.png')});await phone.screenshot({path:path.join(output,'phone-failure.png')});writeFileSync(path.join(output,'failure.json'),JSON.stringify({error:String(error),checks,errors,desktopMedia:await desktop.evaluate(async()=>{const stats=[];for(const p of window.cameraTest.peers)for(const s of (await p.getStats()).values())if(s.type==='inbound-rtp')stats.push({kind:s.kind,frameWidth:s.frameWidth,frameHeight:s.frameHeight,framesDecoded:s.framesDecoded});return {peerEvents:window.cameraTest.peerEvents,events:window.cameraTest.events.slice(-20),stats,videos:[...document.querySelectorAll('video')].map(v=>({label:v.ariaLabel,width:v.videoWidth,height:v.videoHeight,paused:v.paused,ready:v.readyState}))};}),desktop:await desktop.locator('body').innerText(),phone:await phone.locator('body').innerText()},null,2));console.error(`FAIL ${output}`);process.exitCode=1;}
finally{await browser.close();}
