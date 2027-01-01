import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Modal, useNotify, useSignedUrl } from "../lib/ui";

const db = supabase as any;
type Person = { id: string; username: string; display_name: string; relation: string; avatar_url: string | null };
const LABEL: Record<string, string> = { none: "إضافة", incoming: "قبول", sent: "تم الإرسال", friend: "صديق ✓" };
const GRADIENT = "linear-gradient(135deg,#5865f2,#9b59f6 55%,#eb59c2)";

function Pic({ path, name, size }: { path: string | null; name: string; size: number }) {
  const url = useSignedUrl("avatars", path);
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", overflow: "hidden", flexShrink: 0, display: "grid", placeItems: "center", background: GRADIENT, color: "#fff", fontWeight: 700, fontSize: size / 2.5 }}>
      {url ? <img src={url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : (name[0] ?? "?").toUpperCase()}
    </div>
  );
}

function MyCard() {
  const [p, setP] = useState<any>(null);
  const banner = useSignedUrl("avatars", p?.banner_url ?? null);
  useEffect(() => {
    void (async () => {
      const { data } = await supabase.auth.getUser();
      if (!data.user) return;
      const row = await db.from("profiles").select("*").eq("id", data.user.id).single();
      const m = await db.from("premium_memberships").select("premium_until").eq("user_id", data.user.id).maybeSingle();
      setP({ ...row.data, premium: !!m.data && Date.parse(m.data.premium_until) > Date.now() });
    })();
  }, []);
  if (!p) return <p>جاري التحميل…</p>;
  const media = { width: "100%", height: "100%", objectFit: "cover" as const };
  return (
    <div style={{ borderRadius: 22, overflow: "hidden", background: "#17141f", color: "#fff", border: "1px solid #9b59f6" }}>
      <div style={{ height: 140, background: GRADIENT }}>
        {banner && (/\.mp4$/i.test(p.banner_url) ? <video src={banner} autoPlay muted loop playsInline style={media} /> : <img src={banner} alt="" style={media} />)}
      </div>
      <div style={{ padding: "0 18px 22px", textAlign: "center" }}>
        <div style={{ width: 104, margin: "-52px auto 10px", padding: 4, borderRadius: "50%", background: "#17141f", position: "relative" }}>
          <Pic path={p.avatar_url} name={p.display_name} size={96} />
        </div>
        <h2 style={{ margin: 0 }}>{p.display_name} {p.premium && "🪽"}</h2>
        <div dir="ltr" style={{ opacity: 0.65 }}>@{p.username}</div>
        {p.bio && <p style={{ whiteSpace: "pre-wrap", lineHeight: 1.8 }}>{p.bio}</p>}
        <div style={{ fontSize: 11, opacity: 0.5, marginTop: 14 }}>NEXUS · عضو منذ {new Date(p.created_at).toLocaleDateString()}</div>
      </div>
    </div>
  );
}

export function ExploreTab() {
  const notify = useNotify();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [mine, setMine] = useState(false);
  const [search, setSearch] = useState("");
  const [people, setPeople] = useState<Person[] | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(async () => {
      const { data, error } = await db.rpc("explore_users", { _search: search });
      if (error) notify("تعذر تحميل الحسابات");
      setPeople(data ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [open, search, version]);

  async function act(p: Person) {
    const { data } = await supabase.auth.getUser();
    const me = data.user?.id;
    if (!me) return;
    const { error } = p.relation === "incoming"
      ? await db.from("friendships").update({ status: "accepted" }).eq("requester_id", p.id).eq("receiver_id", me)
      : await db.from("friendships").insert({ requester_id: me, receiver_id: p.id });
    notify(error ? "تعذر تنفيذ العملية" : "تم");
    setVersion((v) => v + 1);
        void qc.invalidateQueries({ queryKey: ["friends"] });
  }

  return (
    <>
      <button type="button" className="tab" onClick={() => setOpen(true)}>استكشاف</button>
      {open && (
        <Modal onClose={() => { setOpen(false); setMine(false); }} label="استكشاف" wide>
          <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
            <button type="button" className={"chip" + (!mine ? " on" : "")} onClick={() => setMine(false)}>الحسابات</button>
            <button type="button" className={"chip" + (mine ? " on" : "")} onClick={() => setMine(true)}>بطاقتي</button>
          </div>
          {mine ? (
            <MyCard />
          ) : (
            <>
              <input placeholder="ابحث باسم المستخدم أو الاسم" value={search} onChange={(e) => setSearch(e.target.value)} />
              <div style={{ display: "grid", gap: 8, marginTop: 12, maxHeight: "55vh", overflowY: "auto" }}>
                {people === null && <p>جاري التحميل…</p>}
                {people?.length === 0 && <p>لا توجد نتائج.</p>}
                {people?.map((p) => (
                  <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <Pic path={p.avatar_url} name={p.display_name} size={40} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{p.display_name}</div>
                      <div dir="ltr" style={{ opacity: 0.65, fontSize: 12 }}>@{p.username}</div>
                    </div>
                    <button
                      type="button"
                      className={p.relation === "friend" ? "chip" : "primary"}
                      disabled={p.relation === "sent" || p.relation === "friend"}
                      onClick={() => void act(p)}
                    >
                      {LABEL[p.relation] ?? "إضافة"}
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </Modal>
      )}
    </>
  );
}

