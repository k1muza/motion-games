from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright
import json, time
root=Path(__file__).resolve().parents[1]/'assets/display'
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*a): pass
 def do_GET(self):
  if self.path=='/golf-smoke-host':
   self.send_response(200);self.send_header('Content-Type','text/html');self.end_headers()
   self.wfile.write(b"""<body><iframe id="game" width="1000" height="650" src="/games/golf/index.html"></iframe><script>window.messages=[];addEventListener('message',e=>messages.push(e.data));window.send=p=>document.querySelector('iframe').contentWindow.postMessage({channel:'motion-games',packet:p},location.origin)</script>""")
  else: super().do_GET()
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(root)));Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as p:
  chrome=Path(r'C:\Program Files\Google\Chrome\Application\chrome.exe')
  browser=p.chromium.launch(**({'executable_path':str(chrome)} if chrome.exists() else {}),headless=True,args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
  page=browser.new_page(viewport={'width':1100,'height':730});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto('http://127.0.0.1:'+str(server.server_port)+'/golf-smoke-host',wait_until='domcontentloaded')
  page.wait_for_function("messages.some(m=>m.type==='golf-state'&&['preview','aim'].includes(m.state.phase))",timeout=20000)
  def state():return page.evaluate("messages.filter(m=>m.type==='golf-state').at(-1).state")
  def send(s,stroke=None,id=1):
   packet={'type':'motion','pad':True,'tracked':True,'golf':{'epoch':s['epoch'],'angle':0,'power':.25}}
   if stroke:packet['shot']={'id':id,'stroke':stroke,'golfEpoch':s['epoch'],'power':.25}
   page.evaluate('(p)=>send(p)',packet)
  s=state()
  if s['phase']=='preview':
   send(s,'golfStart');page.wait_for_function("messages.filter(m=>m.type==='golf-state').at(-1).state.phase==='aim'",timeout=15000);s=state()
  send(s,'golfPutt',2);page.wait_for_function("messages.some(m=>m.type==='golf-state'&&m.state.phase==='rolling')",timeout=5000)
  send(s,'golfPutt',2)
  frame=page.frames[1];game=frame.evaluate('golfTest.state()')
  assert game['holes']==26 and game['strokes']==1,game
  assert not errors,errors
  print(json.dumps({'holes':game['holes'],'strokes':game['strokes'],'phase':state()['phase'],'errors':errors}))
  browser.close()
finally:server.shutdown()
