// Motion Games Custom Web Receiver. All graphics and physics execute on the TV.
(function () {
  'use strict';
  const NS = 'urn:x-cast:com.motiongames.display';
  const framework = window.cast && window.cast.framework;
  if (!framework) return;
  const context = framework.CastReceiverContext.getInstance();
  let owner = null, handlers = null, idleTimer = null;
  const send = (id, data) => {
    if (!id) return;
    try { context.sendCustomMessage(NS, id, data); } catch (_) {}
  };
  function armIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (!owner) context.stop(); }, 10 * 60 * 1000);
  }
  function lost() {
    owner = null;
    handlers.disconnected(true);
    armIdle();
  }
  window.motionTransport = {
    send(data) { send(owner, data); },
    start(on) {
      handlers = on;
      context.addCustomMessageListener(NS, event => {
        let p = event.data;
        if (typeof p === 'string') { try { p = JSON.parse(p); } catch (_) { return; } }
        if (!p || typeof p !== 'object' || !event.senderId) return;
        // A receiver is controlled by one phone; the selected sender must first
        // send its game selection. Other senders cannot inject motion packets.
        if (!owner) {
          if (p.type !== 'game' || ![null,'tennis','fight','brawl'].includes(p.game) || !Number.isInteger(p.revision)) return;
          owner = event.senderId;
          clearTimeout(idleTimer);
          on.connected();
        }
        if (event.senderId !== owner) return;
        if (p.type === 'ended') { lost(); return; }
        if (['game','options','motion','restart','pong'].includes(p.type)) on.packet(p);
      });
      const types = framework.system.EventType;
      context.addEventListener(types.SENDER_CONNECTED, event => send(event.senderId, {type:'sync'}));
      context.addEventListener(types.SENDER_DISCONNECTED, event => {
        if (event.senderId !== owner) return;
        lost();
        // A replacement transport may have connected before the old one was
        // declared lost. Ask remaining senders for a fresh selection.
        for (const sender of context.getSenders()) {
          if (sender.id !== event.senderId) send(sender.id, {type:'sync'});
        }
      });
      const options = new framework.CastReceiverOptions();
      options.customNamespaces = {};
      options.customNamespaces[NS] = framework.system.MessageType.JSON;
      options.disableIdleTimeout = true;
      options.skipPlayersLoad = true;
      options.statusText = 'Motion Games';
      context.start(options);
      armIdle();
    }
  };
})();
