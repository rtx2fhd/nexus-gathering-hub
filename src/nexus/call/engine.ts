import { tr } from "@/nexus/lib/i18n";
import { supabase } from "@/integrations/supabase/client";
import type { Json, Tables } from "@/integrations/supabase/types";
import type { IceServer } from "@/lib/ice.functions";

export type SignalRow = Tables<"call_signals">;
type PartRow = Tables<"call_participants">;

type Peer = {
  id: string;
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  remoteSid: string | null;
  pendingCandidates: RTCIceCandidateInit[];
  streams: Map<string, MediaStream>;
  senders: Map<string, RTCRtpSender>;
  sendChain: Promise<void>;
  recvChain: Promise<void>;
};

export type PeerView = {
  id: string;
  state: RTCPeerConnectionState;
  main: MediaStream | null;
  screen: MediaStream | null;
  muted: boolean;
  camera: boolean;
  sharing: boolean;
};
export type CallSnapshot = {
  room: string;
  status: "joining" | "ringing" | "active";
  muted: boolean;
  deaf: boolean;
  camera: boolean;
  sharing: boolean;
  local: MediaStream | null;
  screen: MediaStream | null;
  peers: PeerView[];
};

export type MicSettings = {
  noiseSuppression: boolean;
  echoCancellation: boolean;
  autoGainControl: boolean;
  voiceIsolation: boolean;
};

export class CallError extends Error {}

/** Turns a browser media failure into a message the user can act on. */
export function mediaErrorMessage(e: unknown, what: "mic" | "camera" | "screen"): string {
  const name = e instanceof DOMException || e instanceof Error ? e.name : "";
  const thing = what === "mic" ? tr("المايك") : what === "camera" ? tr("الكاميرا") : tr("مشاركة الشاشة");
  if (name === "NotAllowedError" || name === "SecurityError")
    return what === "screen"
      ? tr("لم تبدأ مشاركة الشاشة: تم إلغاؤها أو رفض الإذن.")
      : tr("تم رفض إذن {thing}. اسمح به من إعدادات الموقع في المتصفح ثم حاول مجددًا.", { thing });
  if (name === "NotFoundError" || name === "OverconstrainedError") return tr("لم نعثر على {thing} في هذا الجهاز.", { thing });
  if (name === "NotReadableError" || name === "AbortError") return tr("{thing} مستخدم من تطبيق آخر أو تعذر تشغيله.", { thing });
  return tr("تعذر تشغيل {thing}.", { thing });
}

type Options = {
  room: string;
  me: string;
  iceServers: IceServer[];
  ringing: boolean;
  micSettings?: MicSettings;
  /** One-to-one rooms end when the other person leaves. */
  endWhenAlone: boolean;
  onNotice: (text: string) => void;
  onEnded: (reason?: string) => void;
};

export class CallEngine {
  readonly room: string;
  private readonly me: string;
  private readonly sid = crypto.randomUUID();
  private peers = new Map<string, Peer>();
  private participants = new Map<string, PartRow>();
  private local: MediaStream | null = null;
  private screen: MediaStream | null = null;
  private status: CallSnapshot["status"] = "joining";
  private muted = false;
  private deaf = false;
  private camera = false;
  private sharing = false;
  private sharePending = false;
  private ended = false;
  private channel: ReturnType<typeof supabase.channel> | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<(s: CallSnapshot) => void>();
  private micSettings: MicSettings;
  private monitorContext: AudioContext | null = null;
  private monitorSource: MediaStreamAudioSourceNode | null = null;
  private monitorGain: GainNode | null = null;
  private monitoring = false;

  constructor(private readonly opts: Options) {
    this.room = opts.room;
    this.me = opts.me;
    this.micSettings = opts.micSettings ?? {
      noiseSuppression: true,
      echoCancellation: true,
      autoGainControl: true,
      voiceIsolation: true,
    };
  }

  /** True while an outgoing private call has not been answered yet. */
  get isRinging() {
    return this.opts.ringing && this.status !== "active";
  }

