import type { RtcSignal } from '../../shared/protocol.js';
import { LIMITS } from '../../shared/protocol.js';

export type VoiceMode = 'push' | 'open' | 'off';

interface Peer {
  connection: RTCPeerConnection;
  /** Chrome only feeds remote WebRTC audio into Web Audio while an element plays it. */
  element: HTMLAudioElement;
  source: MediaStreamAudioSourceNode | null;
  panner: PannerNode;
  gain: GainNode;
  analyser: AnalyserNode;
  pending: RTCIceCandidateInit[];
  level: number;
}

/**
 * Proximity voice: a WebRTC audio link to every nearby player the server pairs us with.
 * Voices are positioned in 3D and fade out with distance, reaching silence before the
 * server drops the link, so players far away are never heard.
 */
export class VoiceChat {
  mode: VoiceMode = 'off';
  /** Push-to-talk key held. */
  talking = false;
  muted = new Set<string>();
  ice: RTCIceServer[] = [];
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private readonly peers = new Map<string, Peer>();
  private localAnalyser: AnalyserNode | null = null;
  private readonly buffer = new Uint8Array(256);
  localLevel = 0;
  private readonly send: (to: string, data: RtcSignal) => void;
  private readonly selfId: () => string;
  constructor(send: (to: string, data: RtcSignal) => void, selfId: () => string) {
    this.send = send;
    this.selfId = selfId;
  }
  get active() {
    return this.mode !== 'off' && !!this.stream;
  }
  /** Ask for the microphone. Resolves false when the player refuses or has none. */
  async enable(mode: Exclude<VoiceMode, 'off'>) {
    this.mode = mode;
    if (!this.stream) {
      if (!navigator.mediaDevices?.getUserMedia) return false;
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
      } catch {
        this.mode = 'off';
        return false;
      }
      this.context = new AudioContext();
      const source = this.context.createMediaStreamSource(this.stream);
      this.localAnalyser = this.context.createAnalyser();
      this.localAnalyser.fftSize = 256;
      source.connect(this.localAnalyser);
    }
    void this.context?.resume();
    this.applyMic();
    return true;
  }
  disable() {
    this.mode = 'off';
    for (const id of [...this.peers.keys()]) this.close(id);
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    void this.context?.close();
    this.context = null;
    this.localAnalyser = null;
  }
  setTalking(on: boolean) {
    this.talking = on;
    this.applyMic();
  }
  private applyMic() {
    const live = this.mode === 'open' || (this.mode === 'push' && this.talking);
    this.stream?.getAudioTracks().forEach((track) => (track.enabled = live));
  }
  /** The server's list of players close enough to talk to. */
  setPeers(ids: string[]) {
    if (!this.active) return;
    for (const id of [...this.peers.keys()]) if (!ids.includes(id)) this.close(id);
    for (const id of ids) if (!this.peers.has(id) && this.selfId() < id) void this.call(id);
  }
  private create(id: string): Peer {
    const context = this.context!;
    const connection = new RTCPeerConnection({ iceServers: this.ice });
    for (const track of this.stream!.getTracks()) connection.addTrack(track, this.stream!);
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
      element,
      source: null,
      panner,
      gain,
      analyser,
      pending: [],
      level: 0,
    };
    connection.ontrack = (event) => {
      const [stream] = event.streams;
      if (!stream || peer.source) return;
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
      if (connection.connectionState === 'failed') this.close(id);
    };
    this.peers.set(id, peer);
    return peer;
  }
  private async call(id: string) {
    const peer = this.create(id);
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
  /** Position every voice relative to the listener (the camera) and measure who speaks. */
  update(
    listener: { x: number; y: number; z: number; forward: { x: number; y: number; z: number } },
    positionOf: (id: string) => { x: number; y: number; z: number } | null,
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
      const at = positionOf(id);
      if (at) {
        peer.panner.positionX.setTargetAtTime(at.x, t, 0.05);
        peer.panner.positionY.setTargetAtTime(at.y + 1.6, t, 0.05);
        peer.panner.positionZ.setTargetAtTime(at.z, t, 0.05);
      }
      peer.gain.gain.setTargetAtTime(this.muted.has(id) || !at ? 0 : 1, t, 0.05);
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
}
