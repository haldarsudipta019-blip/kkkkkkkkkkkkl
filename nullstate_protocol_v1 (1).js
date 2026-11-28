'use strict';

/**
 * NullState Protocol v1 — single-file reference implementation
 *
 * Node.js 20+ / CommonJS / dependency-free.
 *
 * Security model:
 *   - Explicitly trusted device signing keys authenticate the handshake.
 *   - P-256 ECDH establishes an ephemeral shared secret.
 *   - The complete transcript is signed by both devices.
 *   - HKDF domain separation derives independent root, chain, AEAD, and MAC keys.
 *   - ChaCha20-Poly1305 is used for text; AES-256-GCM for files.
 *   - Every packet authenticates all routing metadata as AAD.
 *   - Per-direction message numbers provide replay/duplicate rejection.
 *   - Receive state is committed only after outer-MAC and AEAD validation.
 *   - Skipped message keys support bounded out-of-order delivery.
 *   - A synchronous DH ratchet is provided for paired in-process testing.
 *   - wipe() is best-effort only; JavaScript cannot guarantee memory erasure.
 *
 * Important:
 *   This is a reference protocol implementation, not a replacement for an
 *   independent cryptographic audit. Do not claim anonymity, zero logging, or
 *   guaranteed memory destruction solely because this file is used.
 */

const crypto = require('crypto');

const PROTOCOL = 'NullState/1';
const CURVE = 'prime256v1';
const SIGNATURE_ALGORITHM = 'RSA-PSS-SHA256';
const RSA_MODULUS_BITS = 3072;
const RSA_PUBLIC_EXPONENT = 0x10001;
const HASH = 'sha256';
const HMAC = 'sha256';
const KEY_LEN = 32;
const NONCE_LEN = 12;
const TAG_LEN = 16;
const MAX_SKIP = 2048;
const MAX_MESSAGE_NUMBER = (1n << 53n) - 1n;
const SUITE_TEXT = 'CHACHA20-POLY1305';
const SUITE_FILE = 'AES-256-GCM';

function asBuffer(value, name = 'value') {
  if (Buffer.isBuffer(value)) return Buffer.from(value);
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (typeof value === 'string') return Buffer.from(value, 'utf8');
  throw new TypeError(`${name} must be a Buffer, Uint8Array, or string`);
}

function b64(value) {
  return asBuffer(value).toString('base64url');
}

function unb64(value, name = 'base64 value') {
  if (typeof value !== 'string' || value.length === 0) throw new TypeError(`${name} must be a non-empty string`);
  return Buffer.from(value, 'base64url');
}

function wipe(value) {
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) value.fill(0);
  return undefined;
}

function randomBytes(length) {
  if (!Number.isSafeInteger(length) || length <= 0) throw new RangeError('invalid random byte length');
  return crypto.randomBytes(length);
}

function sha256(value) {
  return crypto.createHash(HASH).update(asBuffer(value)).digest();
}

function hmac(key, value) {
  return crypto.createHmac(HMAC, asBuffer(key, 'HMAC key')).update(asBuffer(value)).digest();
}

function hkdfExtract(salt, ikm) {
  return hmac(asBuffer(salt, 'HKDF salt'), asBuffer(ikm, 'HKDF input'));
}

function hkdfExpand(prk, info, length) {
  if (!Number.isSafeInteger(length) || length < 0 || length > 255 * 32) throw new RangeError('invalid HKDF length');
  const infoBuf = asBuffer(info, 'HKDF info');
  const output = [];
  let previous = Buffer.alloc(0);
  for (let counter = 1; Buffer.concat(output).length < length; counter += 1) {
    previous = hmac(prk, Buffer.concat([previous, infoBuf, Buffer.from([counter])]));
    output.push(previous);
  }
  return Buffer.concat(output).subarray(0, length);
}

function hkdf(salt, ikm, info, length = KEY_LEN) {
  return hkdfExpand(hkdfExtract(salt, ikm), info, length);
}

function encodePart(value) {
  const buf = asBuffer(value);
  if (buf.length > 0xffffffff) throw new RangeError('encoded part is too large');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(buf.length, 0);
  return Buffer.concat([length, buf]);
}