  subscribe(listener: (s: CallSnapshot) => void) {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit = () => {
    if (this.ended) return;
    const snap = this.snapshot();
    this.listeners.forEach((l) => l(snap));
  };

  snapshot(): CallSnapshot {
    const peers: PeerView[] = [];
    for (const peer of this.peers.values()) {
      const part = this.participants.get(peer.id);
      const live = [...peer.streams.values()].filter((s) => s.getTracks().some((t) => t.readyState === "live"));
      const screen = (part?.screen_stream_id && live.find((s) => s.id === part.screen_stream_id)) || null;
      const main = live.find((s) => s !== screen) ?? null;
      peers.push({
        id: peer.id,
        state: peer.pc.connectionState,
        main,
        screen: part?.sharing ? screen : null,
        muted: part?.muted ?? false,
        camera: part?.camera ?? false,
        sharing: part?.sharing ?? false,
      });
    }
    return {
      room: this.room,
      status: this.status,
      muted: this.muted,
      deaf: this.deaf,
      camera: this.camera,
      sharing: this.sharing,
      local: this.local,
      screen: this.screen,
      peers,
    };
  }

  async join(video: boolean) {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia)
      throw new CallError(tr("هذا المتصفح لا يدعم المكالمات، أو أن الصفحة ليست عبر اتصال آمن (HTTPS)."));
    const audio: MediaTrackConstraints = {
      echoCancellation: this.micSettings.echoCancellation,
      noiseSuppression: this.micSettings.noiseSuppression,
      autoGainControl: this.micSettings.autoGainControl,
      ...(this.micSettings.voiceIsolation ? { advanced: [{ voiceIsolation: true } as MediaTrackConstraintSet] } : {}),
    };
    try {
      this.local = await navigator.mediaDevices.getUserMedia({ audio, video });
    } catch (e) {
      const basicAudio = { echoCancellation: this.micSettings.echoCancellation, noiseSuppression: this.micSettings.noiseSuppression, autoGainControl: this.micSettings.autoGainControl };
      try {
        this.local = await navigator.mediaDevices.getUserMedia({ audio: basicAudio, video });
      } catch (basicError) {
      if (!video) throw new CallError(mediaErrorMessage(e, "mic"));
      try {
        this.local = await navigator.mediaDevices.getUserMedia({ audio: basicAudio, video: false });
        this.opts.onNotice(mediaErrorMessage(e, "camera") + tr(" تم الدخول بالصوت فقط."));
      } catch (e2) {
        throw new CallError(mediaErrorMessage(e2, "mic"));
      }
      }
    }
    if (this.ended) {
      this.local.getTracks().forEach((t) => t.stop());
      return;
    }
    this.camera = this.local.getVideoTracks().length > 0;

    const { error } = await supabase.from("call_participants").upsert(
      {
        room_id: this.room,
        user_id: this.me,
        active: true,
        muted: false,
        camera: this.camera,
        sharing: false,
        screen_stream_id: null,
      },
      { onConflict: "room_id,user_id" },
    );
    if (error) throw new CallError(tr("تعذر الانضمام للمكالمة: ليست لديك صلاحية دخول هذه الغرفة."));
    if (this.ended) {
      await this.updateRow({ active: false });
      return;
    }

    await new Promise<void>((resolve) => {
      const timeout = setTimeout(resolve, 5000);
      this.channel = supabase
        .channel(`call-${this.room}-${this.sid}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "call_participants", filter: `room_id=eq.${this.room}` },
          (payload) => {
            if (payload.eventType !== "DELETE") this.onParticipant(payload.new as PartRow);
          },
        )
        .subscribe((state) => {
          if (state === "SUBSCRIBED") {
            clearTimeout(timeout);
            resolve();
          }
        });
    });
    if (this.ended) return;

    const { data: mine } = await supabase
      .from("call_participants")
      .select("last_seen")
      .eq("room_id", this.room)
      .eq("user_id", this.me)
      .maybeSingle();
    const { data: others } = await supabase
      .from("call_participants")
      .select("*")
      .eq("room_id", this.room)
      .eq("active", true)
      .neq("user_id", this.me);
    if (this.ended) return;
    const now = mine ? Date.parse(mine.last_seen) : Date.now();
    this.status = this.opts.ringing ? "ringing" : "active";
    // The person who joins calls everyone already in the room.
    for (const row of others ?? []) {
      if (now - Date.parse(row.last_seen) > 45_000) continue;
      this.participants.set(row.user_id, row);
      if (!this.peers.has(row.user_id)) this.createPeer(row.user_id);
    }
    this.heartbeat = setInterval(() => void this.beat(), 15_000);
    this.emit();
  }

  private async beat() {
    if (this.ended) return;
    const { data } = await supabase
      .from("call_participants")
      .update({ active: true })
      .eq("room_id", this.room)
      .eq("user_id", this.me)
      .select("last_seen")
      .maybeSingle();
    if (!data) return;
    const now = Date.parse(data.last_seen);
    for (const [id, row] of this.participants)
      if (this.peers.has(id) && now - Date.parse(row.last_seen) > 45_000) this.removePeer(id);
  }

  private onParticipant(row: PartRow) {
    if (row.user_id === this.me || this.ended) return;
    this.participants.set(row.user_id, row);
    if (!row.active) this.removePeer(row.user_id);
    else this.emit();
  }

  private createPeer(id: string): Peer {
    const pc = new RTCPeerConnection({ iceServers: this.opts.iceServers });
    const peer: Peer = {
      id,
      pc,
      polite: this.me < id,
      makingOffer: false,
      ignoreOffer: false,
      remoteSid: null,
      pendingCandidates: [],
      streams: new Map(),
      senders: new Map(),
      sendChain: Promise.resolve(),
      recvChain: Promise.resolve(),
    };
    this.peers.set(id, peer);
    for (const stream of [this.local, this.screen])
      if (stream) for (const track of stream.getTracks()) peer.senders.set(track.id, pc.addTrack(track, stream));

    pc.onnegotiationneeded = async () => {
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        if (pc.localDescription) this.send(peer, "description", { description: pc.localDescription.toJSON() });
      } catch (e) {
        console.warn("[call] offer failed", e);
      } finally {
        peer.makingOffer = false;
      }
    };
    pc.onicecandidate = (e) => {
      if (e.candidate) this.send(peer, "candidate", { candidate: e.candidate.toJSON() });
    };
    pc.ontrack = (e) => {
      const stream = e.streams[0];
      if (!stream) return;
      if (!peer.streams.has(stream.id)) {
        peer.streams.set(stream.id, stream);
        stream.addEventListener("removetrack", this.emit);
        stream.addEventListener("addtrack", this.emit);
      }
      e.track.addEventListener("unmute", this.emit);
      e.track.addEventListener("ended", this.emit);
      this.emit();
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") pc.restartIce();
      if (pc.connectionState === "connected" && this.status === "ringing") this.status = "active";
      this.emit();
    };
    return peer;
  }

  private send(peer: Peer, kind: "description" | "candidate" | "bye", payload: Record<string, unknown>) {
    peer.sendChain = peer.sendChain.then(async () => {
      if (this.ended && kind !== "bye") return;
      const body = { ...payload, sid: this.sid, ...(peer.remoteSid ? { tsid: peer.remoteSid } : {}) };
      const { error } = await supabase.from("call_signals").insert({
        room_id: this.room,
        from_id: this.me,
        to_id: peer.id,
        kind,
        payload: body as { [key: string]: Json },
      });
      if (error) console.warn("[call] signal failed", error.message);
    });
  }

  handleSignal(row: SignalRow) {
    if (row.room_id !== this.room || this.ended) return;
    const p = (row.payload ?? {}) as {
      sid?: string;
      tsid?: string;
      description?: RTCSessionDescriptionInit;
      candidate?: RTCIceCandidateInit;
    };
    if (p.tsid && p.tsid !== this.sid) return;
    if (row.kind === "bye") {
      this.removePeer(row.from_id);
      return;
    }
    if (row.kind !== "description" && row.kind !== "candidate") return;
    let peer = this.peers.get(row.from_id);
    // The other side reloaded or rejoined: its old connection is gone, start a fresh one.
    if (peer && p.sid && peer.remoteSid && peer.remoteSid !== p.sid) {
      this.closePeer(peer);
      peer = undefined;
    }
    if (!peer) peer = this.createPeer(row.from_id);
    if (!peer.remoteSid && p.sid) peer.remoteSid = p.sid;
    if (this.status === "ringing") this.status = "active";
    const target = peer;
    target.recvChain = target.recvChain
      .then(() => this.process(target, p))
      .catch((e) => console.warn("[call] signal handling failed", e));
    this.emit();
  }

  private async process(peer: Peer, p: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) {
    const pc = peer.pc;
    if (pc.signalingState === "closed") return;
    if (p.description) {
      const collision = p.description.type === "offer" && (peer.makingOffer || pc.signalingState !== "stable");
      peer.ignoreOffer = !peer.polite && collision;
      if (peer.ignoreOffer) return;
      await pc.setRemoteDescription(p.description);
      if (p.description.type === "offer") {
        await pc.setLocalDescription();
        if (pc.localDescription) this.send(peer, "description", { description: pc.localDescription.toJSON() });
      }
      const queued = peer.pendingCandidates.splice(0);
      for (const c of queued) await pc.addIceCandidate(c).catch(() => {});
    } else if (p.candidate) {
      if (!pc.remoteDescription) peer.pendingCandidates.push(p.candidate);
      else
        await pc.addIceCandidate(p.candidate).catch((e) => {
          if (!peer.ignoreOffer) console.warn("[call] candidate failed", e);
        });
    }
  }

  private closePeer(peer: Peer) {
    peer.pc.onnegotiationneeded = null;
    peer.pc.onicecandidate = null;
    peer.pc.ontrack = null;
    peer.pc.onconnectionstatechange = null;
    peer.pc.close();
    this.peers.delete(peer.id);
  }

  private removePeer(id: string) {
    const peer = this.peers.get(id);
    if (!peer) {
      this.emit();
      return;
    }
    this.closePeer(peer);
    if (this.opts.endWhenAlone && this.peers.size === 0 && this.status === "active") {
      void this.leave(tr("انتهت المكالمة."));
      return;
    }
    this.emit();
  }

  private async updateRow(patch: Partial<Pick<PartRow, "muted" | "camera" | "sharing" | "screen_stream_id" | "active">>) {
    const { error } = await supabase
      .from("call_participants")
      .update(patch)
      .eq("room_id", this.room)
      .eq("user_id", this.me);
    if (error) console.warn("[call] state update failed", error.message);
  }

  toggleMute() {
    this.muted = !this.muted;
    this.local?.getAudioTracks().forEach((t) => (t.enabled = !this.muted));
    void this.updateRow({ muted: this.muted });
    this.emit();
  }

  toggleDeaf() {
    this.deaf = !this.deaf;
    this.emit();
  }

  async updateMicSettings(next: MicSettings) {
    if (!this.local || this.ended) return null;
    try {
      const constraints: MediaTrackConstraints = {
        echoCancellation: next.echoCancellation,
        noiseSuppression: next.noiseSuppression,
        autoGainControl: next.autoGainControl,
        ...(next.voiceIsolation ? { advanced: [{ voiceIsolation: true } as MediaTrackConstraintSet] } : {}),
      };
      let replacement: MediaStream;
      try {
        replacement = await navigator.mediaDevices.getUserMedia({ audio: constraints, video: false });
      } catch {
        replacement = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: next.echoCancellation,
            noiseSuppression: next.noiseSuppression,
            autoGainControl: next.autoGainControl,
          },
          video: false,
        });
      }
      const replacementTrack = replacement.getAudioTracks()[0];
      if (!replacementTrack) {
        replacement.getTracks().forEach((track) => track.stop());
        throw new CallError(tr("لم نعثر على المايك."));
      }
      for (const oldTrack of this.local.getAudioTracks()) {
        for (const peer of this.peers.values()) {
          const sender = peer.senders.get(oldTrack.id);
          if (sender) {
            await sender.replaceTrack(replacementTrack);
            peer.senders.delete(oldTrack.id);
            peer.senders.set(replacementTrack.id, sender);
          }
        }
        oldTrack.stop();
        this.local.removeTrack(oldTrack);
      }
      this.local.addTrack(replacementTrack);
      if (this.muted) replacementTrack.enabled = false;
      if (this.monitoring) this.restartMonitor();
      const settings = replacementTrack.getSettings() as MediaTrackSettings & { voiceIsolation?: boolean };
      const applied = {
        ...next,
        voiceIsolation: !next.voiceIsolation || settings.voiceIsolation === true,
      };
      this.micSettings = applied;
      this.emit();
      this.opts.onNotice(tr("تم تطبيق إعدادات المايك."));
      return applied;
    } catch (e) {
      this.opts.onNotice(mediaErrorMessage(e, "mic"));
      return null;
    }
  }

  async toggleMicMonitor() {
    if (this.monitoring) {
      this.stopMonitor();
      this.opts.onNotice(tr("تم إيقاف سماع صوت المايك."));
      return false;
    }
    if (!this.local) return false;
    try {
      this.monitorContext ??= new AudioContext();
      await this.monitorContext.resume();
      this.restartMonitor();
      this.opts.onNotice(tr("تفعيل سماع صوت المايك للاختبار."));
      return true;
    } catch {
      this.opts.onNotice(tr("تعذر تشغيل اختبار المايك."));
      return false;
    }
  }

  get isMonitoring() {
    return this.monitoring;
  }

  private restartMonitor() {
    this.stopMonitor(false);
    if (!this.local || !this.monitorContext) return;
    this.monitorSource = this.monitorContext.createMediaStreamSource(this.local);
    this.monitorGain = this.monitorContext.createGain();
    this.monitorGain.gain.value = 0.35;
    this.monitorSource.connect(this.monitorGain);
    this.monitorGain.connect(this.monitorContext.destination);
    this.monitoring = true;
  }

  private stopMonitor(notify = false) {
    this.monitorSource?.disconnect();
    this.monitorGain?.disconnect();
    this.monitorSource = null;
    this.monitorGain = null;
    this.monitoring = false;
    if (notify) return;
  }

  async toggleCamera() {
    if (!this.local || this.ended) return;
    if (this.camera) {
      for (const track of this.local.getVideoTracks()) {
        for (const peer of this.peers.values()) {
          const sender = peer.senders.get(track.id);
          if (sender) peer.pc.removeTrack(sender);
          peer.senders.delete(track.id);
        }
        track.stop();
        this.local.removeTrack(track);
      }
      this.camera = false;
      void this.updateRow({ camera: false });
      this.emit();
      return;
    }
    try {
      const cam = await navigator.mediaDevices.getUserMedia({ video: true });
      const track = cam.getVideoTracks()[0];
      if (!track || this.ended) {
        cam.getTracks().forEach((t) => t.stop());
        return;
      }
      this.local.addTrack(track);
      this.camera = true;
      await this.updateRow({ camera: true });
      for (const peer of this.peers.values()) peer.senders.set(track.id, peer.pc.addTrack(track, this.local));
      this.emit();
    } catch (e) {
      this.opts.onNotice(mediaErrorMessage(e, "camera"));
    }
  }

  async toggleShare() {
    if (this.ended || this.sharePending) return;
    if (this.sharing) {
      this.stopShare();
      return;
    }
    if (!navigator.mediaDevices.getDisplayMedia) {
      this.opts.onNotice(tr("مشاركة الشاشة غير مدعومة في هذا المتصفح (غالبًا متصفحات الجوال)."));
      return;
    }
    this.sharePending = true;
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      if (this.ended) {
        screen.getTracks().forEach((t) => t.stop());
        return;
      }
      this.screen = screen;
      this.sharing = true;
      screen.getVideoTracks()[0]?.addEventListener("ended", () => this.stopShare());
      await this.updateRow({ sharing: true, screen_stream_id: screen.id });
      for (const peer of this.peers.values())
        for (const track of screen.getTracks()) peer.senders.set(track.id, peer.pc.addTrack(track, screen));
      this.emit();
    } catch (e) {
      this.opts.onNotice(mediaErrorMessage(e, "screen"));
    } finally {
      this.sharePending = false;
    }
  }

  private stopShare() {
    if (!this.screen) return;
    for (const track of this.screen.getTracks()) {
      for (const peer of this.peers.values()) {
        const sender = peer.senders.get(track.id);
        if (sender && peer.pc.signalingState !== "closed") peer.pc.removeTrack(sender);
        peer.senders.delete(track.id);
      }
      track.stop();
    }
    this.screen = null;
    this.sharing = false;
    void this.updateRow({ sharing: false, screen_stream_id: null });
    this.emit();
  }

  async leave(reason?: string) {
    if (this.ended) return;
    this.stopMonitor();
    await this.monitorContext?.close();
    this.monitorContext = null;
    const peers = [...this.peers.values()];
    for (const peer of peers) this.send(peer, "bye", {});
    this.ended = true;
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.local?.getTracks().forEach((t) => t.stop());
    this.screen?.getTracks().forEach((t) => t.stop());
    this.opts.onEnded(reason);
    await Promise.race([
      Promise.all([...peers.map((p) => p.sendChain), this.updateRow({ active: false, sharing: false, camera: false })]),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
    for (const peer of peers) this.closePeer(peer);
    if (this.channel) void supabase.removeChannel(this.channel);
  }
}
