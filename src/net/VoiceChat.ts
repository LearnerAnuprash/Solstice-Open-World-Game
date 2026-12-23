import type { RtcSignal } from '../../shared/protocol.js';
import { LIMITS } from '../../shared/protocol.js';
import { keepSounding, reopenOutputs } from '../core/AudioOutput.js';

/**
 * listen: hear others without a microphone (the default online) · push: talk while V is
 * held · open: always talking · off: no voice at all.
 */
export type VoiceMode = 'listen' | 'push' | 'open' | 'off';

interface Peer {
  connection: RTCPeerConnection;
  /** The one audio line each way; the microphone goes in when there is one. */
  transceiver: RTCRtpTransceiver | null;
  /** Chrome only feeds remote WebRTC audio into Web Audio while an element plays it. */
  element: HTMLAudioElement;
  source: MediaStreamAudioSourceNode | null;
  panner: PannerNode;
  gain: GainNode;
  analyser: AnalyserNode;
  pending: RTCIceCandidateInit[];
  level: number;
}

/** How long after a link fails it is made again (ms). */
const REDIAL = 2000;

/**
 * Voice: a WebRTC audio link to every player the server pairs us with, which is the crew
 * wherever they are and anyone else nearby. A microphone is only needed to talk. Voices
 * come from where their speaker is. A crewmate is heard in full at any distance; other
 * voices fade out, reaching silence before the server drops the link, so strangers far
 * away are never heard.
 */