function transcript(...parts) {
  return Buffer.concat([Buffer.from(PROTOCOL, 'utf8'), ...parts.map((part) => encodePart(part))]);
}

function constantTimeEqual(a, b) {
  const left = asBuffer(a);
  const right = asBuffer(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function assertBytes(value, length, name) {
  const buf = asBuffer(value, name);
  if (buf.length !== length) throw new Error(`${name} must be ${length} bytes`);
  return buf;
}

function generateDeviceKeyPair() {
  return crypto.generateKeyPairSync('rsa', {
    modulusLength: RSA_MODULUS_BITS,
    publicExponent: RSA_PUBLIC_EXPONENT,
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'der' },
  });
}

function signDevice(privateKeyDer, message) {
  const key = crypto.createPrivateKey({ key: asBuffer(privateKeyDer), format: 'der', type: 'pkcs8' });
  const signer = crypto.createSign(HASH);
  signer.update(asBuffer(message));
  signer.end();
  return signer.sign({ key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 });
}

function verifyDeviceSignature(publicKeyDer, signature, message) {
  try {
    const key = crypto.createPublicKey({ key: asBuffer(publicKeyDer), format: 'der', type: 'spki' });
    const verifier = crypto.createVerify(HASH);
    verifier.update(asBuffer(message));
    verifier.end();
    return verifier.verify({ key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, asBuffer(signature));
  } catch {
    return false;
  }
}

function generateEphemeralPair() {
  const ecdh = crypto.createECDH(CURVE);
  ecdh.generateKeys();
  return { privateKey: ecdh.getPrivateKey(), publicKey: ecdh.getPublicKey() };
}

function computeECDH(privateKey, publicKey) {
  const ecdh = crypto.createECDH(CURVE);
  ecdh.setPrivateKey(assertBytes(privateKey, 32, 'ECDH private key'));
  return ecdh.computeSecret(asBuffer(publicKey, 'ECDH public key'));
}

function deriveInitialState(sharedSecret, role, transcriptHash) {
  const root = hkdf(Buffer.alloc(32), sharedSecret, transcript(Buffer.from('root'), transcriptHash));
  const aToB = hkdf(root, Buffer.alloc(0), transcript(Buffer.from('chain-a-to-b'), transcriptHash));
  const bToA = hkdf(root, Buffer.alloc(0), transcript(Buffer.from('chain-b-to-a'), transcriptHash));
  const outerAToB = hkdf(root, Buffer.alloc(0), transcript(Buffer.from('outer-a-to-b'), transcriptHash));
  const outerBToA = hkdf(root, Buffer.alloc(0), transcript(Buffer.from('outer-b-to-a'), transcriptHash));
  return {
    root,
    sendChain: role === 'A' ? aToB : bToA,
    receiveChain: role === 'A' ? bToA : aToB,
    sendOuter: role === 'A' ? outerAToB : outerBToA,
    receiveOuter: role === 'A' ? outerBToA : outerAToB,
  };
}

function deriveMessageMaterial(chainKey, messageNumber, suite, direction) {
  const number = Buffer.alloc(8);
  number.writeBigUInt64BE(BigInt(messageNumber));
  const context = transcript(Buffer.from('message'), Buffer.from(direction), Buffer.from(suite), number);
  return {
    messageKey: hkdf(chainKey, Buffer.alloc(0), context, KEY_LEN),
    nextChain: hkdf(chainKey, Buffer.alloc(0), transcript(Buffer.from('next-chain'), Buffer.from(direction), number), KEY_LEN),
    outerKey: hkdf(chainKey, Buffer.alloc(0), transcript(Buffer.from('outer-mac'), Buffer.from(direction), number), KEY_LEN),
  };
}

function encodeHeader(header) {
  return Buffer.from(JSON.stringify(header, (key, value) => (Buffer.isBuffer(value) ? b64(value) : value)));
}

function cloneHeader(header) {
  return {
    version: header.version,
    sessionId: header.sessionId,
    direction: header.direction,
    number: String(header.number),
    suite: header.suite,
    contentType: header.contentType,
  };
}

function createNonce() {
  return randomBytes(NONCE_LEN);
}

function seal(suite, key, nonce, plaintext, aad) {
  const algorithm = suite === SUITE_TEXT ? 'chacha20-poly1305' : 'aes-256-gcm';
  const cipher = crypto.createCipheriv(algorithm, assertBytes(key, KEY_LEN, 'message key'), assertBytes(nonce, NONCE_LEN, 'nonce'), { authTagLength: TAG_LEN });
  cipher.setAAD(asBuffer(aad));
  const ciphertext = Buffer.concat([cipher.update(asBuffer(plaintext)), cipher.final()]);
  return { ciphertext, tag: cipher.getAuthTag() };
}

function open(suite, key, nonce, ciphertext, tag, aad) {
  const algorithm = suite === SUITE_TEXT ? 'chacha20-poly1305' : 'aes-256-gcm';
  const decipher = crypto.createDecipheriv(algorithm, assertBytes(key, KEY_LEN, 'message key'), assertBytes(nonce, NONCE_LEN, 'nonce'), { authTagLength: TAG_LEN });
  decipher.setAAD(asBuffer(aad));
  decipher.setAuthTag(assertBytes(tag, TAG_LEN, 'authentication tag'));
  return Buffer.concat([decipher.update(asBuffer(ciphertext)), decipher.final()]);
}

function createClient(name, options = {}) {
  if (typeof name !== 'string' || name.length === 0) throw new Error('client name is required');
  const keys = generateDeviceKeyPair();
  return {
    name,
    devicePublicKeyDer: keys.publicKey,
    devicePrivateKeyDer: keys.privateKey,
    trustedPeerPublicKeyDer: options.trustedPeerPublicKeyDer ? asBuffer(options.trustedPeerPublicKeyDer) : null,
    session: null,
  };
}

function trustPeer(client, peerPublicKeyDer) {
  if (!client) throw new Error('client is required');
  client.trustedPeerPublicKeyDer = asBuffer(peerPublicKeyDer, 'peer public key');
  return client;
}

function performHandshake(clientA, clientB, options = {}) {
  if (!clientA || !clientB) throw new Error('both clients are required');
  if (clientA === clientB) throw new Error('a client cannot handshake with itself');
  if (!clientA.trustedPeerPublicKeyDer || !clientB.trustedPeerPublicKeyDer) {
    throw new Error('explicit peer public-key trust is required before handshake');
  }
  if (!constantTimeEqual(clientA.trustedPeerPublicKeyDer, clientB.devicePublicKeyDer) || !constantTimeEqual(clientB.trustedPeerPublicKeyDer, clientA.devicePublicKeyDer)) {
    throw new Error('trusted peer public key does not match presented device key');
  }

  const ephA = generateEphemeralPair();
  const ephB = generateEphemeralPair();
  const sessionId = options.sessionId ? asBuffer(options.sessionId, 'sessionId') : randomBytes(16);
  const body = transcript(
    Buffer.from('handshake'),
    sessionId,
    clientA.devicePublicKeyDer,
    clientB.devicePublicKeyDer,
    ephA.publicKey,
    ephB.publicKey,
  );
  const sigA = signDevice(clientA.devicePrivateKeyDer, body);
  const sigB = signDevice(clientB.devicePrivateKeyDer, body);
  if (!verifyDeviceSignature(clientA.devicePublicKeyDer, sigA, body) || !verifyDeviceSignature(clientB.devicePublicKeyDer, sigB, body)) {
    throw new Error('handshake signature self-verification failed');
  }
  // A verifies B's signature with B's trusted key; B verifies A's signature
  // with A's trusted key. The two self-verifications above model those checks
  // in this in-process reference handshake.
  const sharedA = computeECDH(ephA.privateKey, ephB.publicKey);
  const sharedB = computeECDH(ephB.privateKey, ephA.publicKey);
  if (!constantTimeEqual(sharedA, sharedB)) throw new Error('ECDH shared secrets differ');

  const transcriptHash = sha256(body);
  const a = deriveInitialState(sharedA, 'A', transcriptHash);
  const b = deriveInitialState(sharedB, 'B', transcriptHash);
  const common = {
    sessionId: b64(sessionId),
    transcriptHash: b64(transcriptHash),
    peerDevicePublicKeyDer: clientB.devicePublicKeyDer,
    devicePublicKeyDer: clientA.devicePublicKeyDer,
  };
  clientA.session = {
    ...common,
    role: 'A',
    sendChain: a.sendChain,
    receiveChain: a.receiveChain,
    sendOuter: a.sendOuter,
    receiveOuter: a.receiveOuter,
    rootKey: a.root,
    sendNumber: 0n,
    receiveNumber: 0n,
    skipped: new Map(),
    maxSkip: options.maxSkip || MAX_SKIP,
    closed: false,
  };
  clientB.session = {
    ...common,
    role: 'B',
    peerDevicePublicKeyDer: clientA.devicePublicKeyDer,
    devicePublicKeyDer: clientB.devicePublicKeyDer,
    sendChain: b.sendChain,
    receiveChain: b.receiveChain,
    sendOuter: b.sendOuter,
    receiveOuter: b.receiveOuter,
    rootKey: b.root,
    sendNumber: 0n,
    receiveNumber: 0n,
    skipped: new Map(),
    maxSkip: options.maxSkip || MAX_SKIP,
    closed: false,
  };
  return { sessionId, transcriptHash, sharedSecret: sharedA };
}

function assertSession(session) {
  if (!session || session.closed) throw new Error('session is closed or missing');
}

function buildPacket(session, plaintext, options = {}) {
  assertSession(session);
  const isFile = options.isFile === true;
  const suite = options.suite || (isFile ? SUITE_FILE : SUITE_TEXT);
  if (suite !== SUITE_TEXT && suite !== SUITE_FILE) throw new Error('unsupported cipher suite');
  if (isFile !== (suite === SUITE_FILE)) throw new Error('suite/content type mismatch');
  const number = session.sendNumber;
  if (number > MAX_MESSAGE_NUMBER) throw new Error('message number exhausted; rotate session');
  const direction = session.role === 'A' ? 'A->B' : 'B->A';
  const material = deriveMessageMaterial(session.sendChain, number, suite, direction);
  const header = {
    version: PROTOCOL,
    sessionId: session.sessionId,
    direction,
    number: String(number),
    suite,
    contentType: options.contentType || (isFile ? 'application/octet-stream' : 'text/plain; charset=utf-8'),
  };
  const aad = encodeHeader(header);
  const nonce = createNonce();
  const sealed = seal(suite, material.messageKey, nonce, plaintext, aad);
  const outer = hmac(material.outerKey, Buffer.concat([aad, nonce, sealed.ciphertext, sealed.tag]));
  session.sendChain = material.nextChain;
  session.sendNumber += 1n;
  wipe(material.messageKey);
  wipe(material.outerKey);
  return {
    header,
    nonce,
    ciphertext: sealed.ciphertext,
    tag: sealed.tag,
    outerMac: outer,
  };
}

function parseNumber(value) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) throw new Error('invalid message number');
  const number = BigInt(value);
  if (number > MAX_MESSAGE_NUMBER) throw new Error('message number exceeds safe range');
  return number;
}

