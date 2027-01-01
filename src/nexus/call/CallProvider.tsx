import { tr } from "@/nexus/lib/i18n";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Camera,
  CameraOff,
  Headphones,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  Phone,
  PhoneOff,
  SlidersHorizontal,
  VolumeX,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getIceServers, type IceServer } from "@/lib/ice.functions";
import { fetchProfiles, type Profile } from "../lib/data";
import { channelRoom, dmRoom } from "../lib/rules";
import { Avatar, useNotify } from "../lib/ui";
import { CallEngine, CallError, type CallSnapshot, type MicSettings, type SignalRow } from "./engine";

type Meta = { room: string; kind: "dm" | "channel"; title: string; peerId?: string };
type Incoming = { room: string; from: string; video: boolean };
type CallApi = {
  room: string | null;
  startDm: (friend: Profile, video: boolean) => void;
  joinChannel: (channel: { id: string; name: string }) => void;
  hangup: () => void;
};

const CallCtx = createContext<CallApi | null>(null);
export function useCall(): CallApi {
  const ctx = useContext(CallCtx);
  if (!ctx) throw new Error("useCall outside CallProvider");
  return ctx;
}

const FALLBACK_ICE: IceServer[] = [{ urls: ["stun:stun.l.google.com:19302"] }];

export function CallProvider({ me, children }: { me: string; children: ReactNode }) {
  const notify = useNotify();
  const getIce = useServerFn(getIceServers);
  const engineRef = useRef<CallEngine | null>(null);
  const incomingRef = useRef<Incoming | null>(null);
  const startingRef = useRef(false);
  const ringTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [snap, setSnap] = useState<CallSnapshot | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [incoming, setIncomingState] = useState<Incoming | null>(null);
  const [expanded, setExpanded] = useState(true);
  const [micMenu, setMicMenu] = useState(false);
  const [micMonitoring, setMicMonitoring] = useState(false);
  const [micUpdating, setMicUpdating] = useState(false);
  const [sharePending, setSharePending] = useState(false);
  const [micSettings, setMicSettings] = useState<MicSettings>({
    noiseSuppression: true,
    echoCancellation: true,
    autoGainControl: true,
    voiceIsolation: true,
  });

  const setIncoming = useCallback((next: Incoming | null) => {
    incomingRef.current = next;
    setIncomingState(next);
  }, []);

  const start = useCallback(
    async (next: Meta, video: boolean, ringTo?: string) => {
      if (engineRef.current) {
        notify(tr("أنت في مكالمة بالفعل. أنهِها أولًا."));
        return;
      }
      if (startingRef.current) return;
      startingRef.current = true;
      let iceServers = FALLBACK_ICE;
      try {
        iceServers = (await getIce()).iceServers;
      } catch {
        notify(tr("تعذر جلب إعدادات الاتصال، سنحاول بالإعدادات الافتراضية."));
      }
      startingRef.current = false;
      const engine = new CallEngine({
        room: next.room,
        me,
        iceServers,
        ringing: !!ringTo,
        endWhenAlone: next.kind === "dm",
        micSettings,
        onNotice: notify,
        onEnded: (reason) => {
          if (engineRef.current === engine) engineRef.current = null;
          if (ringTimer.current) clearTimeout(ringTimer.current);
          setSnap(null);
          setMeta(null);
          setMicMonitoring(false);
          setMicMenu(false);
          if (reason) notify(reason);
        },
      });
      engineRef.current = engine;
      setMeta(next);
      setExpanded(true);
      engine.subscribe(setSnap);
      try {
        await engine.join(video);
        if (ringTo && engineRef.current === engine) {
          const { error } = await supabase
            .from("call_signals")
            .insert({ room_id: next.room, from_id: me, to_id: ringTo, kind: "ring", payload: { video } });
          if (error) throw new CallError(tr("تعذر الاتصال بهذا المستخدم. المكالمات الخاصة متاحة بين الأصدقاء فقط."));
          ringTimer.current = setTimeout(() => {
            if (engine.isRinging) void engine.leave(tr("لم يتم الرد على المكالمة."));
          }, 35_000);
        }
      } catch (e) {
        void engine.leave(e instanceof CallError ? e.message : tr("تعذر بدء المكالمة. تحقق من اتصالك وحاول مجددًا."));
      }
    },
    [me, notify, getIce, micSettings],
  );

  // One listener for everything addressed to this user: rings, declines and WebRTC signalling.
  useEffect(() => {
    void supabase.from("call_signals").delete().eq("to_id", me).then();
    const channel = supabase
      .channel(`signals-${me}-${Math.random().toString(36).slice(2)}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "call_signals", filter: `to_id=eq.${me}` },
        (payload) => {
          const row = payload.new as SignalRow;
          void supabase.from("call_signals").delete().eq("id", row.id).then();
          const engine = engineRef.current;
          const body = (row.payload ?? {}) as { video?: boolean; reason?: string };
          if (row.kind === "ring") {
            if (engine || incomingRef.current) {
              void supabase.from("call_signals").insert({
                room_id: row.room_id,
                from_id: me,
                to_id: row.from_id,
                kind: "decline",
                payload: { reason: "busy" },
              }).then();
            } else setIncoming({ room: row.room_id, from: row.from_id, video: !!body.video });
            return;
          }
          if (row.kind === "decline") {
            if (engine && engine.room === row.room_id && engine.isRinging)
              void engine.leave(body.reason === "busy" ? tr("المستخدم في مكالمة أخرى.") : tr("تم رفض المكالمة."));
            return;
          }
          const ringing = incomingRef.current;
          if (row.kind === "bye" && ringing && ringing.room === row.room_id && ringing.from === row.from_id) {
            setIncoming(null);
            notify(tr("مكالمة فائتة."));
            return;
          }
          engine?.handleSignal(row);
        },
      )
      .subscribe();
    const onHide = () => void engineRef.current?.leave();
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      void supabase.removeChannel(channel);
      void engineRef.current?.leave();
    };
  }, [me, notify, setIncoming]);

  const api = useMemo<CallApi>(
    () => ({
      room: meta?.room ?? null,
      startDm: (friend, video) =>
        void start(
          { room: dmRoom(me, friend.id), kind: "dm", title: friend.display_name, peerId: friend.id },
          video,
          friend.id,
        ),
      joinChannel: (channel) =>
        void start({ room: channelRoom(channel.id), kind: "channel", title: channel.name }, false),
      hangup: () => void engineRef.current?.leave(),
    }),
    [meta, me, start],
  );

  const ids = useMemo(() => {
    const set = new Set<string>([me]);
    snap?.peers.forEach((p) => set.add(p.id));
    if (meta?.peerId) set.add(meta.peerId);
    if (incoming) set.add(incoming.from);
    return [...set].sort();
  }, [me, snap, meta, incoming]);
  const { data: profiles } = useQuery({
    queryKey: ["profiles", ids],
    queryFn: () => fetchProfiles(ids),
    enabled: !!(snap || incoming),
    staleTime: 60_000,
  });
  const profileOf = (id: string) => profiles?.find((p) => p.id === id) ?? null;

  function answer(accept: boolean) {
    const ring = incomingRef.current;
    if (!ring) return;
    setIncoming(null);
    if (accept) {
      const from = profileOf(ring.from);
      void start(
       { room: ring.room, kind: ring.room.startsWith("channel:") ? "channel" : "dm", title: from?.display_name ?? tr("مكالمة"), peerId: ring.room.startsWith("channel:") ? undefined : ring.from }, 
        ring.video,
      );
    } else
      void supabase
        .from("call_signals")
        .insert({ room_id: ring.room, from_id: me, to_id: ring.from, kind: "decline", payload: {} })
        .then();
  }

  const engine = engineRef.current;
  const waitingFor = snap && meta?.peerId && !snap.peers.some((p) => p.id === meta.peerId) ? meta.peerId : null;

  return (
    <CallCtx.Provider value={api}>
      {children}
      {snap && meta && engine && (
        <>
          {snap.peers.map((p) => (
            <span key={p.id}>
              {p.main && <AudioSink stream={p.main} muted={snap.deaf} />}
              {p.screen && <AudioSink stream={p.screen} muted={snap.deaf} />}
            </span>
          ))}
          {expanded && (
            <div className="stage" role="region" aria-label={tr("المكالمة")}>
              <div className="stage-head">
                <div className="grow">
                  <b>{meta.title}</b>
                  <small>
                    {snap.status === "joining"
                      ? tr("جارٍ تجهيز المكالمة…")
                      : snap.status === "ringing"
                        ? tr("جارٍ الاتصال…")
                        : tr("{n} في المكالمة", { n: snap.peers.length + 1 })}
                  </small>
                </div>
                <button className="icon-btn" aria-label={tr("تصغير المكالمة")} onClick={() => setExpanded(false)}>
                  <Minimize2 />
                </button>
              </div>
              <div className="tiles">
                {snap.screen && (
                  <div className="tile screen" data-testid="tile-screen-local">
                    <VideoEl stream={snap.screen} />
                    <div className="tile-name">{tr("شاشتك")}</div>
                  </div>
                )}
                {snap.peers.map(
                  (p) =>
                    p.screen && (
                      <div className="tile screen" key={"s" + p.id} data-testid="tile-screen-remote">
                        <VideoEl stream={p.screen} />
                        <div className="tile-name">{tr("شاشة")} {profileOf(p.id)?.display_name ?? tr("عضو")}</div>
                      </div>
                    ),
                )}
                <div className="tile" data-testid="tile-local">
                  {snap.camera && snap.local ? <VideoEl stream={snap.local} /> : <Avatar profile={profileOf(me)} />}
                  <div className="tile-name">
                    {snap.muted && <MicOff />} {tr("أنت")}
                  </div>
                </div>
                {snap.peers.map((p) => (
                  <div className="tile" key={p.id} data-testid="tile-peer" data-state={p.state}>
                    {p.camera && p.main && p.main.getVideoTracks().length > 0 ? (
                      <VideoEl stream={p.main} />
                    ) : (
                      <Avatar profile={profileOf(p.id)} />
                    )}
                    {p.state !== "connected" && (
                      <div className="tile-state">
                        {p.state === "failed" || p.state === "disconnected"
                          ? tr("انقطع الاتصال، نحاول مجددًا…")
                          : tr("جارٍ الاتصال…")}
                      </div>
                    )}
                    <div className="tile-name">
                      {p.muted && <MicOff />} {profileOf(p.id)?.display_name ?? tr("عضو")}
                    </div>
                  </div>
                ))}
                {waitingFor && (
                  <div className="tile" data-testid="tile-waiting">
                    <Avatar profile={profileOf(waitingFor)} />
                    <div className="tile-state">{snap.status === "ringing" ? tr("يرنّ…") : tr("بانتظار الانضمام…")}</div>
                    <div className="tile-name">{profileOf(waitingFor)?.display_name ?? tr("عضو")}</div>
                  </div>
                )}
              </div>
            </div>
          )}
          <div className="call-dock glass">
            <div className="call-live">
              <b>
                <span className="pulse" style={{ display: "inline-block", marginInlineEnd: 8 }} />
                {meta.kind === "channel" ? tr("قناة صوتية") : tr("مكالمة")} · {meta.title}
              </b>
              <small>
                {snap.status === "ringing"
                  ? tr("جارٍ الاتصال…")
                  : snap.status === "joining"
                    ? tr("جارٍ التجهيز…")
                    : tr("{n} في الغرفة", { n: snap.peers.length + 1 })}
              </small>
            </div>
            <div className="call-controls">
              <button
                className={"control" + (snap.muted ? " active" : "")}
                aria-label={snap.muted ? tr("تشغيل المايك") : tr("كتم المايك")}
                aria-pressed={snap.muted}
                onClick={() => engine.toggleMute()}
              >
                {snap.muted ? <MicOff /> : <Mic />}
              </button>
              <button
                className={"control" + (snap.deaf ? " active" : "")}
                aria-label={snap.deaf ? tr("تشغيل صوت السماعة") : tr("كتم صوت السماعة")}
                aria-pressed={snap.deaf}
                onClick={() => engine.toggleDeaf()}
              >
                {snap.deaf ? <VolumeX /> : <Headphones />}
              </button>
              <button
                className={"control" + (snap.sharing ? " active" : "")}
                aria-label={snap.sharing ? tr("إيقاف مشاركة الشاشة") : tr("مشاركة الشاشة")}
                aria-pressed={snap.sharing}
                disabled={snap.status === "joining" || sharePending}
                onClick={() => {
                  setSharePending(true);
                  void engine.toggleShare().finally(() => setSharePending(false));
                }}
              >
                <MonitorUp />
              </button>
              <button
                className={"control" + (snap.camera ? " active" : "")}
                aria-label={snap.camera ? tr("إيقاف الكاميرا") : tr("تشغيل الكاميرا")}
                aria-pressed={snap.camera}
                disabled={snap.status === "joining"}
                onClick={() => void engine.toggleCamera()}
              >
                {snap.camera ? <Camera /> : <CameraOff />}
              </button>
              <div className="mic-menu-wrap">
                <button
                  className={"control" + (micMenu ? " active" : "")}
                  aria-label={tr("إعدادات المايك")}
                  aria-expanded={micMenu}
                  onClick={() => setMicMenu((open) => !open)}
                >
                  <SlidersHorizontal />
                </button>
                {micMenu && (
                  <div className="call-mic-panel glass" role="dialog" aria-label={tr("إعدادات المايك")}>
                    <b>{tr("إعدادات المايك")}</b>
                    <button
                      type="button"
                      className={"mic-option" + (micMonitoring ? " on" : "")}
                      onClick={async () => {
                        await engine.toggleMicMonitor();
                        setMicMonitoring(engine.isMonitoring);
                      }}
                    >
                      <span>{tr("سماع صوتي")}</span>
                      <i className={"toggle" + (micMonitoring ? " on" : "")} />
                    </button>
                    {([
                      ["voiceIsolation", "عزل الصوت"],
                      ["noiseSuppression", "تقليل الضوضاء"],
                      ["echoCancellation", "إلغاء الصدى"],
                      ["autoGainControl", "تحسين مستوى الصوت"],
                    ] as const).map(([key, label]) => (
                      <button
                        type="button"
                        className={"mic-option" + (micSettings[key] ? " on" : "")}
                        key={key}
                        disabled={micUpdating}
                        onClick={() => {
                          const next = { ...micSettings, [key]: !micSettings[key] };
                          setMicUpdating(true);
                          void engine
                            .updateMicSettings(next)
                            .then((applied) => {
                              if (applied) setMicSettings(applied);
                            })
                            .finally(() => setMicUpdating(false));
                        }}
                      >
                        <span>{tr(label)}</span>
                        <i className={"toggle" + (micSettings[key] ? " on" : "")} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button
                className="control"
                aria-label={expanded ? tr("تصغير المكالمة") : tr("تكبير المكالمة")}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? <Minimize2 /> : <Maximize2 />}
              </button>
              <button className="hangup" aria-label={tr("إنهاء المكالمة")} onClick={() => void engine.leave()}>
                <PhoneOff />
              </button>
            </div>
          </div>
        </>
      )}
      {incoming && (
        <div className="modal-back">
          <div className="incoming glass" role="dialog" aria-modal="true" aria-label={tr("مكالمة واردة")}>
            <Avatar profile={profileOf(incoming.from)} />
            <b>{profileOf(incoming.from)?.display_name ?? tr("صديق")}</b>
            <p className="muted">{incoming.video ? tr("مكالمة فيديو واردة") : tr("مكالمة صوتية واردة")}</p>
            <div className="incoming-actions">
              <button className="round accept" aria-label={tr("رد")} onClick={() => answer(true)}>
                <Phone />
              </button>
              <button className="round decline" aria-label={tr("رفض")} onClick={() => answer(false)}>
                <PhoneOff />
              </button>
            </div>
          </div>
        </div>
      )}
    </CallCtx.Provider>
  );
}

function VideoEl({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    void el.play().catch(() => {});
  }, [stream]);
  return <video ref={ref} autoPlay playsInline muted />;
}

function AudioSink({ stream, muted }: { stream: MediaStream; muted: boolean }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    el.muted = muted;
    void el.play().catch(() => {});
  }, [stream, muted]);
  return <audio ref={ref} autoPlay data-testid="remote-audio" />;
}