export class VoiceChat {
  mode: VoiceMode = 'off';
  /** Push-to-talk key held. */
  talking = false;
  muted = new Set<string>();
  ice: RTCIceServer[] = [];
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private release: (() => void) | null = null;
  private readonly peers = new Map<string, Peer>();
  /** Everyone the server has us paired with, linked or not. */
  private paired = new Set<string>();
  private localAnalyser: AnalyserNode | null = null;
  private readonly buffer = new Uint8Array(256);
  localLevel = 0;
  private readonly send: (to: string, data: RtcSignal) => void;
  private readonly selfId: () => string;
  constructor(send: (to: string, data: RtcSignal) => void, selfId: () => string) {
    this.send = send;
    this.selfId = selfId;
  }
  /** In voice at all: hearing others, and talking if there is a microphone. */
  get active() {
    return this.mode !== 'off' && !!this.context;
  }
  get microphone() {
    return !!this.stream;
  }
  /** Hear the crew and players nearby. Call from a click or key press so the browser allows audio. */
  listen() {
    if (this.mode === 'off') this.mode = 'listen';
    if (!this.context) {
      this.context = new AudioContext();
      this.release = keepSounding(this.context);
    }
    void this.context.resume().catch(() => undefined);
    return true;
  }
  /** Choose a mode. Talking asks for the microphone; false when refused or missing. */
  async setMode(mode: VoiceMode) {
    if (mode === 'off') {
      this.disable();
      return true;
    }
    this.listen();
    if (mode === 'listen') {
      this.mode = 'listen';
      this.dropMicrophone();
      return true;
    }
    const opened = !this.stream;
    if (!this.stream) {
      if (!navigator.mediaDevices?.getUserMedia) return false;
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
      } catch {
        return false;
      }
      const source = this.context!.createMediaStreamSource(this.stream);
      this.localAnalyser = this.context!.createAnalyser();
      this.localAnalyser.fftSize = 256;
      source.connect(this.localAnalyser);
      // Peers already connected start hearing us without a new handshake.
      const track = this.stream.getAudioTracks()[0] ?? null;
      for (const peer of this.peers.values())
        void peer.transceiver?.sender.replaceTrack(track).catch(() => undefined);
    }
    this.mode = mode;
    this.applyMic();
    if (opened) reopenOutputs();
    return true;
  }
  private dropMicrophone() {
    const closed = !!this.stream;
    for (const peer of this.peers.values())
      void peer.transceiver?.sender.replaceTrack(null).catch(() => undefined);
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.localAnalyser = null;
    this.localLevel = 0;
    if (closed) reopenOutputs();
  }
  disable() {
    this.mode = 'off';
    this.paired.clear();
    for (const id of [...this.peers.keys()]) this.close(id);
    this.dropMicrophone();
    this.release?.();
    this.release = null;
    void this.context?.close();
    this.context = null;
  }
  setTalking(on: boolean) {
    this.talking = on;
    this.applyMic();
  }
  private applyMic() {
    const live = this.mode === 'open' || (this.mode === 'push' && this.talking);
    this.stream?.getAudioTracks().forEach((track) => (track.enabled = live));
  }
  /** The server's list of players to talk to: the crew, and those close enough. */
  setPeers(ids: string[]) {
    if (!this.active) return;
    this.paired = new Set(ids);
    for (const id of [...this.peers.keys()]) if (!ids.includes(id)) this.close(id);
    // One side calls: the lower id. The other waits for its offer.
    for (const id of ids) if (!this.peers.has(id) && this.selfId() < id) void this.call(id);
  }
  private create(id: string): Peer {
    const context = this.context!;
    const connection = new RTCPeerConnection({ iceServers: this.ice });
    const panner = new PannerNode(context, {
      panningModel: 'HRTF',
      distanceModel: 'linear',
      refDistance: 4,
      maxDistance: LIMITS.voiceRange,
      rolloffFactor: 1,
    });
    const gain = context.createGain();
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    panner.connect(gain).connect(context.destination);
    const element = new Audio();
    element.muted = true;
    const peer: Peer = {
      connection,
      transceiver: null,
      element,
      source: null,
      panner,
      gain,
      analyser,
      pending: [],
      level: 0,
    };
    connection.ontrack = (event) => {
      if (peer.source) return;
      const stream = event.streams[0] ?? new MediaStream([event.track]);
      element.srcObject = stream;
      void element.play().catch(() => undefined);
      peer.source = context.createMediaStreamSource(stream);
      peer.source.connect(panner);
      peer.source.connect(analyser);
    };
    connection.onicecandidate = (event) => {
      if (event.candidate)
        this.send(id, {
          kind: 'ice',
          candidate: event.candidate.candidate,
          mid: event.candidate.sdpMid,
          index: event.candidate.sdpMLineIndex,
        });
    };
    connection.onconnectionstatechange = () => {
      if (connection.connectionState !== 'failed' || this.peers.get(id) !== peer) return;
      this.close(id);
      // The pair may last as long as the crew does, so the caller dials again.
      if (this.selfId() < id)
        setTimeout(() => {
          if (this.active && this.paired.has(id) && !this.peers.has(id)) void this.call(id);
        }, REDIAL);
    };
    this.peers.set(id, peer);
    return peer;
  }
  /** Send our microphone (or nothing yet) both ways on the peer's single audio line. */
  private attach(peer: Peer, transceiver: RTCRtpTransceiver) {
    peer.transceiver = transceiver;
    transceiver.direction = 'sendrecv';
    const track = this.stream?.getAudioTracks()[0] ?? null;
    if (track) void transceiver.sender.replaceTrack(track).catch(() => undefined);
  }
  private async call(id: string) {
    const peer = this.create(id);
    this.attach(peer, peer.connection.addTransceiver('audio', { direction: 'sendrecv' }));
    const offer = await peer.connection.createOffer();
    await peer.connection.setLocalDescription(offer);
    this.send(id, { kind: 'offer', sdp: offer.sdp ?? '' });
  }
  async signal(from: string, data: RtcSignal) {
    if (!this.active) return;
    try {
      if (data.kind === 'offer') {
        this.close(from);
        const peer = this.create(from);
        await peer.connection.setRemoteDescription({ type: 'offer', sdp: data.sdp });
        const transceiver = peer.connection.getTransceivers().find((t) => t.receiver.track);
        if (transceiver) this.attach(peer, transceiver);
        await this.flush(peer);
        const answer = await peer.connection.createAnswer();
        await peer.connection.setLocalDescription(answer);
        this.send(from, { kind: 'answer', sdp: answer.sdp ?? '' });
      } else if (data.kind === 'answer') {
        const peer = this.peers.get(from);
        if (!peer || peer.connection.signalingState !== 'have-local-offer') return;
        await peer.connection.setRemoteDescription({ type: 'answer', sdp: data.sdp });
        await this.flush(peer);
      } else if (data.kind === 'ice') {
        const peer = this.peers.get(from);
        if (!peer) return;
        const candidate = {
          candidate: data.candidate,
          sdpMid: data.mid,
          sdpMLineIndex: data.index,
        };
        if (peer.connection.remoteDescription) await peer.connection.addIceCandidate(candidate);
        else peer.pending.push(candidate);
      }
    } catch {
      this.close(from);
    }
  }
  private async flush(peer: Peer) {
    for (const candidate of peer.pending.splice(0))
      await peer.connection.addIceCandidate(candidate);
  }
  private close(id: string) {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.peers.delete(id);
    peer.connection.close();
    peer.source?.disconnect();
    peer.panner.disconnect();
    peer.gain.disconnect();
    peer.element.srcObject = null;
  }
  /**
   * Position every voice relative to the listener (the camera) and measure who speaks.
   * `isCrew` says whose voice distance does not weaken.
   */
  update(
    listener: { x: number; y: number; z: number; forward: { x: number; y: number; z: number } },
    positionOf: (id: string) => { x: number; y: number; z: number } | null,
    isCrew: (id: string) => boolean,
  ) {
    const context = this.context;
    if (!context) return;
    const l = context.listener;
    const t = context.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(listener.x, t, 0.05);
      l.positionY.setTargetAtTime(listener.y, t, 0.05);
      l.positionZ.setTargetAtTime(listener.z, t, 0.05);
      l.forwardX.setTargetAtTime(listener.forward.x, t, 0.05);
      l.forwardY.setTargetAtTime(listener.forward.y, t, 0.05);
      l.forwardZ.setTargetAtTime(listener.forward.z, t, 0.05);
    }
    for (const [id, peer] of this.peers) {
      const at = positionOf(id),
        crew = isCrew(id);
      const rolloff = crew ? 0 : 1;
      if (peer.panner.rolloffFactor !== rolloff) peer.panner.rolloffFactor = rolloff;
      if (at) {
        peer.panner.positionX.setTargetAtTime(at.x, t, 0.05);
        peer.panner.positionY.setTargetAtTime(at.y + 1.6, t, 0.05);
        peer.panner.positionZ.setTargetAtTime(at.z, t, 0.05);
      }
      peer.gain.gain.setTargetAtTime(this.muted.has(id) || (!at && !crew) ? 0 : 1, t, 0.05);
      peer.level = this.measure(peer.analyser);
    }
    this.localLevel =
      this.localAnalyser && this.stream?.getAudioTracks()[0]?.enabled
        ? this.measure(this.localAnalyser)
        : 0;
  }
  private measure(analyser: AnalyserNode) {
    analyser.getByteTimeDomainData(this.buffer);
    let sum = 0;
    for (const v of this.buffer) sum += (v - 128) * (v - 128);
    return Math.sqrt(sum / this.buffer.length) / 128;
  }
  speaking(id: string) {
    return (this.peers.get(id)?.level ?? 0) > 0.04;
  }
  connected(id: string) {
    return this.peers.get(id)?.connection.connectionState === 'connected';
  }
  /** For diagnostics: each peer's connection state and loudness. */
  get links() {
    return [...this.peers].map(([id, peer]) => ({
      id,
      state: peer.connection.connectionState,
      level: Math.round(peer.level * 1000) / 1000,
    }));
  }
}