function deriveReceiveCandidate(session, targetNumber, suite, direction) {
  if (targetNumber < session.receiveNumber) {
    const key = session.skipped.get(targetNumber.toString());
    if (!key) throw new Error('replay or expired skipped message');
    return { ...key, fromSkipped: true };
  }
  const distance = targetNumber - session.receiveNumber;
  if (distance > BigInt(session.maxSkip)) throw new Error('message gap exceeds skip limit');
  let chain = Buffer.from(session.receiveChain);
  const skipped = [];
  for (let number = session.receiveNumber; number < targetNumber; number += 1n) {
    const material = deriveMessageMaterial(chain, number, suite, direction);
    skipped.push({ number, messageKey: material.messageKey, outerKey: material.outerKey });
    wipe(chain);
    chain = material.nextChain;
  }
  const target = deriveMessageMaterial(chain, targetNumber, suite, direction);
  return { ...target, skipped, candidateReceiveChain: target.nextChain, fromSkipped: false };
}

function decryptPacket(session, packet) {
  assertSession(session);
  if (!packet || !packet.header) throw new Error('packet is required');
  const header = packet.header;
  if (header.version !== PROTOCOL || header.sessionId !== session.sessionId) throw new Error('packet session/version mismatch');
  const expectedDirection = session.role === 'A' ? 'B->A' : 'A->B';
  if (header.direction !== expectedDirection) throw new Error('packet direction mismatch');
  const number = parseNumber(header.number);
  const suite = header.suite;
  if (suite !== SUITE_TEXT && suite !== SUITE_FILE) throw new Error('unsupported packet suite');
  const aad = encodeHeader(cloneHeader(header));
  const nonce = assertBytes(packet.nonce, NONCE_LEN, 'packet nonce');
  const ciphertext = asBuffer(packet.ciphertext, 'packet ciphertext');
  const tag = assertBytes(packet.tag, TAG_LEN, 'packet tag');
  const outerMac = assertBytes(packet.outerMac, 32, 'packet outer MAC');
  const candidate = deriveReceiveCandidate(session, number, suite, expectedDirection);
  let material;
  if (candidate.fromSkipped) {
    material = { messageKey: candidate.messageKey, outerKey: candidate.outerKey };
  } else {
    material = { messageKey: candidate.messageKey, outerKey: candidate.outerKey };
  }
  const expectedMac = hmac(material.outerKey, Buffer.concat([aad, nonce, ciphertext, tag]));
  if (!constantTimeEqual(expectedMac, outerMac)) throw new Error('outer packet authentication failed');

  let plaintext;
  try {
    plaintext = open(suite, material.messageKey, nonce, ciphertext, tag, aad);
  } catch (error) {
    throw new Error(`AEAD authentication failed: ${error.message}`);
  }

  if (candidate.fromSkipped) {
    session.skipped.delete(number.toString());
  } else {
    for (const skipped of candidate.skipped) {
      if (session.skipped.size >= session.maxSkip) throw new Error('skipped-key limit exceeded');
      session.skipped.set(skipped.number.toString(), { messageKey: skipped.messageKey, outerKey: skipped.outerKey });
    }
    wipe(session.receiveChain);
    session.receiveChain = candidate.candidateReceiveChain;
    session.receiveNumber = number + 1n;
  }
  wipe(material.messageKey);
  wipe(material.outerKey);
  return { plaintext, messageNumber: number, isFile: suite === SUITE_FILE, suite };
}

