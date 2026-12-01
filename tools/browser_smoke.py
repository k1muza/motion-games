
import json, threading, http.server, functools, os
from pathlib import Path
os.chdir(Path(__file__).resolve().parents[1])
from playwright.sync_api import sync_playwright
handler=functools.partial(http.server.SimpleHTTPRequestHandler,directory='assets/display')
server=http.server.ThreadingHTTPServer(('127.0.0.1',8799),handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
 b=p.chromium.launch(headless=True,args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling'])
 page=b.new_page(viewport={'width':1280,'height':720});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 sockets=[];current=[None]
 def on_socket(ws):
  sockets.append(ws)
  def receive(raw):
   d=json.loads(raw)
   if d.get('type')=='ping':
    ws.send(json.dumps({'type':'pong','t':d['t']}))
    if current[0]:ws.send(json.dumps(current[0]))
  ws.on_message(receive)
  ws.send(json.dumps({'type':'game','game':None,'revision':0}))
 page.route_web_socket('**/stream',on_socket)
 page.goto('http://127.0.0.1:8799/?test=1')
 # No pairing code: the shell connects by itself and waits until the phone selects a game.
 page.wait_for_function("!document.getElementById('wait').hidden&&document.getElementById('status').textContent.includes('Choose a game')",timeout=10000)
 waiting=page.evaluate("document.getElementById('game').src")in('','about:blank')
 # Movement below checks manual (Advanced) play; Family play positions the player automatically.
 sockets[0].send(json.dumps({'type':'options','game':'tennis','options':{'style':'advanced','level':'normal'}}))
 sockets[0].send(json.dumps({'type':'game','game':'tennis','revision':0}))
 page.wait_for_function("document.querySelector('#game').contentWindow.tennis?.snapshot().players.length===2",timeout=20000)
 def packet(game,rev,**kwargs):
  d={'type':'motion','game':game,'revision':rev,'tracked':True,'calibrated':True,'x':0,'guard':False};d.update(kwargs);current[0]={k:v for k,v in d.items() if k!='shot'};sockets[0].send(json.dumps(d))
 def ev(s):
  return page.evaluate("()=>document.querySelector('#game').contentWindow."+s)
 packet('tennis',0,x=.6)
 page.wait_for_function("document.querySelector('#game').contentWindow.tennis.snapshot().remote[0].x===.6")
 before=ev('tennis.snapshot().players[0].pos')
 after=ev("eval('for(let i=0;i<120;i++)tennis.step(1/120);tennis.snapshot().players[0].pos')")
 packet('tennis',0,x=.6,shot={'id':1,'stroke':'auto','power':.65})
 page.wait_for_function("document.querySelector('#game').contentWindow.tennis.state.phase==='live'")
 hit=ev("eval('for(let i=0;i<115;i++)tennis.step(1/120);tennis.snapshot().hits')")
 print('serve contacts:',hit,flush=True)
 sockets[0].send(json.dumps({'type':'game','game':'fight','revision':1}))
 page.wait_for_function("document.querySelector('#game').contentWindow.fightController?.state().ready",timeout=30000)
 packet('fight',1,x=.6)
 page.wait_for_function("document.querySelector('#game').contentWindow.fightController.state().cameraLive")
 ev("document.getElementById('opponent').click()")
 ev('fightController.advance(3.1)')
 start=ev('fightController.state().players[0].x')
 move=ev('fightController.advance(1).players[0].x')
 packet('fight',1,x=.6,guard=True)
 page.wait_for_function("document.querySelector('#game').contentWindow.document.getElementById('motionStatus').textContent.includes('Shield raised')",timeout=8000)
 guarded=ev('fightController.advance(.1).players[0].state')
 packet('fight',1,x=.6,shot={'id':2,'stroke':'auto','power':.8})
 page.wait_for_function("document.querySelector('#game').contentWindow.document.getElementById('motionStatus').textContent==='LIVE · Camera controls'",timeout=8000)
 attack=ev('fightController.advance(.1).players[0].state')
 # Keep original keyboard mode for player two, and test no damage while tracking paused.
 packet('fight',1,tracked=False)
 page.wait_for_function("!document.querySelector('#game').contentWindow.fightController.state().cameraLive")
 t=ev('fightController.state().remaining')
 frozen=ev('fightController.advance(1).remaining')==t
 Path('artifacts').mkdir(exist_ok=True)
 page.screenshot(path='artifacts/motion-games-fight-preview.png')
 sockets[0].send(json.dumps({'type':'game','game':'tennis','revision':2}))
 page.wait_for_function("document.querySelector('#game').contentWindow.tennis?.snapshot().players.length===2")
 packet('tennis',2,x=.2)
 page.wait_for_function("document.querySelector('#game').contentWindow.tennis.snapshot().remote[0].x===.2")
 checks={'waiting_screen':waiting,'wait_hidden_in_game':page.evaluate("document.getElementById('wait').hidden"),'tennis_movement':abs(after[0]-before[0])>1,'tennis_serve':hit>=1,'fight_movement':move>start+.2,'fight_guard':guarded=='guard','fight_attack':attack=='attack','fight_pause':frozen,'one_socket':len(sockets)==1,'switch_back':True,'no_js_errors':not errors}
 print(json.dumps({'checks':checks,'fight_states':[guarded,attack],'errors':errors}),flush=True)
 b.close()
 assert all(checks.values()), checks
server.shutdown()
