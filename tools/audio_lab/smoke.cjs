// Browser smoke test. Set AUDIO_TEST_PLAYWRIGHT to the installed Playwright module path.
// Start a repository-root HTTP server first; AUDIO_LAB_URL defaults to localhost:8000.
const assert=require('node:assert/strict');
const {chromium}=require(process.env.AUDIO_TEST_PLAYWRIGHT || 'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--autoplay-policy=no-user-gesture-required']});
 try{
  const page=await browser.newPage();const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(process.env.AUDIO_LAB_URL||'http://localhost:8000/tools/audio_lab/');
  await page.getByRole('button',{name:'Enable audio'}).click();
  await page.getByText(/Audio ready · \d+\/\d+ clips decoded/).waitFor({timeout:15000});
  const status=await page.locator('#status').innerText();
  assert.match(status,/Audio ready · 23\/23 clips decoded/);
  await page.getByRole('button',{name:'Racket contact'}).click();
  await page.getByRole('button',{name:'Match victory'}).click();
  assert.equal(await page.locator('#call').innerText(),'PLAYER 1 WINS!');
  assert.equal(await page.locator('#p1').innerText(),'7');
  await page.getByRole('button',{name:'Play courtside match'}).click();
  assert.match(await page.locator('#status').innerText(),/Playing Courtside Pulse match/);
  await page.getByRole('button',{name:'Current loop'}).click();
  assert.match(await page.locator('#profileNote').innerText(),/existing CC0 beach-sports loop/);
  await page.getByRole('button',{name:'Stop',exact:true}).click();
  assert.match(await page.locator('#status').innerText(),/sequence stopped/);
  if(process.env.AUDIO_LAB_SCREENSHOT)await page.screenshot({path:process.env.AUDIO_LAB_SCREENSHOT,fullPage:true});
  assert.deepEqual(errors,[]);
  console.log('Audio lab browser smoke passed:',status);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
