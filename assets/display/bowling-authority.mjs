/** Selects the configured input for the active match player from the host's combined packet. */
export function selectBowlingController(packet, player) {
  const inferredSlot = Number.isInteger(packet?.controllerSlot)
    ? packet.controllerSlot
    : packet?.p2?.pad && !packet?.pad ? 1 : packet?.pad ? 0 : -1;
  const mode = packet?.controllerMode ||
    (packet?.p2?.pad && packet?.pad ? 'separate' : packet?.pad || packet?.p2?.pad ? 'shared' : 'camera');
  const source = mode === 'separate'
    ? player % 2 ? packet?.p2 : packet
    : mode === 'shared' ? inferredSlot === 1 ? packet?.p2 : packet : packet;
  return {mode, controllerSlot: inferredSlot, source};
}

/** Validates host-stamped turn identity and the physical controller allowed to submit it. */
export function isAuthorizedBowlingAction({
  packetSource,
  action,
  mode,
  controllerSlot,
  player,
  matchEpoch,
  turnEpoch,
  phase,
  expectedPhase,
}) {
  if (!packetSource?.tracked || !packetSource.calibrated || !action || phase !== expectedPhase) return false;
  if (!Number.isSafeInteger(action.matchEpoch) || action.matchEpoch !== matchEpoch ||
      !Number.isSafeInteger(action.player) || action.player !== player ||
      !Number.isSafeInteger(action.turnEpoch) || action.turnEpoch !== turnEpoch ||
      !Number.isSafeInteger(action.deliveryId) || action.deliveryId < 0 ||
      action.id !== action.deliveryId) return false;
  if (packetSource.pad) {
    const sourceSlot = Number.isInteger(packetSource.controllerSlot)
      ? packetSource.controllerSlot
      : Number.isInteger(packetSource.padSlot) ? packetSource.padSlot : -1;
    const expectedSlot = mode === 'separate' ? player % 2 : mode === 'shared' ? controllerSlot : -1;
    return action.source === 'phone' && sourceSlot >= 0 && sourceSlot === expectedSlot &&
      Number(action.controllerSlot) === sourceSlot;
  }
  return expectedPhase === 'aim' && mode === 'camera' && action.source === 'camera';
}

/** Validate a phone action against the current host context without changing its origin identity. */
export function authorizePhoneBowlingAction(action, {
  context,
  slot,
  expectedSlot,
  kind,
}) {
  if (!action || !context || slot !== expectedSlot || action.controllerSlot !== slot ||
      !Number.isSafeInteger(action.matchEpoch) || !Number.isSafeInteger(action.player) ||
      !Number.isSafeInteger(action.turnEpoch) || !Number.isSafeInteger(action.deliveryId) ||
      action.deliveryId < 0 || action.id !== action.deliveryId ||
      action.matchEpoch !== context.matchEpoch || action.player !== context.player ||
      action.turnEpoch !== context.turnEpoch) return null;
  if (kind === 'shot') {
    if (context.phase !== 'aim' || context.ready !== true) return null;
  } else if (kind === 'advance') {
    if (context.phase !== 'result' || context.mode !== 'pro') return null;
  } else {
    return null;
  }
  return {...action, source: 'phone', controllerSlot: slot};
}

/** One delivery or result advance can be accepted for a player in a turn epoch. */
export function acceptBowlingTurnOnce(ledger, {matchEpoch, turnEpoch, player}) {
  const key = [matchEpoch, turnEpoch, player].join(':');
  if (ledger.has(key)) return false;
  ledger.add(key);
  return true;
}
