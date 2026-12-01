import json,threading,http.server,functools,os
from pathlib import Path
from playwright.sync_api import sync_playwright
os.chdir(Path(__file__).resolve().parents[1])
server=http.server.ThreadingHTTPServer(('127.0.0.1',8801),functools.partial(http.server.SimpleHTTPRequestHandler,directory='assets/display'))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
 b=p.chromium.launch(headless=True,args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--mute-audio'])
 page=b.new_page(viewport={'width':1280,'height':720});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));sockets=[];current=[None]
 def on_socket(ws):
  sockets.append(ws)
  def recv(raw):
   d=json.loads(raw)
   if d.get('type')=='ping':
    ws.send(json.dumps({'type':'pong','t':d['t']}))
    if current[0]:ws.send(json.dumps(current[0]))
  ws.on_message(recv);ws.send(json.dumps({'type':'game','game':None,'revision':0}))
 page.route_web_socket('**/stream',on_socket)
 page.goto('http://127.0.0.1:8801/?test=1',wait_until='domcontentloaded')
 page.wait_for_function("document.getElementById('status').textContent.includes('Choose a game')")
 ws=sockets[0]
 def send(d):ws.send(json.dumps(d))
 send({'type':'options','game':'brawl','options':{'player1':'Knight','player2':'Mage','cpu':False}})
 send({'type':'game','game':'brawl','revision':1})
 page.wait_for_function("document.querySelector('#game').contentWindow.brawl?.state().ready",timeout=30000)
 page.wait_for_function("document.querySelector('#game').contentWindow.brawl?.chosen().join(',')==='Knight,Mage'",timeout=20000)
 def ev(s):return page.evaluate("()=>document.querySelector('#game').contentWindow."+s)
 def packet(**kw):
  d={'type':'motion','game':'brawl','revision':1,'tracked':True,'calibrated':True,'x':.3,'guard':False};d.update(kw);current[0]={k:v for k,v in d.items() if k!='shot'};send(d)
  page.wait_for_timeout(40)
 packet(x=0)
 page.wait_for_function("document.querySelector('#game').contentWindow.brawl.state().cameraLive")
 ev('brawl.advance(2.1)');start=ev('brawl.state().players[0].x');packet(x=.3);ev('brawl.advance(.5)');end=ev('brawl.state().players[0].x')
 assert end>start+.2,(start,end)
 packet(guard=True);ev('brawl.advance(.1)');assert ev('brawl.state().players[0].state')=='guard'
 for i,move in enumerate(['punchA','punchB','kick','dodge'],1):
  packet(shot={'id':i,'power':.7,'stroke':move});ev('brawl.advance(.08)')
  assert ev('brawl.state().players[0].state')==move,(move,ev('brawl.state()'))
  ev('brawl.advance(1.1)')
 packet(tracked=False);page.wait_for_function("!document.querySelector('#game').contentWindow.brawl.state().cameraLive");x=ev('brawl.state().players[0].x');ev('brawl.advance(1)');assert x==ev('brawl.state().players[0].x')
 send({'type':'restart','game':'brawl','revision':1});page.wait_for_function("document.querySelector('#game').contentWindow.brawl.state().phase==='countdown'")
 send({'type':'options','game':'brawl','options':{'player1':'Knight','player2':'Mage','cpu':True}})
 page.wait_for_function("document.querySelector('#game').contentWindow.brawl.state().cpu")
 packet(x=0);ev('brawl.advance(2.1)');ev('brawl.advance(3)');assert ev('brawl.state().players[1].x')<1.1
 page.screenshot(path='artifacts/brawl-integrated-preview.jpg',type='jpeg',quality=80)
 current[0]=None;send({'type':'game','game':'tennis','revision':2});page.wait_for_function("document.querySelector('#game').contentWindow.tennis?.snapshot().players.length===2",timeout=30000)
 assert not errors,errors
 print(json.dumps({'selection':True,'movement':True,'guard':True,'four_touch_moves':True,'tracking_pause':True,'restart':True,'cpu':True,'switch_tennis':True,'errors':errors}),flush=True)
 b.close()
server.shutdown()
