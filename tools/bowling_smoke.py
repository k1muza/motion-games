import json, threading, http.server, functools, os
from pathlib import Path
from playwright.sync_api import sync_playwright
os.chdir(Path(__file__).resolve().parents[1])
class Handler(http.server.SimpleHTTPRequestHandler):
 def __init__(self,*a,**k): super().__init__(*a,directory='assets/display',**k)
 def translate_path(self,path):
  if path.startswith('/images/'):return str(Path('assets/images')/path.split('/')[-1].split('?')[0])
  return super().translate_path(path)
 extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,'.mjs':'text/javascript'}
server=http.server.ThreadingHTTPServer(('127.0.0.1',8802),Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as p:
  b=p.chromium.launch(channel='msedge',headless=True,args=['--enable-webgl','--use-angle=d3d11','--enable-gpu']);page=b.new_page(viewport={'width':1280,'height':720});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));sockets=[]
  def connect(ws):
   sockets.append(ws)
   def receive(raw):
    d=json.loads(raw)
    if d.get('type')=='ping':ws.send(json.dumps({'type':'pong','t':d['t']}))
   ws.on_message(receive);ws.send(json.dumps({'type':'game','game':None,'revision':0}))
  page.route_web_socket('**/stream',connect);page.goto('http://127.0.0.1:8802/?test=1');page.wait_for_function("document.getElementById('status').textContent.includes('Choose a game')")
  ws=sockets[0];send=lambda d:ws.send(json.dumps(d));send({'type':'options','game':'bowling','options':{'players':2,'mode':'little','characters':['jemima','muku'],'frames':3}});send({'type':'game','game':'bowling','revision':1});page.wait_for_function("document.querySelector('#game').contentWindow.bowling?.state.characters.length===2",timeout=40000)
  get=lambda expr:page.evaluate('()=>document.querySelector("#game").contentWindow.bowling.'+expr)
  def motion(x,angle,shot=None):
   d={'type':'motion','game':'bowling','revision':1,'tracked':True,'calibrated':True,'x':x,'bowling':{'x':x,'angle':angle,'power':.72,'spin':0}}
   if shot is not None:d['shot']={'id':shot,'power':.72,'stroke':'auto'}
   send(d)
  motion(0,-.015);page.wait_for_function("document.querySelector('#game').contentWindow.bowling.predictedPath.at(-1)?.x<-.2",timeout=20000);left=get('predictedPath.at(-1).x');motion(0,.015);page.wait_for_function("document.querySelector('#game').contentWindow.bowling.predictedPath.at(-1)?.x>.2",timeout=20000);right=get('predictedPath.at(-1).x');page.screenshot(path='artifacts/bowling-integrated-ready.png');motion(0,.015,1);page.wait_for_function("document.querySelector('#game').contentWindow.bowling.state.phase==='result'",timeout=50000);state=get('state');assert state['launch']['angle']>0 and state['bumpers'];print(json.dumps({'left':left,'right':right,'result':state,'errors':errors}),flush=True)
  page.wait_for_function("document.querySelector('#game').contentWindow.bowling.state.phase==='aim'",timeout=30000);send({'type':'restart','game':'bowling','revision':1});page.wait_for_function("document.querySelector('#game').contentWindow.bowling.state.pinTotals[0]===0");send({'type':'game','game':'tennis','revision':2});page.wait_for_function("document.querySelector('#game').contentWindow.tennis?.snapshot().players.length===2",timeout=30000);send({'type':'game','game':'fight','revision':3});page.wait_for_function("document.querySelector('#game').contentWindow.fightController?.state().ready",timeout=30000);assert not errors;print('Bowling controller, restart and game switching passed',flush=True);b.close()
finally:server.shutdown()