function rotateDHRatchetPairV1(clientSender, clientReceiver) {
  const sender = clientSender && clientSender.session;
  const receiver = clientReceiver && clientReceiver.session;
  assertSession(sender);
  assertSession(receiver);
  if (sender.role === receiver.role) throw new Error('ratchet peers must have opposite roles');
  if (sender.sessionId !== receiver.sessionId) throw new Error('ratchet session mismatch');
  if (!sender.dhPrivate) {
    sender.dhPrivate = generateEphemeralPair();
    receiver.dhPrivate = generateEphemeralPair();
  }
  const senderPair = generateEphemeralPair();
  const receiverPair = generateEphemeralPair();
  const dh = computeECDH(senderPair.privateKey, receiverPair.publicKey);
  const newRoot = hkdf(sender.rootKey, dh, transcript(Buffer.from('dh-ratchet'), Buffer.from(sender.sessionId)), KEY_LEN);
  const senderSend = hkdf(newRoot, Buffer.from(sender.role === 'A' ? 'A->B' : 'B->A'), Buffer.from('new-chain'), KEY_LEN);
  const senderReceive = hkdf(newRoot, Buffer.from(sender.role === 'A' ? 'B->A' : 'A->B'), Buffer.from('new-chain'), KEY_LEN);
  const senderOuter = hkdf(newRoot, Buffer.from(sender.role === 'A' ? 'A->B' : 'B->A'), Buffer.from('new-outer'), KEY_LEN);
  const senderReceiveOuter = hkdf(newRoot, Buffer.from(sender.role === 'A' ? 'B->A' : 'A->B'), Buffer.from('new-outer'), KEY_LEN);
  const receiverRoot = hkdf(receiver.rootKey, computeECDH(receiverPair.privateKey, senderPair.publicKey), transcript(Buffer.from('dh-ratchet'), Buffer.from(receiver.sessionId)), KEY_LEN);
  if (!constantTimeEqual(newRoot, receiverRoot)) throw new Error('DH ratchet root mismatch');
  sender.rootKey = newRoot;
  receiver.rootKey = receiverRoot;
  sender.sendChain = senderSend;
  sender.receiveChain = senderReceive;
  sender.sendOuter = senderOuter;
  sender.receiveOuter = senderReceiveOuter;
  receiver.sendChain = hkdf(receiverRoot, Buffer.from(receiver.role === 'A' ? 'A->B' : 'B->A'), Buffer.from('new-chain'), KEY_LEN);
  receiver.receiveChain = hkdf(receiverRoot, Buffer.from(receiver.role === 'A' ? 'B->A' : 'A->B'), Buffer.from('new-chain'), KEY_LEN);
  receiver.sendOuter = hkdf(receiverRoot, Buffer.from(receiver.role === 'A' ? 'A->B' : 'B->A'), Buffer.from('new-outer'), KEY_LEN);
  receiver.receiveOuter = hkdf(receiverRoot, Buffer.from(receiver.role === 'A' ? 'B->A' : 'A->B'), Buffer.from('new-outer'), KEY_LEN);
  sender.sendNumber = 0n;
  sender.receiveNumber = 0n;
  receiver.sendNumber = 0n;
  receiver.receiveNumber = 0n;
  for (const s of [sender, receiver]) {
    for (const entry of s.skipped.values()) {
      wipe(entry.messageKey);
      wipe(entry.outerKey);
    }
    s.skipped.clear();
  }
  return { rootKey: Buffer.from(newRoot), senderPublicKey: senderPair.publicKey, receiverPublicKey: receiverPair.publicKey };
}

