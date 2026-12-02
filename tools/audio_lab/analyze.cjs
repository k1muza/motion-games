// Decode selected assets in Chromium and report objective properties; no listening inference.
const {chromium}=require(process.env.AUDIO_TEST_PLAYWRIGHT || 'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const page=await browser.newPage();await page.goto(process.env.AUDIO_LAB_URL||'http://localhost:8000/tools/audio_lab/');
  const stats=await page.evaluate(async()=>{
   const ac=new AudioContext();const files={hit:'../../assets/display/sounds/tennis-hit.wav',oldPoint:'../../assets/display/sounds/tennis-point.ogg',cheer:'./assets/cheers.ogg',applause:'./assets/applause.ogg',femaleReady:'./assets/voices/female-ready.ogg',maleReady:'./assets/voices/male-ready.ogg'};
   const out={};for(const [name,url] of Object.entries(files)){
    const data=await (await fetch(url)).arrayBuffer(),b=await ac.decodeAudioData(data);let sum=0,peak=0,first=-1;
    for(let c=0;c<b.numberOfChannels;c++){const a=b.getChannelData(c);for(let i=0;i<a.length;i++){const v=Math.abs(a[i]);sum+=v*v;peak=Math.max(peak,v);if(first<0&&v>.01)first=i}}
    out[name]={seconds:+b.duration.toFixed(3),channels:b.numberOfChannels,rate:b.sampleRate,peak:+peak.toFixed(3),rms:+Math.sqrt(sum/(b.length*b.numberOfChannels)).toFixed(3),firstAboveMinus40dB:+(first/b.sampleRate).toFixed(3)};
   }await ac.close();return out;
  });console.log(JSON.stringify(stats,null,2));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
