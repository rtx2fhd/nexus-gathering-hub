import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Modal, useNotify } from "../lib/ui";

const db = supabase as any;
type Person = { id: string; username: string; display_name: string; relation: string };

export function ExploreTab() {
  const notify = useNotify();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!open) return;
    db.rpc("explore_users", { _search: search }).then(({ data, error }: any) => {
      if (error) notify("تعذر تحميل الحسابات");
      setPeople(data ?? []);
    });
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
    void qc.invalidateQueries();
  }

  const label: Record<string, string> = { none: "إضافة", incoming: "قبول الطلب", sent: "تم الإرسال", friend: "صديق" };

  return (
    <>
      <button type="button" className="tab" onClick={() => setOpen(true)}>استكشاف</button>
      {open && (
        <Modal onClose={() => setOpen(false)} label="استكشاف" wide>
          <h2>استكشاف</h2>
          <input placeholder="ابحث باسم أو يوزر" value={search} onChange={(e) => setSearch(e.target.value)} />
          {people.map((p) => (
            <div className="premium-ticket" key={p.id}>
              <div><b>{p.display_name}</b><small>@{p.username}</small></div>
              <button type="button" className="primary" disabled={p.relation === "sent" || p.relation === "friend"} onClick={() => void act(p)}>{label[p.relation]}</button>
            </div>
          ))}
          {!people.length && <p>ما فيه نتائج.</p>}
        </Modal>
      )}
    </>
  );
}