function closeSession(session) {
  if (!session) return;
  for (const key of ['sendChain', 'receiveChain', 'sendOuter', 'receiveOuter', 'rootKey']) wipe(session[key]);
  for (const entry of session.skipped.values()) {
    wipe(entry.messageKey);
    wipe(entry.outerKey);
  }
  session.skipped.clear();
  session.closed = true;
}

function assertThrows(fn, pattern) {
  let thrown = false;
  try { fn(); } catch (error) {
    thrown = true;
    if (pattern && !pattern.test(String(error.message))) throw error;
  }
  if (!thrown) throw new Error('expected function to throw');
}

function runSelfTest({ stress = 5000 } = {}) {
  const alice = createClient('alice');
  const bob = createClient('bob');
  trustPeer(alice, bob.devicePublicKeyDer);
  trustPeer(bob, alice.devicePublicKeyDer);
  const handshake = performHandshake(alice, bob, { sessionId: 'nullstate-self-test' });
  if (!alice.session || !bob.session) throw new Error('sessions were not created');

  const text = buildPacket(alice.session, 'hello from alice');
  const opened = decryptPacket(bob.session, text);
  if (opened.plaintext.toString() !== 'hello from alice') throw new Error('text round-trip failed');

  const file = randomBytes(128 * 1024);
  const filePacket = buildPacket(bob.session, file, { isFile: true, contentType: 'application/octet-stream' });
  const openedFile = decryptPacket(alice.session, filePacket);
  if (!openedFile.plaintext.equals(file)) throw new Error('file round-trip failed');

  const reordered = [
    buildPacket(alice.session, 'ordered-1'),
    buildPacket(alice.session, 'ordered-2'),
    buildPacket(alice.session, 'ordered-3'),
  ];
  const order3 = decryptPacket(bob.session, reordered[2]);
  const order1 = decryptPacket(bob.session, reordered[0]);
  const order2 = decryptPacket(bob.session, reordered[1]);
  if (order3.plaintext.toString() !== 'ordered-3' || order1.plaintext.toString() !== 'ordered-1' || order2.plaintext.toString() !== 'ordered-2') throw new Error('out-of-order delivery failed');
  assertThrows(() => decryptPacket(bob.session, reordered[0]), /replay|expired/i);

  const tampered = buildPacket(alice.session, 'tamper test');
  tampered.ciphertext[0] ^= 1;
  assertThrows(() => decryptPacket(bob.session, tampered), /authentication/i);
  const validAfterFailure = buildPacket(alice.session, 'state survived failed packet');
  if (decryptPacket(bob.session, validAfterFailure).plaintext.toString() !== 'state survived failed packet') throw new Error('failed packet mutated receive state');

  const forged = buildPacket(alice.session, 'forged metadata');
  forged.header.contentType = 'application/json';
  assertThrows(() => decryptPacket(bob.session, forged), /authentication/i);

  const rotated = rotateDHRatchetPairV1(alice, bob);
  if (!rotated.rootKey.equals(alice.session.rootKey) || !rotated.rootKey.equals(bob.session.rootKey)) throw new Error('DH ratchet mismatch');
  const afterRotation = buildPacket(alice.session, 'after dh ratchet');
  if (decryptPacket(bob.session, afterRotation).plaintext.toString() !== 'after dh ratchet') throw new Error('post-ratchet round-trip failed');

  const oldAliceKey = alice.devicePublicKeyDer;
  const attacker = createClient('attacker');
  trustPeer(attacker, bob.devicePublicKeyDer);
  assertThrows(() => performHandshake(attacker, bob), /trusted peer|signature/i);
  if (!constantTimeEqual(bob.trustedPeerPublicKeyDer, oldAliceKey)) throw new Error('negative trust test changed peer trust');

  const start = process.hrtime.bigint();
  let stressCount = 0;
  for (let i = 0; i < stress; i += 1) {
    const sender = i % 2 === 0 ? alice : bob;
    const receiver = i % 2 === 0 ? bob : alice;
    const packet = buildPacket(sender.session, `stress-${i}`);
    const result = decryptPacket(receiver.session, packet);
    if (result.plaintext.toString() !== `stress-${i}`) throw new Error(`stress round-trip failed at ${i}`);
    stressCount += 1;
  }
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;

  closeSession(alice.session);
  closeSession(bob.session);
  assertThrows(() => buildPacket(alice.session, 'closed'), /closed/i);
  return {
    ok: true,
    protocol: PROTOCOL,
    handshakeSecretBytes: handshake.sharedSecret.length,
    stressPackets: stressCount,
    stressElapsedMs: Math.round(elapsedMs * 100) / 100,
    notes: [
      'AEAD tags protect ciphertext and authenticated metadata.',
      'Outer HMAC is derived independently per message and does not replace replay counters.',
      'Memory wiping is best-effort because JavaScript garbage collection is not controllable.',
      'Production deployment still requires an independent cryptographic review.',
    ],
  };
}

module.exports = {
  PROTOCOL,
  CURVE,
  SIGNATURE_ALGORITHM,
  RSA_MODULUS_BITS,
  SUITE_TEXT,
  SUITE_FILE,
  MAX_SKIP,
  randomBytes,
  sha256,
  hkdf,
  hkdfExtract,
  hkdfExpand,
  wipe,
  generateDeviceKeyPair,
  signDevice,
  verifyDeviceSignature,
  generateEphemeralPair,
  createClient,
  trustPeer,
  performHandshake,
  buildPacket,
  decryptPacket,
  rotateDHRatchetPair: rotateDHRatchetPairV1,
  closeSession,
  runSelfTest,
};

if (require.main === module) {
  const stress = process.env.NULLSTATE_STRESS ? Number(process.env.NULLSTATE_STRESS) : 5000;
  if (!Number.isSafeInteger(stress) || stress < 1 || stress > 100000) throw new Error('NULLSTATE_STRESS must be an integer from 1 to 100000');
  console.log(JSON.stringify(runSelfTest({ stress }), null, 2));
}
