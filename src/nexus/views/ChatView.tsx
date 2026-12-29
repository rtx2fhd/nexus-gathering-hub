import { locale, tr } from "@/nexus/lib/i18n";
import { parseInviteCode } from "@/nexus/lib/invites";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, AudioLines, FileText, MessageCircle, Plus, Send, Trash2, UserPlus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { mediaErrorMessage } from "../call/engine";
import { fetchMessages, uploadFile, type Bot, type ChatTarget, type Message, type Profile } from "../lib/data";
import { arError } from "../lib/rules";
import { Avatar, useNotify, useSignedUrl } from "../lib/ui";

type Props = {
  me: string;
  target: ChatTarget;
  title: string;
  subtitle: string;
  headAvatar: ReactNode;
  people: Map<string, Profile>;
  bots: Map<string, Bot>;
  canModerate: boolean;
  canSend: boolean;
  actions?: ReactNode;
  onInvite?: (code: string) => void;
  onBack: () => void;
};

export function ChatView({ me, target, title, subtitle, headAvatar, people, bots, canModerate, canSend, actions, onInvite, onBack }: Props) {
  const notify = useNotify();
  const qc = useQueryClient();
  const targetKey = target.kind === "dm" ? "dm:" + target.other : "ch:" + target.channelId;
  const queryKey = ["messages", me, targetKey];
  const { data: messages = [], isPending } = useQuery({ queryKey, queryFn: () => fetchMessages(me, target) });
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const refresh = () => void qc.invalidateQueries({ queryKey: ["messages", me, targetKey] });
    const filter = target.kind === "channel" ? `channel_id=eq.${target.channelId}` : `recipient_id=eq.${me}`;
    const channel = supabase
      .channel(`messages-${targetKey}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter }, refresh)
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "messages" }, refresh)
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [qc, me, targetKey, target]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  useEffect(
    () => () => {
      if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
    },
    [],
  );

  const where = target.kind === "channel" ? { channel_id: target.channelId } : { recipient_id: target.other };

  async function insert(row: { content: string; attachment_path?: string; attachment_type?: string; attachment_name?: string }) {
    const { error } = await supabase.from("messages").insert({ sender_id: me, ...where, ...row });
    if (error) throw error;
    await qc.invalidateQueries({ queryKey });
  }

  async function sendMessage(e: FormEvent) {
    e.preventDefault();
    const content = draft.trim();
    if (!content || busy) return;
    setBusy(true);
    try {
      await insert({ content });
      setDraft("");
    } catch (err) {
      notify(target.kind === "dm" ? tr("تعذر الإرسال. الرسائل الخاصة متاحة بين الأصدقاء فقط.") : arError(err));
    } finally {
      setBusy(false);
    }
  }

  async function sendAttachment(blob: Blob, ext: string, type: "image" | "audio" | "file", name: string) {
    setBusy(true);
    try {
      const path = await uploadFile("attachments", me, blob, ext);
      await insert({ content: "", attachment_path: path, attachment_type: type, attachment_name: name });
    } catch (err) {
      notify(tr("تعذر إرسال المرفق: ") + arError(err));
    } finally {
      setBusy(false);
    }
  }

  function pickFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      notify(tr("الحد الأقصى لحجم الملف 20 ميجابايت."));
      return;
    }
    const ext = file.name.includes(".") ? (file.name.split(".").pop() ?? "bin") : "bin";
    void sendAttachment(file, ext, file.type.startsWith("image/") ? "image" : "file", file.name.slice(0, 120));
  }

  async function toggleRecord() {
    if (recorder.current) {
      recorder.current.stop();
      return;
    }
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      notify(tr("تسجيل الصوت غير مدعوم في هذا المتصفح."));
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      notify(mediaErrorMessage(e, "mic"));
      return;
    }
    const mime = ["audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : {});
    const chunks: Blob[] = [];
    rec.ondataavailable = (ev) => {
      if (ev.data.size) chunks.push(ev.data);
    };
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      recorder.current = null;
      setRecording(false);
      const type = rec.mimeType || mime || "audio/webm";
      const blob = new Blob(chunks, { type });
      if (blob.size < 600) {
        notify(tr("التسجيل قصير جدًا."));
        return;
      }
      const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
      void sendAttachment(blob, ext, "audio", tr("رسالة صوتية"));
    };
    rec.start();
    recorder.current = rec;
    setRecording(true);
  }

  async function remove(m: Message) {
    const { error } = await supabase.from("messages").delete().eq("id", m.id);
    if (error) notify(arError(error));
    await qc.invalidateQueries({ queryKey });
  }

  return (
    <section className="chat-layout">
      <div className="chat-head">
        <button className="icon-btn back-btn" aria-label={tr("رجوع")} onClick={onBack}>
          <ArrowRight />
        </button>
        {headAvatar}
        <div className="chat-title">
          <b>{title}</b>
          <small>{subtitle}</small>
        </div>
        <div className="chat-head-actions">{actions}</div>
      </div>
      <div className="messages" data-testid="messages">
        {messages.map((m) => {
          const mine = m.sender_id === me;
          const bot = m.bot_id ? bots.get(m.bot_id) : undefined;
          const sender = m.sender_id ? people.get(m.sender_id) : undefined;
          const name = bot ? bot.name : (sender?.display_name ?? tr("عضو"));
          const invite = !mine && !bot && onInvite ? parseInviteCode(m.content) : null;
          return (
            <div className={"message" + (mine ? " mine" : "")} key={m.id} data-testid="message">
              {bot ? <Avatar name={bot.name} color={bot.color} className="tiny" /> : <Avatar profile={sender ?? null} className="tiny" />}
              <div className="msg-body">
                <div className="message-meta">
                  <b>{name}</b>
                  {bot && <span className="badge bot">{tr("بوت")}</span>}
                  <small>{new Date(m.created_at).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}</small>
                  {(mine || (canModerate && target.kind === "channel")) && (
                    <button className="msg-del" aria-label={tr("حذف الرسالة")} onClick={() => void remove(m)}>
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
                {m.content && <p>{m.content}</p>}
                {invite && onInvite && (
                  <button className="outline-btn invite-join" onClick={() => onInvite(invite)}>
                    <UserPlus size={14} /> {tr("انضم إلى السيرفر")}
                  </button>
                )}
                <Attachment m={m} />
              </div>
            </div>
          );
        })}
        {!messages.length && !isPending && (
          <div className="empty-chat">
            <MessageCircle size={32} />
            <b>{tr("ابدأ محادثة جديدة")}</b>
            <span>{tr("رسائلك ستظهر هنا.")}</span>
          </div>
        )}
        <div ref={endRef} />
      </div>
      {canSend ? (
        <form className="composer" onSubmit={sendMessage}>
          <input ref={fileRef} type="file" hidden data-testid="file-input" onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ""; }} />
          <button type="button" className="icon-btn" aria-label={tr("إرفاق ملف")} disabled={busy} onClick={() => fileRef.current?.click()}>
            <Plus />
          </button>
          <input value={draft} maxLength={4000} onChange={(e) => setDraft(e.target.value)} placeholder={tr("اكتب رسالة...")} aria-label={tr("اكتب رسالة")} />
          <button
            type="button"
            className={"icon-btn" + (recording ? " rec" : "")}
            aria-label={recording ? tr("إيقاف التسجيل وإرسال") : tr("تسجيل رسالة صوتية")}
            aria-pressed={recording}
            disabled={busy && !recording}
            onClick={() => void toggleRecord()}
          >
            <AudioLines />
          </button>
          <button className="send-btn" aria-label={tr("إرسال")} disabled={busy}>
            <Send size={18} />
          </button>
        </form>
      ) : (
        <div className="empty-note">{tr("لا يمكنك الإرسال في هذه المحادثة.")}</div>
      )}
    </section>
  );
}

function Attachment({ m }: { m: Message }) {
  const url = useSignedUrl("attachments", m.attachment_path);
  if (!m.attachment_path) return null;
  if (!url) return <span className="hint">{tr("جارٍ تحميل المرفق…")}</span>;
  if (m.attachment_type === "image")
    return (
      <a href={url} target="_blank" rel="noreferrer">
        <img className="attach-img" src={url} alt={m.attachment_name ?? tr("صورة")} loading="lazy" />
      </a>
    );
  if (m.attachment_type === "audio") return <audio controls preload="metadata" src={url} />;
  return (
    <a className="attach-file" href={url} target="_blank" rel="noreferrer" download={m.attachment_name ?? true}>
      <FileText size={15} /> {m.attachment_name ?? tr("ملف")}
    </a>
  );
}
