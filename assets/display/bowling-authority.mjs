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
  if (Number(action.matchEpoch) !== matchEpoch || Number(action.player) !== player ||
      Number(action.turnEpoch) !== turnEpoch || !Number.isSafeInteger(Number(action.deliveryId))) return false;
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

/** One delivery or result advance can be accepted for a player in a turn epoch. */
export function acceptBowlingTurnOnce(ledger, {matchEpoch, turnEpoch, player}) {
  const key = [matchEpoch, turnEpoch, player].join(':');
  if (ledger.has(key)) return false;
  ledger.add(key);
  return true;
}
