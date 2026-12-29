import { createFileRoute, redirect } from "@tanstack/react-router";
import { parseInviteCode, savePendingInvite } from "@/nexus/lib/invites";

// An invite link remembers its code and opens the app, which joins the server once signed in.
export const Route = createFileRoute("/invite/$code")({
  ssr: false,
  beforeLoad: ({ params }) => {
    const code = parseInviteCode("/invite/" + params.code);
    if (code) savePendingInvite(code);
    throw redirect({ to: "/app" });
  },
  head: () => ({
    meta: [
      { title: "NEXUS — دعوة إلى سيرفر" },
      { name: "description", content: "افتح الدعوة للانضمام إلى سيرفر على NEXUS." },
      { property: "og:title", content: "NEXUS — دعوة إلى سيرفر" },
      { property: "og:description", content: "افتح الدعوة للانضمام إلى سيرفر على NEXUS." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => null,
});
